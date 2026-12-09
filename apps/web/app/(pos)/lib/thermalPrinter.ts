export interface ThermalOrderItem {
  name: string;
  quantity: number;
  unitPrice?: number;
  totalPrice?: number;
  notes?: string;
  selectedModifiers?: Array<{ name: string }>;
}

export interface KotPrintPayload {
  kotNumber?: number | null;
  orderId: string;
  tableLabel: string;
  roundNumber?: number;
  tokenNumber?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  paidOnline?: boolean;
  notes?: string;
  createdAt: string | Date;
  items: ThermalOrderItem[];
  isCancelled?: boolean;
  cancelReason?: string;
}

export interface BillPrintPayload {
  restaurantName: string;
  address?: string;
  phone?: string | null;
  gstin?: string | null;
  fssaiNumber?: string | null;
  invoiceNumber: string;
  tableLabel: string;
  guestName?: string | null;
  createdAt: string | Date;
  items: ThermalOrderItem[];
  subtotal: number;
  discountAmount?: number;
  serviceCharge?: number;
  cgstAmount: number;
  sgstAmount: number;
  roundOff?: number;
  grandTotal: number;
  payments?: Array<{ method: string; amount: number }>;
}

let bleCharacteristic: any = null;

export function isBleConnected(): boolean {
  return Boolean(bleCharacteristic);
}

export async function connectBluetoothPrinter(): Promise<string> {
  if (typeof navigator === 'undefined' || !('bluetooth' in navigator)) {
    throw new Error('Web Bluetooth is not supported in this browser (use Chrome on Android/Desktop, or use browser Print fallback).');
  }
  const nav = navigator as any;
  const device = await nav.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: [
      '000018f0-0000-1000-8000-00805f9b34fb',
      'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
      '49535343-fe7d-4ae5-8fa9-9fafd205e455',
    ],
  });

  const server = await device.gatt.connect();
  const services = await server.getPrimaryServices();
  for (const service of services) {
    const chars = await service.getCharacteristics();
    for (const ch of chars) {
      if (ch.properties.write || ch.properties.writeWithoutResponse) {
        bleCharacteristic = ch;
        return device.name || 'Bluetooth Printer';
      }
    }
  }
  throw new Error('No writable GATT characteristic found on selected printer.');
}

function buildEscPosBuffer(textLines: string[]): Uint8Array {
  const encoder = new TextEncoder();
  const init = new Uint8Array([0x1b, 0x40]); // ESC @
  const cut = new Uint8Array([0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00]); // Feed + partial cut
  const body = encoder.encode(textLines.join('\n') + '\n');
  const full = new Uint8Array(init.length + body.length + cut.length);
  full.set(init, 0);
  full.set(body, init.length);
  full.set(cut, init.length + body.length);
  return full;
}

