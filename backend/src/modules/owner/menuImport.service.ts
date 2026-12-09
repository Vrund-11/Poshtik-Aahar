import { z } from 'zod';
import { db } from '@foodmart/database';
import { env } from '../../config/env';
import { validateImageMagicBytes } from '../../lib/r2';
import { isValidSafeImageUrl, NAMED_AVATAR_VALUE } from '@foodmart/shared';

export const MAX_MENU_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_MENU_PDF_BYTES = 5 * 1024 * 1024;

export class MenuImportError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const importedItemSchema = z.object({
  name: z.string().min(1).max(120),
  nameHi: z.string().max(120).optional().nullable(),
  description: z.string().max(300).optional().nullable(),
  price: z.coerce.number().positive(),
  isVeg: z.boolean().optional(),
  dietaryType: z.enum(['VEG', 'NON_VEG', 'EGG']).optional(),
  spiceLevel: z.coerce.number().int().min(0).max(3).optional().default(0),
  isChefSpecial: z.boolean().optional().default(false),
  isBestseller: z.boolean().optional().default(false),
  imageUrl: z.string().optional().nullable(),
  imageQuery: z.string().max(120).optional().nullable(),
  baseQuery: z.string().max(120).optional().nullable(),
  photoCandidates: z.array(z.string()).optional(),
  modifiers: z.array(z.any()).optional().default([]),
});

export const importedCategorySchema = z.object({
  name: z.string().min(1).max(80),
  items: z.array(importedItemSchema).min(1),
});

export const importedMenuSchema = z.object({
  categories: z.array(importedCategorySchema).min(1),
  mode: z.enum(['ADD_ONLY', 'UPSERT']).optional().default('ADD_ONLY'),
});

export type ImportedCategory = z.infer<typeof importedCategorySchema>;

export function detectImageMimeType(buffer: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (!validateImageMagicBytes(buffer)) return null;
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png';
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  return 'image/webp';
}

export function detectMenuMediaMimeType(
  buffer: Buffer
): 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf' | null {
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF') {
    return 'application/pdf';
  }
  return detectImageMimeType(buffer);
}

function resolveDietary(rawItem: any): { dietaryType: 'VEG' | 'NON_VEG' | 'EGG'; isVeg: boolean } {
  const dt = String(rawItem?.dietaryType || rawItem?.dietary || '').trim().toUpperCase();
  if (dt === 'EGG') return { dietaryType: 'EGG', isVeg: false };
  if (dt === 'NON_VEG' || dt === 'NON-VEG' || dt === 'NONVEG') {
    return { dietaryType: 'NON_VEG', isVeg: false };
  }
  if (dt === 'VEG') return { dietaryType: 'VEG', isVeg: true };
  if (typeof rawItem?.isVeg === 'boolean') {
    return { dietaryType: rawItem.isVeg ? 'VEG' : 'NON_VEG', isVeg: rawItem.isVeg };
  }
  return { dietaryType: 'VEG', isVeg: true };
}

