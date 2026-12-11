/**
 * Personal Visual Theme System for Last Donkey
 *
 * Supports exactly two themes:
 * - 'classic'  (default): Warm cream, ivory, emerald, and brushed gold parlor theme.
 * - 'midnight': Deep charcoal metallic surfaces, warm orange ambient lighting,
 *               emerald glowing accents, and muted-gold framed green baize.
 *
 * Theme preference is strictly local to each player's device/browser and never
 * affects multiplayer synchronization or gameplay logic.
 */

export type AppTheme = 'classic' | 'midnight';

export const THEME_STORAGE_KEY = 'last_donkey_theme_v1';
export const DEFAULT_THEME: AppTheme = 'classic';
export const AVAILABLE_THEMES: readonly AppTheme[] = ['classic', 'midnight'] as const;

export interface ThemeMeta {
  id: AppTheme;
  name: string;
  tagline: string;
  description: string;
  themeColor: string;
  canvasBg: string;
  badge: string;
}

export const THEME_META: Record<AppTheme, ThemeMeta> = {
  classic: {
    id: 'classic',
    name: 'Classic',
    tagline: 'Cream & Brushed Gold',
    description: 'Warm ivory panels, emerald felt, and timeless parlor elegance.',
    themeColor: '#EFE7D8',
    canvasBg: '#EFE7D8',
    badge: 'Default',
  },
  midnight: {
    id: 'midnight',
    name: 'Midnight',
    tagline: 'Charcoal & Warm Amber',
    description: 'Dark metallic surfaces, ambient orange glow, and luminous emerald table.',
    themeColor: '#11141B',
    canvasBg: '#11141B',
    badge: 'Dark',
  },
};

export interface ThemeStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function normalizeTheme(value: unknown): AppTheme {
  return value === 'midnight' ? 'midnight' : 'classic';
}

export function loadSavedTheme(storage?: ThemeStorageLike | null): AppTheme {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return DEFAULT_THEME;
  try {
    return normalizeTheme(target.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

export function saveTheme(theme: AppTheme, storage?: ThemeStorageLike | null): AppTheme {
  const normalized = normalizeTheme(theme);
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (target) {
    try {
      target.setItem(THEME_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage quota or private-mode restrictions
    }
  }
  return normalized;
}

export function getThemeColor(theme: AppTheme): string {
  return THEME_META[normalizeTheme(theme)].themeColor;
}

/**
 * Applies the selected theme synchronously to the document root so both
 * CSS design tokens ([data-theme="midnight"]) and Tailwind `dark:` variants
 * stay perfectly in sync without flashing.
 */
export function applyThemeToDocument(theme: AppTheme): void {
  if (typeof document === 'undefined') return;
  const normalized = normalizeTheme(theme);
  const root = document.documentElement;
  root.dataset.theme = normalized;
  root.classList.toggle('dark', normalized === 'midnight');
  root.style.colorScheme = normalized === 'midnight' ? 'dark' : 'light';

  if (!root.classList.contains('ld-boot-emerald')) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', getThemeColor(normalized));
    }
  }
}
