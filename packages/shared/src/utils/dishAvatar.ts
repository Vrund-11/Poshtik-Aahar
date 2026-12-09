export type DishDietaryType = 'VEG' | 'NON_VEG' | 'EGG';

export const NAMED_AVATAR_VALUE = 'avatar:named';

export function isValidSafeImageUrl(val: string | null | undefined): boolean {
  if (!val || val === '') return true;
  if (val === NAMED_AVATAR_VALUE) return true;
  const trimmed = val.trim();
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:') || lower.startsWith('data:')) {
    return false;
  }
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getDishInitials(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'FM';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Generate a single deterministic SVG badge URI for dishes without external photos. */
export function buildNamedDishAvatarUri(
  name: string,
  dietaryType: DishDietaryType | boolean = 'VEG'
): string {
  const initials = escapeXml(getDishInitials(name));
  const label = escapeXml((name || 'Dish').trim().slice(0, 18));
  const mode: DishDietaryType =
    typeof dietaryType === 'boolean' ? (dietaryType ? 'VEG' : 'NON_VEG') : dietaryType;
  const palette =
    mode === 'NON_VEG'
      ? { bg: '#FFF1F2', border: '#FECDD3', dot: '#DC2626', text: '#881337' }
      : mode === 'EGG'
        ? { bg: '#FEFCE8', border: '#FEF08A', dot: '#CA8A04', text: '#713F12' }
        : { bg: '#FFF7ED', border: '#FED7AA', dot: '#16A34A', text: '#9A3412' };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><rect width="160" height="120" rx="14" fill="${palette.bg}" stroke="${palette.border}" stroke-width="2"/><rect x="132" y="10" width="16" height="16" rx="3" fill="#fff" stroke="${palette.dot}" stroke-width="2"/><circle cx="140" cy="18" r="4.5" fill="${palette.dot}"/><text x="80" y="64" text-anchor="middle" font-family="system-ui,sans-serif" font-size="30" font-weight="800" fill="${palette.text}">${initials}</text><text x="80" y="96" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" font-weight="600" fill="${palette.text}">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
