export interface OfferRule {
  id: string;
  title: string;
  discountType: 'PERCENT' | 'FLAT' | string;
  discountValue: number | string | { toNumber?: () => number };
  minOrderAmt: number | string | { toNumber?: () => number };
  daysOfWeek: number[];
  startTime?: string | null;
  endTime?: string | null;
  startDate?: Date | null;
  endDate?: Date | null;
  categoryId?: string | null;
  menuItemId?: string | null;
  rewardItemId?: string | null;
  rewardLabel?: string | null;
  isActive: boolean;
}

export interface CartItemEval {
  menuItemId: string;
  categoryId?: string | null;
  unitPrice?: number;
  quantity?: number;
  totalPrice: number;
}

/** Converts UTC Date to IST components cleanly without external tz dependencies. */
export function getNowIST(date = new Date()) {
  const istMs = date.getTime() + 330 * 60 * 1000;
  const ist = new Date(istMs);
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return {
    dayOfWeek: ist.getUTCDay(),
    hhmm: `${hh}:${mm}`,
    date,
  };
}

export function isOfferActiveAt(offer: OfferRule, now = new Date()): boolean {
  if (!offer.isActive) return false;
  if (offer.startDate && now < offer.startDate) return false;
  if (offer.endDate && now > offer.endDate) return false;

  const { dayOfWeek, hhmm } = getNowIST(now);
  if (offer.daysOfWeek && offer.daysOfWeek.length > 0 && !offer.daysOfWeek.includes(dayOfWeek)) {
    return false;
  }

  if (offer.startTime && hhmm < offer.startTime) return false;
  if (offer.endTime && hhmm > offer.endTime) return false;

  return true;
}

/** Evaluates all active offers and picks the single maximum discount + per-item badge labels. */
export function evaluateActiveOffers(
  offers: OfferRule[],
  cartItems: CartItemEval[],
  subtotal: number,
  now = new Date()
) {
  const activeOffers = offers.filter((o) => isOfferActiveAt(o, now));
  const itemBadges: Record<string, string> = {};
  const globalBanners: string[] = [];

  for (const offer of activeOffers) {
    const val = Number(offer.discountValue);
    const label =
      offer.discountType === 'PERCENT'
        ? `${val}% OFF`
        : offer.discountType === 'FREE_ITEM'
          ? offer.rewardLabel || (val > 0 ? `Free Item (₹${val})` : 'FREE ITEM')
          : `₹${val} OFF`;
    if (offer.menuItemId) {
      itemBadges[offer.menuItemId] = label;
    } else if (offer.categoryId) {
      itemBadges[`cat:${offer.categoryId}`] = label;
    } else {
      globalBanners.push(`${offer.title} (${label})`);
    }
  }

  let bestOffer: OfferRule | null = null;
  let bestDiscount = 0;

  for (const offer of activeOffers) {
    if (subtotal < Number(offer.minOrderAmt || 0)) continue;

    let eligibleAmount = subtotal;
    if (offer.menuItemId) {
      eligibleAmount = cartItems
        .filter((i) => i.menuItemId === offer.menuItemId)
        .reduce((s, i) => s + Number(i.totalPrice), 0);
    } else if (offer.categoryId) {
      eligibleAmount = cartItems
        .filter((i) => i.categoryId === offer.categoryId)
        .reduce((s, i) => s + Number(i.totalPrice), 0);
    }

    if (eligibleAmount <= 0) continue;

    const val = Number(offer.discountValue);
    let disc = 0;
    if (offer.discountType === 'PERCENT') {
      disc = (eligibleAmount * val) / 100;
    } else if (offer.discountType === 'FREE_ITEM') {
      const match = offer.rewardItemId
        ? cartItems.find((i) => i.menuItemId === offer.rewardItemId)
        : undefined;
      const itemVal = match
        ? Number(match.unitPrice ?? (match.quantity ? Number(match.totalPrice) / match.quantity : val) ?? val)
        : val;
      disc = Math.min(eligibleAmount, Math.max(0, itemVal || val));
    } else {
      disc = Math.min(eligibleAmount, val);
    }

    if (disc > bestDiscount) {
      bestDiscount = Number(disc.toFixed(2));
      bestOffer = offer;
    }
  }

  return {
    activeOffers,
    bestOffer,
    discountAmount: bestDiscount,
    itemBadges,
    globalBanners,
  };
}
