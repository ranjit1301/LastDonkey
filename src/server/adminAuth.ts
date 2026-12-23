import crypto from 'node:crypto';
import type { LastDonkeyDb } from './db.ts';
import type { AuthenticatedAccountDetails } from './authService.ts';

function parseCsvAllowlist(raw: string | undefined, lowercase: boolean): string[] {
  if (typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((entry) => (lowercase ? entry.trim().toLowerCase() : entry.trim()))
    .filter((entry) => entry.length > 0);
}

function constantTimeMatchAny(value: string, allowlist: readonly string[]): boolean {
  if (!value || allowlist.length === 0) return false;
  const targetBuf = Buffer.from(value, 'utf8');
  let matched = false;
  for (const candidate of allowlist) {
    const candidateBuf = Buffer.from(candidate, 'utf8');
    if (
      candidateBuf.length === targetBuf.length &&
      crypto.timingSafeEqual(candidateBuf, targetBuf)
    ) {
      matched = true;
    }
  }
  return matched;
}

/**
 * Checks whether an authenticated account is explicitly allowlisted as an admin.
 * Fail-closed: returns false if env vars are empty, account is a guest, or account
 * is not verified registered. Never trusts client-provided roles or emails.
 */
export async function isAuthorizedAdminAccount(
  db: LastDonkeyDb,
  account: AuthenticatedAccountDetails | null | undefined,
  env: Record<string, string | undefined> = process.env
): Promise<boolean> {
  if (!account || account.isGuest || !account.isVerifiedRegistered) {
    return false;
  }

  const adminPlayerIds = parseCsvAllowlist(env.ADMIN_PLAYER_IDS, false);
  const adminEmails = parseCsvAllowlist(env.ADMIN_EMAILS, true);
  if (adminPlayerIds.length === 0 && adminEmails.length === 0) {
    return false;
  }

  if (constantTimeMatchAny(account.playerId, adminPlayerIds)) {
    return true;
  }

  if (adminEmails.length > 0 && account.emailVerified) {
    const res = await db.execute(
      `SELECT email_normalized, email_verified_at, deleted_at, is_guest
         FROM players
        WHERE id = ?
        LIMIT 1`,
      [account.playerId]
    );
    const row = res.rows[0] as Record<string, unknown> | undefined;
    if (
      row &&
      Number(row.is_guest ?? 1) === 0 &&
      row.deleted_at == null &&
      row.email_verified_at != null &&
      typeof row.email_normalized === 'string'
    ) {
      return constantTimeMatchAny(row.email_normalized.trim().toLowerCase(), adminEmails);
    }
  }

  return false;
}