export function normalizeGeminiMenuPayload(raw: unknown): ImportedCategory[] {
  let source: any[] = [];
  if (Array.isArray(raw)) {
    if (raw.length > 0 && Array.isArray((raw[0] as any)?.items)) {
      source = raw;
    } else if (raw.length > 0) {
      const grouped = new Map<string, any[]>();
      for (const row of raw) {
        const cat = String((row as any)?.category || 'Imported Specials').trim() || 'Imported Specials';
        if (!grouped.has(cat)) grouped.set(cat, []);
        grouped.get(cat)!.push(row);
      }
      source = Array.from(grouped.entries()).map(([name, items]) => ({ name, items }));
    }
  } else {
    source = Array.isArray((raw as any)?.categories) ? (raw as any).categories : [];
  }

  const categories: ImportedCategory[] = [];

  for (const cat of source) {
    const catName =
      typeof cat?.name === 'string' && cat.name.trim() ? cat.name.trim().slice(0, 80) : 'Imported Specials';
    const rawItems = Array.isArray(cat?.items) ? cat.items : [];
    const items: ImportedCategory['items'] = [];

    for (const item of rawItems) {
      const name = typeof item?.name === 'string' ? item.name.trim().slice(0, 120) : '';
      const price = Number(item?.price);
      if (!name || !Number.isFinite(price) || price <= 0) continue;

      const spice = Number(item?.spiceLevel);
      const { dietaryType, isVeg } = resolveDietary(item);
      const rawImg = typeof item?.imageUrl === 'string' ? item.imageUrl.trim() : '';
      items.push({
        name,
        nameHi: typeof item?.nameHi === 'string' && item.nameHi.trim() ? item.nameHi.trim().slice(0, 120) : null,
        description:
          typeof item?.description === 'string' && item.description.trim()
            ? item.description.trim().slice(0, 300)
            : null,
        price: Number(price.toFixed(2)),
        isVeg,
        dietaryType,
        spiceLevel: Number.isFinite(spice) ? Math.min(3, Math.max(0, Math.round(spice))) : 0,
        isChefSpecial: Boolean(item?.isChefSpecial),
        isBestseller: Boolean(item?.isBestseller),
        imageUrl: rawImg && isValidSafeImageUrl(rawImg) ? rawImg : null,
        imageQuery:
          typeof item?.imageQuery === 'string' && item.imageQuery.trim()
            ? item.imageQuery.trim().slice(0, 120)
            : name,
        baseQuery:
          typeof item?.baseQuery === 'string' && item.baseQuery.trim()
            ? item.baseQuery.trim().slice(0, 120)
            : name,
        photoCandidates: Array.isArray(item?.photoCandidates)
          ? item.photoCandidates.filter((u: any) => typeof u === 'string' && isValidSafeImageUrl(u)).slice(0, 6)
          : undefined,
        modifiers: Array.isArray(item?.modifiers) ? item.modifiers : [],
      });
    }

    if (items.length > 0) {
      categories.push({ name: catName, items });
    }
  }

  return importedMenuSchema.shape.categories.parse(categories);
}

/**
 * Parses ChatGPT/Gemini pasted JSON (with/without code fences) OR CSV lines:
 * `Category,Dish Name,Price,VEG|NON_VEG|EGG,Description`
 */
