export interface ValidatedModifier {
  name: string;
  price: number;
  group?: string;
}

/**
 * Parses DB modifiers JSON (`[{ name, options: [{ name, price }] }]` or flat `[{ name, price }]`)
 * and validates client `selectedModifiers` strictly against server DB prices.
 */
export function resolveServerItemPricing(
  dbItem: { price: any; modifiers?: any },
  rawSelected: any
): { unitPrice: number; normalizedModifiers: ValidatedModifier[] } {
  const basePrice = Number(dbItem.price || 0);
  const optionLookup = new Map<string, ValidatedModifier>();

  let parsedGroups: any[] = [];
  if (Array.isArray(dbItem.modifiers)) {
    parsedGroups = dbItem.modifiers;
  } else if (typeof dbItem.modifiers === 'string' && dbItem.modifiers.trim()) {
    try {
      const json = JSON.parse(dbItem.modifiers);
      if (Array.isArray(json)) parsedGroups = json;
    } catch {
      parsedGroups = [];
    }
  }

  for (const entry of parsedGroups) {
    if (!entry || typeof entry !== 'object') continue;
    if (Array.isArray(entry.options)) {
      const groupName = typeof entry.name === 'string' ? entry.name.trim() : undefined;
      for (const opt of entry.options) {
        if (!opt || typeof opt.name !== 'string') continue;
        const optName = opt.name.trim();
        const mod: ValidatedModifier = {
          name: optName,
          price: Math.max(0, Number(opt.price || 0)),
          ...(groupName ? { group: groupName } : {}),
        };
        optionLookup.set(optName.toLowerCase(), mod);
        if (groupName) {
          optionLookup.set(`${groupName.toLowerCase()}::${optName.toLowerCase()}`, mod);
        }
      }
    } else if (typeof entry.name === 'string') {
      const optName = entry.name.trim();
      optionLookup.set(optName.toLowerCase(), {
        name: optName,
        price: Math.max(0, Number(entry.price || 0)),
      });
    }
  }

  const normalizedModifiers: ValidatedModifier[] = [];
  const seenKeys = new Set<string>();
  const selectedList = Array.isArray(rawSelected) ? rawSelected : [];

  for (const sel of selectedList) {
    if (!sel) continue;
    const rawName = typeof sel === 'string' ? sel : sel.option || sel.name;
    if (typeof rawName !== 'string' || !rawName.trim()) continue;
    const optKey = rawName.trim().toLowerCase();
    const grpKey =
      typeof sel === 'object' && typeof sel.group === 'string'
        ? `${sel.group.trim().toLowerCase()}::${optKey}`
        : null;

    const matched = (grpKey && optionLookup.get(grpKey)) || optionLookup.get(optKey);
    if (!matched) continue;

    const dedupeKey = `${matched.group || ''}::${matched.name.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    normalizedModifiers.push(matched);
  }

  const modifierDelta = normalizedModifiers.reduce((sum, m) => sum + m.price, 0);
  const unitPrice = Number((basePrice + modifierDelta).toFixed(2));
  return { unitPrice, normalizedModifiers };
}
