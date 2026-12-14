/**
 * Secure CLI tool to provision or hash credentials for the dedicated
 * Google Play reviewer account without ever hardcoding secrets.
 *
 * Usage:
 *   1. Generate a scrypt hash for Render's PLAY_REVIEWER_PASSWORD_HASH env var:
 *        PLAY_REVIEWER_PASSWORD="<strong-password>" npm run provision:reviewer -- --hash-only
 *      or pipe via stdin (avoids shell history):
 *        printf '%s' '<strong-password>' | npm run provision:reviewer -- --hash-only
 *
 *   2. Provision directly into the configured database (Turso or local SQLite):
 *        TURSO_DATABASE_URL="..." TURSO_AUTH_TOKEN="..." \
 *        PLAY_REVIEWER_EMAIL="reviewer@example.com" \
 *        PLAY_REVIEWER_PASSWORD_HASH="scrypt:..." \
 *        npm run provision:reviewer
 */
import 'dotenv/config';
import { createLastDonkeyDb } from '../src/server/db.ts';
import { ProfileStore, resolveServerOwnershipIdentity } from '../src/server/profileStore.ts';
import {
  AuthService,
  MIN_REVIEWER_PASSWORD_LENGTH,
  hashPassword,
} from '../src/server/authService.ts';

async function readStdinText(): Promise<string> {
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString('utf8').replace(/[\r\n]+$/g, '');
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));

  if (args.has('--hash-only')) {
    const candidate = process.env.PLAY_REVIEWER_PASSWORD || (await readStdinText());
    if (
      !candidate ||
      candidate.length < MIN_REVIEWER_PASSWORD_LENGTH ||
      candidate.length > 128
    ) {
      console.error(
        `Error: Provide a password between ${MIN_REVIEWER_PASSWORD_LENGTH} and 128 characters via PLAY_REVIEWER_PASSWORD or stdin.`
      );
      process.exitCode = 1;
      return;
    }
    // Output only the scrypt hash (never echo the plaintext password).
    console.log(hashPassword(candidate));
    return;
  }

  const db = createLastDonkeyDb();
  try {
    await db.init();
    const profileStore = new ProfileStore(db, resolveServerOwnershipIdentity());
    const authService = new AuthService(db, profileStore);
    const result = await authService.syncPlayReviewerAccountFromEnv(process.env);

    if (result.status === 'disabled') {
      console.error(
        'Error: Set PLAY_REVIEWER_EMAIL plus PLAY_REVIEWER_PASSWORD_HASH (recommended) or PLAY_REVIEWER_PASSWORD before running this script.'
      );
      process.exitCode = 1;
      return;
    }

    if (result.status === 'error') {
      console.error(`Error (${result.code}): ${result.message}`);
      process.exitCode = 1;
      return;
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          dialect: db.dialectLabel,
          status: result.status,
          passwordRotated: result.passwordRotated,
          playerId: result.account.playerId,
          nickname: result.account.nickname,
          emailMasked: result.account.emailMasked,
          isVerifiedRegistered: result.account.isVerifiedRegistered,
          authProvider: result.account.authProvider,
        },
        null,
        2
      )
    );
  } finally {
    db.close();
  }
}

void main();