export function parseUniversalMenuInput(rawText: string): ImportedCategory[] {
  const cleaned = String(rawText || '')
    .replace(/^\s*```(?:json|csv)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  if (!cleaned) {
    throw new MenuImportError(400, 'Please paste AI JSON or CSV menu text first.');
  }

  if (cleaned.startsWith('{') || cleaned.startsWith('[')) {
    try {
      const parsed = JSON.parse(cleaned);
      return normalizeGeminiMenuPayload(parsed);
    } catch (err: any) {
      if (err instanceof MenuImportError) throw err;
      throw new MenuImportError(422, 'Invalid JSON format. Make sure all quotes and brackets are closed.');
    }
  }

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows: any[] = [];

  for (let i = 0; i < lines.length; i++) {
    const parts = lines[i].split(/\t|,|\|/).map((p) => p.trim().replace(/^"|"$/g, ''));
    if (parts.length < 3) continue;
    const candidatePrice = Number(parts[2].replace(/[^0-9.]/g, ''));
    if (i === 0 && !Number.isFinite(candidatePrice)) continue;
    if (!Number.isFinite(candidatePrice) || candidatePrice <= 0) continue;

    rows.push({
      category: parts[0] || 'Main Menu',
      name: parts[1],
      price: candidatePrice,
      dietaryType: parts[3] || 'VEG',
      description: parts[4] || '',
    });
  }

  if (rows.length === 0) {
    throw new MenuImportError(
      422,
      'Could not parse menu text. Paste valid AI JSON or CSV rows (Category, Dish Name, Price, VEG).'
    );
  }

  return normalizeGeminiMenuPayload(rows);
}

const wikiCache = new Map<string, { urls: string[]; expiresAt: number }>();

export async function searchWikimediaFoodImages(rawQuery: string, limit = 8): Promise<string[]> {
  const q = rawQuery.replace(/[^a-zA-Z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!q) return [];

  const cached = wikiCache.get(q);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.urls;
  }

  const endpoint = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
    q
  )}&gsrlimit=${Math.min(12, Math.max(4, limit))}&prop=imageinfo&iiprop=url|mime&iiurlwidth=400&format=json&origin=*`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(endpoint, {
      headers: { 'User-Agent': 'PostiKKAaharrMenuImporter/1.0 (https://postikkaaharr.in)' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];

    const data: any = await res.json();
    const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
    const urls: string[] = [];

    for (const page of pages as any[]) {
      const info = page?.imageinfo?.[0];
      const mime = String(info?.mime || '').toLowerCase();
      const url = String(info?.thumburl || info?.url || '').trim();
      const titleLower = String(page?.title || '').toLowerCase();

      if (!url || !['image/jpeg', 'image/png', 'image/webp'].includes(mime)) continue;
      if (/\.(svg|pdf|ogv|webm)(\?|$)/i.test(url)) continue;
      if (/map|flag|logo|icon|diagram|locator|emblem|coat_of_arms/i.test(titleLower)) continue;
      if (!urls.includes(url)) urls.push(url);
    }

    wikiCache.set(q, { urls, expiresAt: Date.now() + 10 * 60 * 1000 });
    return urls;
  } catch {
    return [];
  }
}

export async function resolveBatchMenuPhotos(
  restaurantId: string,
  categories: ImportedCategory[]
): Promise<ImportedCategory[]> {
  const existingDishes = await db.menuItem.findMany({
    where: {
      imageUrl: { not: null },
      NOT: { imageUrl: '' },
    },
    select: { name: true, imageUrl: true, category: { select: { menu: { select: { restaurantId: true } } } } },
    take: 500,
    orderBy: { updatedAt: 'desc' },
  });

  existingDishes.sort(
    (a, b) =>
      Number(b.category.menu.restaurantId === restaurantId) -
      Number(a.category.menu.restaurantId === restaurantId)
  );

  const dbImageByName = new Map<string, string>();
  for (const row of existingDishes) {
    if (!row.imageUrl || row.imageUrl === NAMED_AVATAR_VALUE || !isValidSafeImageUrl(row.imageUrl)) continue;
    const key = row.name.trim().toLowerCase();
    if (!dbImageByName.has(key)) dbImageByName.set(key, row.imageUrl);
  }

  const uniqueQueries = new Set<string>();
  for (const cat of categories) {
    for (const item of cat.items) {
      if (item.imageUrl && item.imageUrl !== NAMED_AVATAR_VALUE) continue;
      if (item.imageQuery) uniqueQueries.add(item.imageQuery.trim().toLowerCase());
      if (item.baseQuery) uniqueQueries.add(item.baseQuery.trim().toLowerCase());
    }
  }

  const queryList = Array.from(uniqueQueries);
  const wikiResults = new Map<string, string[]>();
  for (let i = 0; i < queryList.length; i += 6) {
    const slice = queryList.slice(i, i + 6);
    const resolved = await Promise.all(slice.map((q) => searchWikimediaFoodImages(q, 8)));
    slice.forEach((q, idx) => wikiResults.set(q, resolved[idx] || []));
  }

  const usedUrls = new Set<string>();
  const resolvedCategories: ImportedCategory[] = [];

  for (const cat of categories) {
    const items: ImportedCategory['items'] = [];
    for (const item of cat.items) {
      let chosenUrl = item.imageUrl && isValidSafeImageUrl(item.imageUrl) ? item.imageUrl : null;
      const specKey = (item.imageQuery || item.name).trim().toLowerCase();
      const baseKey = (item.baseQuery || item.name).trim().toLowerCase();

      const candidatePool = Array.from(
        new Set([
          ...(dbImageByName.get(item.name.trim().toLowerCase()) ? [dbImageByName.get(item.name.trim().toLowerCase())!] : []),
          ...(wikiResults.get(specKey) || []),
          ...(wikiResults.get(baseKey) || []),
        ])
      );

      if (!chosenUrl || chosenUrl === NAMED_AVATAR_VALUE) {
        const nextUnused = candidatePool.find((u) => !usedUrls.has(u));
        chosenUrl = nextUnused || candidatePool[0] || NAMED_AVATAR_VALUE;
      }

      if (chosenUrl && chosenUrl !== NAMED_AVATAR_VALUE) {
        usedUrls.add(chosenUrl);
      }

      items.push({
        ...item,
        imageUrl: chosenUrl,
        photoCandidates: candidatePool.slice(0, 6),
      });
    }
    resolvedCategories.push({ name: cat.name, items });
  }

  return resolvedCategories;
}

export async function extractMenuFromMedia(
  buffer: Buffer,
  restaurantId?: string
): Promise<ImportedCategory[]> {
  const mimeType = detectMenuMediaMimeType(buffer);
  if (!mimeType) {
    throw new MenuImportError(400, 'Invalid file format. Only JPEG, PNG, WebP, or PDF are allowed.');
  }
  const maxBytes = mimeType === 'application/pdf' ? MAX_MENU_PDF_BYTES : MAX_MENU_IMAGE_BYTES;
  if (buffer.length > maxBytes) {
    throw new MenuImportError(
      400,
      mimeType === 'application/pdf'
        ? 'PDF size exceeds maximum limit of 5MB'
        : 'Image size exceeds maximum limit of 2MB'
    );
  }

  if (!env.GEMINI_API_KEY) {
    throw new MenuImportError(503, 'GEMINI_API_KEY is not configured. Use the free AI JSON/CSV Paste tab instead.');
  }

  const promptText = `You are a restaurant menu extractor for an Indian POS system.
Read the attached menu and extract EVERY category, dish, price, dietary type (VEG, NON_VEG, EGG), spiceLevel (0-3), short description, and Wikimedia search queries (imageQuery + baseQuery).
Return ONLY valid JSON (no markdown fences):
{
  "categories": [
    {
      "name": "Category Name",
      "items": [
        {
          "name": "Dish Name",
          "price": 180,
          "dietaryType": "VEG",
          "spiceLevel": 1,
          "description": "Short 1-line description or empty string",
          "imageQuery": "specific dish name for photo search",
          "baseQuery": "broader parent dish keyword",
          "modifiers": []
        }
      ]
    }
  ]
}
Rules:
- price must be a positive number (choose Single/Regular price if multiple sizes exist, and add size options under modifiers: [{"name":"Size","required":true,"options":[{"name":"Regular","price":0},{"name":"Large","price":80}]}]).
- Never invent dishes not in the file.`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
      env.GEMINI_API_KEY
    )}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: promptText },
              {
                inlineData: {
                  mimeType,
                  data: buffer.toString('base64'),
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new MenuImportError(502, `Gemini Vision API error (${res.status}): ${errText.slice(0, 120)}`);
  }

  const json: any = await res.json();
  const text: string | undefined = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new MenuImportError(422, 'Gemini Vision did not detect any readable text in this file.');
  }

  let parsedRaw: unknown;
  try {
    const cleaned = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    parsedRaw = JSON.parse(cleaned);
  } catch {
    throw new MenuImportError(422, 'Gemini Vision returned unreadable JSON for this menu.');
  }

  let normalized: ImportedCategory[];
  try {
    normalized = normalizeGeminiMenuPayload(parsedRaw);
  } catch {
    throw new MenuImportError(422, 'No valid dishes with prices were detected in this file.');
  }

  if (restaurantId) {
    return resolveBatchMenuPhotos(restaurantId, normalized);
  }
  return normalized;
}

