const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns IST calendar day bounds expressed in UTC Date instances.
 * Example: "2026-12-09" -> 2026-12-08T18:30:00.000Z .. 2026-12-09T18:29:59.999Z
 */
export function getIstDayRange(dateStr?: string): {
  startDate: Date;
  endDate: Date;
  dateKey: string;
} {
  let year: number;
  let month: number;
  let day: number;

  if (dateStr !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new RangeError('Date must be YYYY-MM-DD');
    const [y, m, d] = dateStr.split('-').map(Number);
    year = y;
    month = m - 1;
    day = d;
    const calendar = new Date(Date.UTC(year, month, day));
    if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month || calendar.getUTCDate() !== day) {
      throw new RangeError('Invalid calendar date');
    }
  } else {
    const istNow = new Date(Date.now() + IST_OFFSET_MS);
    year = istNow.getUTCFullYear();
    month = istNow.getUTCMonth();
    day = istNow.getUTCDate();
  }

  const startMs = Date.UTC(year, month, day, 0, 0, 0, 0) - IST_OFFSET_MS;
  const endMs = Date.UTC(year, month, day, 23, 59, 59, 999) - IST_OFFSET_MS;
  const mm = String(month + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return {
    startDate: new Date(startMs),
    endDate: new Date(endMs),
    dateKey: `${year}-${mm}-${dd}`,
  };
}

/**
 * Returns UTC Date corresponding to IST 00:00:00 `daysBack` days ago.
 */
export function getIstWindowStart(daysBack: number): Date {
  const { startDate } = getIstDayRange();
  return new Date(startDate.getTime() - daysBack * 24 * 60 * 60 * 1000);
}
