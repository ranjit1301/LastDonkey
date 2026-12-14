export type PublicLegalRoute = 'delete-account' | 'privacy';

export const PUBLIC_SUPPORT_EMAIL = 'lastdonkeygame@gmail.com';
export const PUBLIC_APP_ORIGIN = 'https://lastdonkey.onrender.com';
export const PUBLIC_DELETE_ACCOUNT_PATH = '/delete-account';
export const PUBLIC_PRIVACY_POLICY_PATH = '/privacy';

/**
 * Matches standalone public compliance routes that must load directly without
 * requiring authentication, showing the game startup splash, or auto-creating
 * a guest profile record.
 */
export function parsePublicLegalRoute(pathname: string | undefined | null): PublicLegalRoute | null {
  if (!pathname) return null;
  const normalized = pathname.trim().toLowerCase().replace(/\/+$/, '') || '/';
  if (normalized === '/delete-account') return 'delete-account';
  if (normalized === '/privacy' || normalized === '/privacy-policy') return 'privacy';
  return null;
}
