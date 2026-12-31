export interface ValidatedModifier {
  name: string;
  price: number;
  group?: string;
}

/** Resolve every selected modifier against the server menu, never client prices. */
export function resolveServerItemPricing(
  dbItem: { price: any; modifiers?: any },
  rawSelected: any
): { unitPrice: number; normalizedModifiers: ValidatedModifier[] } {
  const basePrice = Number(dbItem.price);
  if (!Number.isFinite(basePrice) || basePrice < 0) throw new Error('Menu item price is invalid. Ask the restaurant to update its menu.');
  const optionPrice = (value: unknown) => {
    const price = Number(value ?? 0);
    if (!Number.isFinite(price) || price < 0) throw new Error('Modifier price is invalid. Ask the restaurant to update its menu.');
    return price;
  };
  let groups: any[] = [];
  if (Array.isArray(dbItem.modifiers)) groups = dbItem.modifiers;
  else if (typeof dbItem.modifiers === 'string' && dbItem.modifiers.trim()) {
    try {
      const parsed = JSON.parse(dbItem.modifiers);
      if (!Array.isArray(parsed)) throw new Error('Invalid modifier configuration');
      groups = parsed;
    } catch {
      throw new Error('Modifier configuration is invalid. Ask the restaurant to update its menu.');
    }
  } else if (dbItem.modifiers != null && dbItem.modifiers !== '') {
    throw new Error('Modifier configuration is invalid. Ask the restaurant to update its menu.');
  }

  const options: ValidatedModifier[] = [];
  const groupNames = new Set<string>();
  const invalidConfig = () => { throw new Error('Modifier configuration is invalid. Ask the restaurant to update its menu.'); };
  for (const entry of groups) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) invalidConfig();
    const group = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (!group) invalidConfig();
    if ('options' in entry) {
      if (!Array.isArray(entry.options) || !entry.options.length) invalidConfig();
      const key = group.toLowerCase();
      if (groupNames.has(key)) invalidConfig();
      groupNames.add(key);
      if (entry.required !== undefined && typeof entry.required !== 'boolean') invalidConfig();
      for (const limit of [entry.minSelections, entry.maxSelections]) {
        if (limit !== undefined && (!Number.isInteger(limit) || limit < 0)) invalidConfig();
      }
      const minimum = Math.max(entry.required === true ? 1 : 0, entry.minSelections ?? 0);
      if (entry.maxSelections !== undefined &&
          (entry.maxSelections < 1 || minimum > entry.maxSelections || entry.maxSelections > entry.options.length)) invalidConfig();
      if (minimum > entry.options.length) invalidConfig();
      const optionNames = new Set<string>();
      for (const option of entry.options) {
        if (!option || typeof option.name !== 'string' || !option.name.trim()) invalidConfig();
        const key = option.name.trim().toLowerCase();
        if (optionNames.has(key)) invalidConfig();
        optionNames.add(key);
        options.push({ name: option.name.trim(), price: optionPrice(option.price), ...(group ? { group } : {}) });
      }
    } else if (group) {
      options.push({ name: group, price: optionPrice(entry.price) });
    }
  }

  const normalizedModifiers: ValidatedModifier[] = [];
  const seen = new Set<string>();
  const lookup = (name: string, group: string | null) => options.filter((option) =>
    option.name.toLowerCase() === name.toLowerCase() &&
    (group === null || (option.group || '').toLowerCase() === group.toLowerCase())
  );
  for (const selected of Array.isArray(rawSelected) ? rawSelected : []) {
    const name = typeof selected === 'string' ? selected : selected?.option || selected?.name;
    const groupValue = typeof selected === 'object' && selected
      ? selected.group ?? selected.groupName : undefined;
    if (typeof name !== 'string' || !name.trim() ||
        (groupValue !== undefined && (typeof groupValue !== 'string' || !groupValue.trim()))) {
      throw new Error('Selected modifier is invalid. Refresh the menu and select it again.');
    }
    const group = typeof groupValue === 'string' ? groupValue.trim() : null;
    const full = lookup(name.trim(), group);
    // Legacy guest carts joined several options with commas. Only accept a split
    // when every component has exactly one match and there is no full-name match.
    const pieces = name.split(',').map((piece: string) => piece.trim());
    const split = group !== null && pieces.length > 1 && pieces.every((piece: string) => piece && lookup(piece, group).length === 1)
      ? pieces.map((piece: string) => lookup(piece, group)[0]) : [];
    if (full.length > 1 || (full.length && split.length) || (!full.length && !split.length)) {
      throw new Error('Selected modifier is unavailable or ambiguous. Refresh the menu and select it again.');
    }
    for (const matched of full.length ? full : split) {
      const key = `${(matched.group || '').toLowerCase()}::${matched.name.toLowerCase()}`;
      if (!seen.has(key)) { seen.add(key); normalizedModifiers.push(matched); }
    }
  }
  // Flat legacy options are not groups and have no minimum requirement.
  for (const entry of groups) {
    if (!entry || !Array.isArray(entry.options) || typeof entry.name !== 'string') continue;
    const groupName = entry.name.trim().toLowerCase();
    const count = normalizedModifiers.filter((modifier) =>
      (modifier.group || '').toLowerCase() === groupName
    ).length;
    const minimum = Math.max(entry.required === true ? 1 : 0,
      Number.isInteger(entry.minSelections) && entry.minSelections >= 0 ? entry.minSelections : 0);
    if (count < minimum) {
      throw new Error(`Select at least ${minimum} option(s) for ${entry.name}.`);
    }
    if (Number.isInteger(entry.maxSelections) && entry.maxSelections >= 1 && count > entry.maxSelections) {
      throw new Error(`Select no more than ${entry.maxSelections} option(s) for ${entry.name}.`);
    }
  }
  const unitPrice = Number((basePrice + normalizedModifiers.reduce((sum, m) => sum + m.price, 0)).toFixed(2));
  return { unitPrice, normalizedModifiers };
}
