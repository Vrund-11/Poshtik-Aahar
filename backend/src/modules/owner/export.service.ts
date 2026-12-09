import ExcelJS from 'exceljs';
import { db } from '@foodmart/database';

function addTableSheet(
  wb: ExcelJS.Workbook,
  sheetName: string,
  headers: string[],
  rows: Array<Record<string, any>>
) {
  const sheet = wb.addWorksheet(sheetName);
  sheet.columns = headers.map((h) => ({ header: h, key: h, width: Math.max(14, h.length + 4) }));
  sheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    sheet.addRow(row);
  }
}

export async function generateRestaurantExportWorkbook(
  restaurantId: string,
  fromStr?: string,
  toStr?: string
): Promise<Buffer> {
  const fromDate = fromStr ? new Date(`${fromStr}T00:00:00.000Z`) : new Date(Date.now() - 30 * 86400000);
  const toDate = toStr ? new Date(`${toStr}T23:59:59.999Z`) : new Date();

  const [sessions, orders, profiles, menus, materials] = await Promise.all([
    db.tableSession.findMany({
      where: {
        table: { floor: { branch: { restaurantId } } },
        status: 'CLOSED',
        closedAt: { gte: fromDate, lte: toDate },
      },
      include: {
        table: true,
        billPayments: true,
        orders: { where: { status: { not: 'CANCELLED' } } },
      },
      orderBy: { closedAt: 'desc' },
    }),
    db.order.findMany({
      where: {
        restaurantId,
        status: { not: 'CANCELLED' },
        createdAt: { gte: fromDate, lte: toDate },
      },
      include: { items: true, payment: true },
      orderBy: { createdAt: 'desc' },
    }),
    db.customerRestaurantProfile.findMany({
      where: { restaurantId },
      include: { customer: true },
      orderBy: { totalSpend: 'desc' },
    }),
    db.menu.findMany({
      where: { restaurantId },
      include: { categories: { include: { items: true } } },
    }),
    db.rawMaterial.findMany({
      where: { restaurantId },
      orderBy: { name: 'asc' },
    }),
  ]);

  const billRows: Array<Record<string, any>> = sessions.map((s) => {
    const subtotal = s.orders.reduce((sum, o) => sum + Number(o.subtotal), 0);
    const methods = s.billPayments.map((p) => `${p.method}:₹${Number(p.amount)}`).join(' | ');
    return {
      Invoice: s.invoiceNumber || s.id.slice(-8),
      Date: s.closedAt ? new Date(s.closedAt).toLocaleString('en-IN') : '',
      Source: `Table ${s.table.number}`,
      Subtotal: subtotal,
      Discount: Number(s.discountAmount),
      CGST: Number(s.cgstAmount),
      SGST: Number(s.sgstAmount),
      GrandTotal: Number(s.grandTotal),
      Payments: methods,
    };
  });

  for (const ord of orders.filter((o) => o.type === 'TAKEAWAY')) {
    billRows.push({
      Invoice: ord.invoiceNumber || ord.tokenNumber || ord.id.slice(-8),
      Date: new Date(ord.createdAt).toLocaleString('en-IN'),
      Source: 'Takeaway',
      Subtotal: Number(ord.subtotal),
      Discount: Number(ord.discountAmount || 0),
      CGST: Number(ord.cgstAmount),
      SGST: Number(ord.sgstAmount),
      GrandTotal: Number(ord.totalAmount),
      Payments: ord.payment ? `${ord.payment.method}:₹${Number(ord.payment.amount)}` : 'COUNTER',
    });
  }

  const itemAgg = new Map<string, { Item: string; Qty: number; Revenue: number }>();
  for (const ord of orders) {
    for (const it of ord.items) {
      const prev = itemAgg.get(it.name) || { Item: it.name, Qty: 0, Revenue: 0 };
      prev.Qty += it.quantity;
      prev.Revenue += Number(it.totalPrice);
      itemAgg.set(it.name, prev);
    }
  }

  const totalTaxable = billRows.reduce((s, r) => s + Number(r.Subtotal || 0) - Number(r.Discount || 0), 0);
  const totalCgst = billRows.reduce((s, r) => s + Number(r.CGST || 0), 0);
  const totalSgst = billRows.reduce((s, r) => s + Number(r.SGST || 0), 0);
  const gstRows = [
    {
      TaxSlab: 'Restaurant Service GST (5%)',
      TaxableValue: Number(totalTaxable.toFixed(2)),
      CGST: Number(totalCgst.toFixed(2)),
      SGST: Number(totalSgst.toFixed(2)),
      TotalGST: Number((totalCgst + totalSgst).toFixed(2)),
    },
  ];

  const customerRows = profiles.map((p) => ({
    Name: p.customer.name,
    Phone: p.customer.phone,
    Visits: p.visitsCount,
    TotalSpend: Number(p.totalSpend),
    Stamps: p.stampsCount,
    LastVisit: new Date(p.lastVisitAt).toLocaleDateString('en-IN'),
  }));

  const menuRows: Array<Record<string, any>> = [];
  for (const m of menus) {
    for (const cat of m.categories) {
      for (const it of cat.items) {
        menuRows.push({
          Category: cat.name,
          Item: it.name,
          Price: Number(it.price),
          Type: it.isVeg ? 'Veg' : 'Non-Veg',
          Available: it.isAvailable ? 'Yes' : 'No',
        });
      }
    }
  }

  const stockRows = materials.map((mat) => ({
    Material: mat.name,
    Unit: mat.unit,
    CurrentStock: Number(mat.currentStock),
    MinAlertQty: Number(mat.minAlertQty),
    UnitCost: Number(mat.costPerUnit),
    StockValue: Number((Number(mat.currentStock) * Number(mat.costPerUnit)).toFixed(2)),
  }));

  const wb = new ExcelJS.Workbook();
  wb.creator = 'PostiKK Aaharr';
  wb.created = new Date();

  addTableSheet(
    wb,
    'Bills',
    ['Invoice', 'Date', 'Source', 'Subtotal', 'Discount', 'CGST', 'SGST', 'GrandTotal', 'Payments'],
    billRows
  );
  addTableSheet(wb, 'Items Sold', ['Item', 'Qty', 'Revenue'], Array.from(itemAgg.values()));
  addTableSheet(
    wb,
    'GST Tally Summary',
    ['TaxSlab', 'TaxableValue', 'CGST', 'SGST', 'TotalGST'],
    gstRows
  );
  addTableSheet(
    wb,
    'Customers',
    ['Name', 'Phone', 'Visits', 'TotalSpend', 'Stamps', 'LastVisit'],
    customerRows
  );
  addTableSheet(wb, 'Menu', ['Category', 'Item', 'Price', 'Type', 'Available'], menuRows);
  addTableSheet(
    wb,
    'Stock',
    ['Material', 'Unit', 'CurrentStock', 'MinAlertQty', 'UnitCost', 'StockValue'],
    stockRows
  );

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
