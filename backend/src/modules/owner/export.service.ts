import writeExcelFile from 'write-excel-file/node';
import { db } from '@foodmart/database';
import { getIstDayRange, getIstWindowStart } from '../../lib/dateIst';

type ExportCell = string | number | boolean | null;
type ExportSheet = { sheet: string; data: ExportCell[][] };

function tableSheet(sheet: string, headers: string[], rows: Array<Record<string, any>>): ExportSheet {
  return {
    sheet,
    data: [headers, ...rows.map(row => headers.map(header => {
      const value = row[header];
      if (value == null) return null;
      if (typeof value === 'number') return Number.isFinite(value) ? value : null;
      if (typeof value === 'boolean') return value;
      return String(value);
    }))],
  };
}

export async function generateRestaurantExportWorkbook(
  restaurantId: string,
  fromStr?: string,
  toStr?: string
): Promise<Buffer> {
  const toDate = getIstDayRange(toStr).endDate;
  const fromDate = fromStr !== undefined ? getIstDayRange(fromStr).startDate : (toStr !== undefined ? getIstDayRange(toStr).startDate : getIstWindowStart(29));
  if (fromDate > toDate) throw new RangeError('Start date must not be after end date');

  const [sessions, orders, profiles, menus, materials, refunds] = await Promise.all([
    db.tableSession.findMany({
      where: {
        table: { floor: { branch: { restaurantId } } },
        status: 'CLOSED',
        payment: { is: { status: 'CONFIRMED' } },
        closedAt: { gte: fromDate, lte: toDate },
      },
      include: {
        table: true,
        billPayments: true,
        orders: { where: { status: { not: 'CANCELLED' } }, include: { items: true } },
      },
      orderBy: { closedAt: 'desc' },
    }),
    db.order.findMany({
      where: {
        restaurantId,
        type: 'TAKEAWAY',
        status: { not: 'CANCELLED' },
        payment: { is: { status: 'CONFIRMED', confirmedAt: { gte: fromDate, lte: toDate } } },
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
    db.paymentRefund.findMany({
      where: { restaurantId, state: 'PROCESSED', processedAt: { gte: fromDate, lte: toDate } },
      select: { orderId: true, paymentId: true, providerRefundId: true,
        amountPaise: true, processedAt: true, reason: true },
      orderBy: { processedAt: 'desc' },
    }),
  ]);

  const billRows: Array<Record<string, any>> = sessions.map((s) => {
    const subtotal = s.orders.reduce((sum, o) => sum + Number(o.subtotal), 0);
    const methods = s.billPayments.map((p) => `${p.method}:₹${Number(p.amount)}`).join(' | ');
    return {
      Invoice: s.invoiceNumber || s.id.slice(-8),
      Date: s.closedAt ? new Date(s.closedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '',
      Source: `Table ${s.table.number}`,
      Subtotal: subtotal,
      Discount: Number(s.discountAmount),
      ServiceCharge: Number(s.serviceCharge),
      CGST: Number(s.cgstAmount),
      SGST: Number(s.sgstAmount),
      GrandTotal: Number(s.grandTotal),
      Payments: methods,
    };
  });

  for (const ord of orders.filter((o) => o.type === 'TAKEAWAY')) {
    billRows.push({
      Invoice: ord.invoiceNumber || ord.tokenNumber || ord.id.slice(-8),
      Date: ord.payment?.confirmedAt ? new Date(ord.payment.confirmedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '',
      Source: 'Takeaway',
      Subtotal: Number(ord.subtotal),
      Discount: Number(ord.discountAmount || 0),
      ServiceCharge: 0,
      CGST: Number(ord.cgstAmount),
      SGST: Number(ord.sgstAmount),
      GrandTotal: Number(ord.totalAmount),
      Payments: ord.payment ? `${ord.payment.method}:₹${Number(ord.payment.amount)}` : 'COUNTER',
    });
  }

  const itemAgg = new Map<string, { Item: string; Qty: number; Revenue: number }>();
  for (const ord of [...orders, ...sessions.flatMap(s => s.orders)]) {
    for (const it of ord.items) {
      const prev = itemAgg.get(it.name) || { Item: it.name, Qty: 0, Revenue: 0 };
      prev.Qty += it.quantity;
      prev.Revenue += Number(it.totalPrice);
      itemAgg.set(it.name, prev);
    }
  }

  const totalTaxable = billRows.reduce((s, r) => s + Number(r.Subtotal || 0) - Number(r.Discount || 0) + Number(r.ServiceCharge || 0), 0);
  const totalCgst = billRows.reduce((s, r) => s + Number(r.CGST || 0), 0);
  const totalSgst = billRows.reduce((s, r) => s + Number(r.SGST || 0), 0);
  const gstRows = [
    {
      TaxSlab: 'Recorded GST totals (all rates)',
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
          Type: it.dietaryType === 'EGG' ? 'Egg' : it.isVeg ? 'Veg' : 'Non-Veg',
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

  return writeExcelFile([
    tableSheet('Bills', ['Invoice', 'Date', 'Source', 'Subtotal', 'Discount', 'ServiceCharge', 'CGST', 'SGST', 'GrandTotal', 'Payments'], billRows),
    tableSheet('Refunds', ['ProcessedAtIST', 'OrderId', 'PaymentId', 'ProviderRefundId', 'AmountINR', 'Reason'],
      refunds.map(refund => ({
        ProcessedAtIST: refund.processedAt?.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) || '',
        OrderId: refund.orderId,
        PaymentId: refund.paymentId,
        ProviderRefundId: refund.providerRefundId || '',
        AmountINR: refund.amountPaise / 100,
        Reason: refund.reason,
      }))),
    tableSheet('Items Sold', ['Item', 'Qty', 'Revenue'], Array.from(itemAgg.values())),
    tableSheet('GST Tally Summary', ['TaxSlab', 'TaxableValue', 'CGST', 'SGST', 'TotalGST'], gstRows),
    tableSheet('Customers', ['Name', 'Phone', 'Visits', 'TotalSpend', 'Stamps', 'LastVisit'], customerRows),
    tableSheet('Menu', ['Category', 'Item', 'Price', 'Type', 'Available'], menuRows),
    tableSheet('Stock', ['Material', 'Unit', 'CurrentStock', 'MinAlertQty', 'UnitCost', 'StockValue'], stockRows),
  ]).toBuffer();
}