async function tryLocalPrintBridge(kind: 'kot' | 'bill', full: Uint8Array): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const target =
    localStorage.getItem(kind === 'kot' ? 'foodmart_print_bridge_kot' : 'foodmart_print_bridge_bill') ||
    '';
  if (!target.trim()) return false;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 180);
  try {
    let bin = '';
    for (let i = 0; i < full.length; i++) bin += String.fromCharCode(full[i]);
    const escposBase64 = btoa(bin);
    const res = await fetch('http://127.0.0.1:9191/print/raw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: target.trim(), escposBase64 }),
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function sendEscPosBytes(textLines: string[]) {
  if (!bleCharacteristic) return false;
  const full = buildEscPosBuffer(textLines);
  const CHUNK_SIZE = 20;
  for (let i = 0; i < full.length; i += CHUNK_SIZE) {
    const slice = full.slice(i, i + CHUNK_SIZE);
    if (bleCharacteristic.writeValueWithoutResponse) {
      await bleCharacteristic.writeValueWithoutResponse(slice);
    } else {
      await bleCharacteristic.writeValue(slice);
    }
  }
  return true;
}

function openThermalHtmlWindow(title: string, bodyHtml: string, widthMm: 58 | 80 = 80) {
  if (typeof window === 'undefined') return;
  const win = window.open('', '_blank', 'width=420,height=680');
  if (!win) {
    alert('Allow popups to print thermal receipt.');
    return;
  }
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
  <style>
    @page { size: ${widthMm}mm auto; margin: 2mm; }
    body { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; width: ${widthMm - 4}mm; margin: 0 auto; font-size: 12px; color: #000; }
    h1, h2, p { margin: 2px 0; }
    .center { text-align: center; }
    .bold { font-weight: 800; }
    .line { border-top: 1px dashed #000; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    td, th { padding: 2px 0; vertical-align: top; }
    .right { text-align: right; }
    .big { font-size: 16px; font-weight: 900; }
  </style></head><body>${bodyHtml}
  <script>window.onload = function(){ window.print(); setTimeout(() => window.close(), 400); };</script>
  </body></html>`);
  win.document.close();
}

export async function printKotTicket(payload: KotPrintPayload, widthMm: 58 | 80 = 80) {
  const kotLabel = payload.kotNumber
    ? `KOT #${String(payload.kotNumber).padStart(3, '0')}`
    : `KOT #${payload.orderId.slice(-4).toUpperCase()}`;
  const timeStr = new Date(payload.createdAt).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const lines = [
    payload.isCancelled ? '*** CANCELLED KOT ***' : '*** KITCHEN TICKET ***',
    `${kotLabel} | ${payload.tableLabel}${payload.tokenNumber ? ` | #${payload.tokenNumber}` : ''}`,
    `Time: ${timeStr}${payload.roundNumber && payload.roundNumber > 1 ? ` | ROUND ${payload.roundNumber}` : ''}`,
    ...(payload.customerName || payload.customerPhone
      ? [`Guest: ${payload.customerName || 'Customer'} ${payload.customerPhone ? `(${payload.customerPhone})` : ''}`]
      : []),
    ...(payload.paidOnline ? ['STATUS: PAID ONLINE (DO NOT COLLECT CASH)'] : []),
    '--------------------------------',
    ...payload.items.flatMap((i) => {
      const arr = [`${i.quantity}x ${i.name}`];
      if (i.selectedModifiers?.length) arr.push(`  + ${i.selectedModifiers.map((m) => m.name).join(', ')}`);
      if (i.notes) arr.push(`  ! ${i.notes}`);
      return arr;
    }),
  ];
  if (payload.notes) lines.push(`NOTE: ${payload.notes}`);
  if (payload.isCancelled && payload.cancelReason) lines.push(`VOID REASON: ${payload.cancelReason}`);
  lines.push('--------------------------------');

  // Tier 3: Silent Local Print Bridge (LAN :9100 / USB)
  if (await tryLocalPrintBridge('kot', buildEscPosBuffer(lines))) return;

  // Tier 2: Web Bluetooth ESC/POS
  if (bleCharacteristic) {
    try {
      await sendEscPosBytes(lines);
      return;
    } catch {
      bleCharacteristic = null;
    }
  }

  // Tier 1: @media print 58mm/80mm fallback
  const itemsHtml = payload.items
    .map(
      (i) =>
        `<tr><td class="bold">${i.quantity}x</td><td>${i.name}${
          i.selectedModifiers?.length
            ? `<br/><small>+ ${i.selectedModifiers.map((m) => m.name).join(', ')}</small>`
            : ''
        }${i.notes ? `<br/><small>! ${i.notes}</small>` : ''}</td></tr>`
    )
    .join('');

  const html = `
    <div class="center">
      <p class="big">${payload.isCancelled ? 'CANCELLED KOT' : kotLabel}</p>
      <p class="bold">${payload.tableLabel}${payload.tokenNumber ? ` · #${payload.tokenNumber}` : ''}${payload.roundNumber && payload.roundNumber > 1 ? ` · ROUND ${payload.roundNumber}` : ''}</p>
      ${payload.customerName || payload.customerPhone ? `<p>${payload.customerName || 'Guest'}${payload.customerPhone ? ` · ${payload.customerPhone}` : ''}</p>` : ''}
      ${payload.paidOnline ? `<p class="bold" style="border:1px solid #000;padding:2px;">PAID ONLINE (RAZORPAY)</p>` : ''}
      <p>${timeStr}</p>
    </div>
    <div class="line"></div>
    <table>${itemsHtml}</table>
    ${payload.notes ? `<div class="line"></div><p class="bold">NOTE: ${payload.notes}</p>` : ''}
    ${payload.isCancelled && payload.cancelReason ? `<div class="line"></div><p class="bold">REASON: ${payload.cancelReason}</p>` : ''}
    <div class="line"></div>
  `;
  openThermalHtmlWindow(kotLabel, html, widthMm);
}

export async function printGstBill(payload: BillPrintPayload, widthMm: 58 | 80 = 80) {
  const lines = [
    payload.restaurantName.toUpperCase(),
    ...(payload.address ? [payload.address] : []),
    ...(payload.gstin ? [`GSTIN: ${payload.gstin}`] : []),
    `Inv: ${payload.invoiceNumber} | ${payload.tableLabel}`,
    '--------------------------------',
    ...payload.items.map((i) => `${i.quantity}x ${i.name}  Rs.${Number(i.totalPrice || 0).toFixed(2)}`),
    '--------------------------------',
    `Subtotal:      Rs.${payload.subtotal.toFixed(2)}`,
    ...(payload.discountAmount ? [`Discount:     -Rs.${payload.discountAmount.toFixed(2)}`] : []),
    ...(payload.serviceCharge ? [`Svc Charge:    Rs.${payload.serviceCharge.toFixed(2)}`] : []),
    `CGST:          Rs.${payload.cgstAmount.toFixed(2)}`,
    `SGST:          Rs.${payload.sgstAmount.toFixed(2)}`,
    `GRAND TOTAL:   Rs.${payload.grandTotal.toFixed(2)}`,
    '--------------------------------',
    'Thank you! Visit again.',
  ];

  if (await tryLocalPrintBridge('bill', buildEscPosBuffer(lines))) return;

  if (bleCharacteristic) {
    try {
      await sendEscPosBytes(lines);
      return;
    } catch {
      bleCharacteristic = null;
    }
  }

  const rows = payload.items
    .map(
      (i) =>
        `<tr><td>${i.name}</td><td class="center">${i.quantity}</td><td class="right">₹${Number(i.totalPrice || 0).toFixed(2)}</td></tr>`
    )
    .join('');

  const html = `
    <div class="center">
      <p class="big">${payload.restaurantName}</p>
      ${payload.address ? `<p>${payload.address}</p>` : ''}
      ${payload.phone ? `<p>Ph: ${payload.phone}</p>` : ''}
      ${payload.gstin ? `<p class="bold">GSTIN: ${payload.gstin}</p>` : ''}
      ${payload.fssaiNumber ? `<p>FSSAI: ${payload.fssaiNumber}</p>` : ''}
    </div>
    <div class="line"></div>
    <p><span class="bold">Bill:</span> ${payload.invoiceNumber}</p>
    <p><span class="bold">${payload.tableLabel}</span> · ${new Date(payload.createdAt).toLocaleString('en-IN')}</p>
    ${payload.guestName ? `<p>Guest: ${payload.guestName}</p>` : ''}
    <div class="line"></div>
    <table>
      <tr><th align="left">Item</th><th>Qty</th><th align="right">Amt</th></tr>
      ${rows}
    </table>
    <div class="line"></div>
    <table>
      <tr><td>Subtotal</td><td class="right">₹${payload.subtotal.toFixed(2)}</td></tr>
      ${payload.discountAmount ? `<tr><td>Discount</td><td class="right">-₹${payload.discountAmount.toFixed(2)}</td></tr>` : ''}
      ${payload.serviceCharge ? `<tr><td>Service Charge</td><td class="right">₹${payload.serviceCharge.toFixed(2)}</td></tr>` : ''}
      <tr><td>CGST</td><td class="right">₹${payload.cgstAmount.toFixed(2)}</td></tr>
      <tr><td>SGST</td><td class="right">₹${payload.sgstAmount.toFixed(2)}</td></tr>
      ${payload.roundOff ? `<tr><td>Round Off</td><td class="right">₹${payload.roundOff.toFixed(2)}</td></tr>` : ''}
      <tr class="bold"><td class="big">TOTAL</td><td class="right big">₹${payload.grandTotal.toFixed(2)}</td></tr>
    </table>
    <div class="line"></div>
    <p class="center">Thank you for dining with us!</p>
  `;
  openThermalHtmlWindow(payload.invoiceNumber, html, widthMm);
}