export async function extractMenuFromImage(buffer: Buffer): Promise<ImportedCategory[]> {
  if (buffer.length > MAX_MENU_IMAGE_BYTES) {
    throw new MenuImportError(400, 'Image size exceeds maximum limit of 2MB');
  }
  const mimeType = detectImageMimeType(buffer);
  if (!mimeType) {
    throw new MenuImportError(400, 'Invalid image format. Only JPEG, PNG, and WebP are allowed.');
  }
  return extractMenuFromMedia(buffer);
}

export async function getOrCreateMainMenuId(restaurantId: string): Promise<string> {
  let menu = await db.menu.findFirst({ where: { restaurantId, isActive: true } });
  if (!menu) {
    menu = await db.menu.create({ data: { restaurantId, name: 'Main Menu', isActive: true } });
  }
  return menu.id;
}

export async function commitImportedMenu(
  menuId: string,
  categories: ImportedCategory[],
  mode: 'ADD_ONLY' | 'UPSERT' = 'ADD_ONLY'
) {
  return db.$transaction(async (tx) => {
    const existingCats = await tx.menuCategory.findMany({
      where: { menuId },
      include: { items: { select: { id: true, name: true, sortOrder: true, imageUrl: true } } },
      orderBy: { sortOrder: 'asc' },
    });

    const catByLower = new Map(existingCats.map((c) => [c.name.trim().toLowerCase(), c]));
    let nextCatSort = existingCats.reduce((max, c) => Math.max(max, c.sortOrder), 0) + 1;

    let createdCategories = 0;
    let createdItems = 0;
    let updatedItems = 0;

    for (const catInput of categories) {
      const catKey = catInput.name.trim().toLowerCase();
      let categoryId = catByLower.get(catKey)?.id;
      const existingItemsMap = new Map<string, { id: string; imageUrl: string | null }>(
        (catByLower.get(catKey)?.items || []).map((i) => [
          i.name.trim().toLowerCase(),
          { id: i.id, imageUrl: i.imageUrl },
        ])
      );
      let nextItemSort =
        (catByLower.get(catKey)?.items || []).reduce((max, i) => Math.max(max, i.sortOrder), 0) + 1;

      if (!categoryId) {
        const createdCat = await tx.menuCategory.create({
          data: {
            menuId,
            name: catInput.name.trim(),
            sortOrder: nextCatSort++,
            isActive: true,
          },
        });
        categoryId = createdCat.id;
        catByLower.set(catKey, { ...createdCat, items: [] });
        createdCategories++;
      }

      for (const item of catInput.items) {
        const itemKey = item.name.trim().toLowerCase();
        const existingItem = existingItemsMap.get(itemKey);
        const dietaryType = item.dietaryType || (item.isVeg === false ? 'NON_VEG' : 'VEG');
        const isVeg = dietaryType === 'VEG';
        const safeImg =
          item.imageUrl && isValidSafeImageUrl(item.imageUrl) ? item.imageUrl : null;

        if (existingItem) {
          if (mode === 'UPSERT') {
            const keepCuratedPhoto =
              existingItem.imageUrl &&
              existingItem.imageUrl !== NAMED_AVATAR_VALUE &&
              existingItem.imageUrl.trim() !== '';
            await tx.menuItem.update({
              where: { id: existingItem.id },
              data: {
                price: item.price,
                isVeg,
                dietaryType,
                nameHi: item.nameHi ?? undefined,
                description: item.description ?? undefined,
                spiceLevel: item.spiceLevel ?? 0,
                isChefSpecial: Boolean(item.isChefSpecial),
                isBestseller: Boolean(item.isBestseller),
                modifiers: JSON.stringify(item.modifiers || []),
                ...(keepCuratedPhoto ? {} : safeImg ? { imageUrl: safeImg } : {}),
              },
            });
            updatedItems++;
          }
          continue;
        }

        await tx.menuItem.create({
          data: {
            categoryId,
            name: item.name.trim(),
            nameHi: item.nameHi || null,
            description: item.description || null,
            price: item.price,
            imageUrl: safeImg,
            isVeg,
            dietaryType,
            isAvailable: true,
            spiceLevel: item.spiceLevel ?? 0,
            isChefSpecial: Boolean(item.isChefSpecial),
            isBestseller: Boolean(item.isBestseller),
            sortOrder: nextItemSort++,
            modifiers: JSON.stringify(item.modifiers || []),
          },
        });
        existingItemsMap.set(itemKey, { id: 'created', imageUrl: safeImg });
        createdItems++;
      }
    }

    return { createdCategories, createdItems, updatedItems };
  });
}
