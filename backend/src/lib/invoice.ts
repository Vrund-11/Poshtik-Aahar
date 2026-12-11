export interface TaxConfigLike {
  isActive?: boolean;
  cgstPercent?: any;
  sgstPercent?: any;
  serviceChargePercent?: any;
}

/**
 * Returns Indian Financial Year tag (Apr–Mar), e.g. "2627" for FY 2026-27.
 */
export function getIndianFiscalYearTag(date = new Date()): string {
  const istDate = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
  const month = istDate.getUTCMonth(); // 0 = Jan, 3 = Apr
  const year = istDate.getUTCFullYear();
  const startYear = month >= 3 ? year : year - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}${String(endYear).slice(-2)}`;
}

export function formatInvoiceNumber(
  prefix: string | null | undefined,
  seq: number,
  date = new Date()
): string {
  const fyTag = getIndianFiscalYearTag(date);
  const padded = String(seq).padStart(4, '0');
  return `${prefix || 'INV'}-${fyTag}-${padded}`;
}

export function computeGstTotals(
  subtotal: number,
  taxConfig: TaxConfigLike | null | undefined,
  discountInput = 0
) {
  const isTaxActive = taxConfig ? taxConfig.isActive !== false : true;
  const cgstPercent = isTaxActive ? Number(taxConfig?.cgstPercent ?? 2.5) : 0;
  const sgstPercent = isTaxActive ? Number(taxConfig?.sgstPercent ?? 2.5) : 0;
  const serviceChargePercent = isTaxActive ? Number(taxConfig?.serviceChargePercent ?? 0) : 0;

  const discountAmount = Number(Math.min(Math.max(0, Number(discountInput || 0)), subtotal).toFixed(2));
  const taxableBase = Math.max(0, subtotal - discountAmount);
  const serviceCharge = Number(((taxableBase * serviceChargePercent) / 100).toFixed(2));
  const gstBase = taxableBase + serviceCharge;
  const cgstAmount = Number(((gstBase * cgstPercent) / 100).toFixed(2));
  const sgstAmount = Number(((gstBase * sgstPercent) / 100).toFixed(2));
  const taxAmount = Number((cgstAmount + sgstAmount).toFixed(2));
  const rawTotal = gstBase + taxAmount;
  const grandTotal = Math.round(rawTotal);
  const roundOff = Number((grandTotal - rawTotal).toFixed(2));

  return {
    subtotal: Number(subtotal.toFixed(2)),
    discountAmount,
    serviceCharge,
    cgstPercent,
    sgstPercent,
    gstPercent: cgstPercent + sgstPercent,
    cgstAmount,
    sgstAmount,
    taxAmount,
    roundOff,
    grandTotal,
  };
}
