import crypto from 'node:crypto';
import type { InStatement } from '@libsql/client';
import type { LastDonkeyDb } from './db.ts';
import {
  ProfileStore,
  normalizeRecoveryCode,
  sanitizeNickname,
  type PlayerProfileSummary,
} from './profileStore.ts';
import {
  createEnvVerificationTransport,
  getPlayerFriendlyEmailFailureMessage,
  type VerificationProviderStatus,
  type VerificationTransport,
} from './verificationProviders.ts';

export type AccountStatus = 'guest' | 'pending_verification' | 'verified' | 'deleted';

export interface AuthenticatedAccountDetails {
  playerId: string;
  nickname: string;
  avatarId: string;
  isGuest: boolean;
  accountStatus: AccountStatus;
  isVerifiedRegistered: boolean;
  emailMasked: string | null;
  emailVerified: boolean;
  phoneMasked: string | null;
  phoneVerified: boolean;
  ageConfirmed18Plus: boolean;
  termsAccepted: boolean;
  privacyAccepted: boolean;
  authProvider: string | null;
  hasPassword: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface RegisterAccountInput {
  displayName: string;
  email: string;
  countryCode?: string;
  mobileNumber?: string;
  password: string;
  avatarId?: string;
  ageConfirmed18Plus: boolean;
  acceptedTermsAndPrivacy: boolean;
  /** Optional existing authenticated guest player ID to upgrade in-place (preserving stats/history) */
  existingGuestPlayerId?: string | null;
  userAgent?: string | null;
}

export interface GoogleSignInInput {
  googleSubject: string;
  email: string;
  displayName: string;
  avatarId?: string;
  existingGuestPlayerId?: string | null;
  userAgent?: string | null;
}

export interface AuthServiceError {
  ok: false;
  status: number;
  code: string;
  message: string;
}

export interface AuthSuccessWithSession {
  ok: true;
  account: AuthenticatedAccountDetails;
  sessionToken: string;
  emailDelivery?: { sent: boolean; code?: string; message?: string };
  smsDelivery?: { sent: boolean; code?: string; message?: string };
}

export interface SimpleAuthSuccess {
  ok: true;
  account?: AuthenticatedAccountDetails;
  message?: string;
}

export const PLAY_REVIEWER_AUTH_PROVIDER = 'play_reviewer' as const;
export const MIN_REVIEWER_PASSWORD_LENGTH = 12;
export const LEGACY_LINK_CHALLENGE_TTL_MS = 10 * 60_000;
export const MAX_LINK_CHALLENGE_ATTEMPTS = 5;
export const ACCOUNT_LINK_REQUIRED_MESSAGE =
  'We found your existing Last Donkey account. Link your Google account to continue playing with your existing profile, statistics and match history.';

export interface IssuedAccountLinkChallenge {
  linkToken: string;
  emailMasked: string;
  hasPassword: boolean;
  expiresAt: number;
  message: string;
}

export interface AccountLinkChallengePreview {
  emailMasked: string;
  hasPassword: boolean;
  expiresAt: number;
  message: string;
}

const DUMMY_SCRYPT_HASH =
  'scrypt:00000000000000000000000000000000:00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';

function isEligibleLegacyProvider(provider: string | null): boolean {
  return provider === null || provider === 'email' || provider === 'email_phone';
}

export interface PlayReviewerProvisionInput {
  email: string;
  password?: string;
  passwordHash?: string;
  displayName?: string;
  avatarId?: string;
}

export type PlayReviewerProvisionResult =
  | {
      ok: true;
      action: 'created' | 'updated' | 'unchanged';
      passwordRotated: boolean;
      account: AuthenticatedAccountDetails;
    }
  | AuthServiceError;

export type PlayReviewerEnvSyncResult =
  | { status: 'disabled' }
  | {
      status: 'created' | 'updated' | 'unchanged';
      passwordRotated: boolean;
      account: AuthenticatedAccountDetails;
    }
  | {
      status: 'error';
      code: string;
      message: string;
    };

export type PublicAccountDeletionInput =
  | {
      method: 'password';
      identifier: string;
      password: string;
      confirmText: string;
    }
  | {
      method: 'recovery_code';
      recoveryCode: string;
      confirmText: string;
    };

export type AccountDeletionResult = { ok: true; deletedAt: number } | AuthServiceError;

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const CHALLENGE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const CHALLENGE_COOLDOWN_MS = 30 * 1000; // 30 seconds between resends
const MAX_CHALLENGE_ATTEMPTS = 5;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SCRYPT_HASH_REGEX = /^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/i;

export function normalizeEmail(raw: unknown): string | null {
  const trimmed = String(raw ?? '').trim().toLowerCase();
  if (!trimmed || trimmed.length > 254 || !EMAIL_REGEX.test(trimmed)) return null;
  return trimmed;
}

export function maskEmail(normalizedEmail: string): string {
  const [local, domain] = normalizedEmail.split('@');
  if (!local || !domain) return '***';
  const visible = local.length <= 2 ? local[0] ?? '*' : `${local.slice(0, 2)}${'*'.repeat(Math.min(5, local.length - 2))}`;
  return `${visible}@${domain}`;
}

export function normalizePhoneE164(countryCodeRaw: unknown, numberRaw: unknown): string | null {
  const ccDigits = String(countryCodeRaw ?? '').replace(/[^\d]/g, '');
  const localDigits = String(numberRaw ?? '').replace(/[^\d]/g, '').replace(/^0+/, '');
  if (ccDigits.length < 1 || ccDigits.length > 4) return null;
  if (localDigits.length < 6 || localDigits.length > 14) return null;
  const full = `+${ccDigits}${localDigits}`;
  if (full.length < 8 || full.length > 16) return null;
  return full;
}

export function parseFullPhoneE164(raw: unknown): string | null {
  const cleaned = String(raw ?? '').trim().replace(/[\s()-]/g, '');
  if (!cleaned.startsWith('+')) return null;
  const digits = cleaned.slice(1).replace(/[^\d]/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return `+${digits}`;
}

export function maskPhoneE164(e164: string): string {
  const digits = e164.replace(/[^\d]/g, '');
  if (digits.length < 5) return '+***';
  const last4 = digits.slice(-4);
  const prefixLen = Math.min(3, Math.max(1, digits.length - 7));
  return `+${digits.slice(0, prefixLen)} ••••••${last4}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function isValidScryptPasswordHash(value: unknown): value is string {
  return typeof value === 'string' && SCRYPT_HASH_REGEX.test(value.trim());
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

function hashVerificationCode(code: string, salt: string): string {
  return `${salt}:${crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex')}`;
}

function verifyHashedCode(code: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const actualHex = crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
  const a = Buffer.from(actualHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function rowToAccountDetails(row: Record<string, unknown>): AuthenticatedAccountDetails {
  const emailVerified = row.email_verified_at !== null && row.email_verified_at !== undefined;
  const phoneVerified = row.phone_verified_at !== null && row.phone_verified_at !== undefined;
  const deleted = row.deleted_at !== null && row.deleted_at !== undefined;
  const rawStatus = String(row.account_status ?? (Number(row.is_guest ?? 1) === 1 ? 'guest' : 'verified'));
  const accountStatus: AccountStatus = deleted
    ? 'deleted'
    : rawStatus === 'verified' || (emailVerified && Number(row.is_guest ?? 1) === 0)
      ? 'verified'
      : rawStatus === 'pending_verification'
        ? 'pending_verification'
        : 'guest';

  const isVerifiedRegistered =
    !deleted && accountStatus === 'verified' && emailVerified && Number(row.is_guest ?? 1) === 0;

  return {
    playerId: String(row.id),
    nickname: String(row.nickname),
    avatarId: String(row.avatar_id),
    isGuest: !isVerifiedRegistered && accountStatus !== 'pending_verification',
    accountStatus,
    isVerifiedRegistered,
    emailMasked: row.email_masked ? String(row.email_masked) : null,
    emailVerified,
    phoneMasked: row.phone_masked ? String(row.phone_masked) : null,
    phoneVerified,
    ageConfirmed18Plus: row.age_confirmed_18_at !== null && row.age_confirmed_18_at !== undefined,
    termsAccepted: row.terms_accepted_at !== null && row.terms_accepted_at !== undefined,
    privacyAccepted: row.privacy_accepted_at !== null && row.privacy_accepted_at !== undefined,
    authProvider: row.auth_provider ? String(row.auth_provider) : null,
    hasPassword: Boolean(row.password_hash),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export class AuthService {
  private readonly db: LastDonkeyDb;
  private readonly profileStore: ProfileStore;
  private readonly transport: VerificationTransport;

  constructor(
    db: LastDonkeyDb,
    profileStore: ProfileStore,
    transport: VerificationTransport = createEnvVerificationTransport()
  ) {
    this.db = db;
    this.profileStore = profileStore;
    this.transport = transport;
  }

  getProviderStatus(): VerificationProviderStatus {
    return this.transport.getStatus();
  }

  isEmailAuthEnabled(): boolean {
    return this.transport.getStatus().emailAuthEnabled === true;
  }

  private emailAuthDisabledError(): AuthServiceError {
    return {
      ok: false,
      status: 403,
      code: 'EMAIL_AUTH_DISABLED',
      message:
        'Email registration and sign-in are temporarily disabled. Please continue with Google Sign-In or play as a Guest.',
    };
  }

  isMobileOtpEnabled(): boolean {
    return this.transport.getStatus().mobileOtpEnabled;
  }

  /**
   * Authenticates either:
   * 1. A registered/pending account session Bearer token (`lds_...`) stored in `auth_sessions`, OR
   * 2. A legacy guest Bearer credential (`ply_...:secret`) via `ProfileStore`.
   */
  async authenticateRequest(
    authorizationHeader: string | undefined
  ): Promise<AuthenticatedAccountDetails | null> {
    if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) return null;
    const raw = authorizationHeader.slice('Bearer '.length).trim();
    if (!raw) return null;

    if (raw.startsWith('lds_')) {
      const tokenHash = sha256Hex(raw);
      const now = Date.now();
      const res = await this.db.execute(
        `SELECT p.*
         FROM auth_sessions s
         JOIN players p ON p.id = s.player_id
         WHERE s.token_hash = ?
           AND s.revoked_at IS NULL
           AND s.expires_at > ?
           AND p.deleted_at IS NULL
         LIMIT 1`,
        [tokenHash, now]
      );
      if (res.rows.length === 0) return null;
      return rowToAccountDetails(res.rows[0] as Record<string, unknown>);
    }

    const sep = raw.indexOf(':');
    if (sep <= 0) return null;
    const playerId = raw.slice(0, sep);
    const secret = raw.slice(sep + 1);
    const verified: PlayerProfileSummary | null = await this.profileStore.authenticateProfile(
      playerId,
      secret
    );
    if (!verified) return null;
    return this.getAccountDetails(verified.playerId);
  }

  async getAccountDetails(playerId: string): Promise<AuthenticatedAccountDetails | null> {
    const res = await this.db.execute(
      `SELECT * FROM players WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      [playerId]
    );
    if (res.rows.length === 0) return null;
    return rowToAccountDetails(res.rows[0] as Record<string, unknown>);
  }

  async isPlayerVerifiedRegistered(playerId: string | null | undefined): Promise<boolean> {
    if (!playerId) return false;
    const details = await this.getAccountDetails(playerId);
    return Boolean(details?.isVerifiedRegistered);
  }

  private async createSession(playerId: string, userAgent?: string | null): Promise<string> {
    const rawToken = `lds_${crypto.randomBytes(32).toString('base64url')}`;
    const tokenHash = sha256Hex(rawToken);
    const now = Date.now();
    await this.db.execute(
      `INSERT INTO auth_sessions (token_hash, player_id, created_at, expires_at, revoked_at, user_agent)
       VALUES (?, ?, ?, ?, NULL, ?)`,
      [tokenHash, playerId, now, now + SESSION_TTL_MS, userAgent ? userAgent.slice(0, 200) : null]
    );
    return rawToken;
  }

  private async checkDuplicateVerifiedIdentity(
    emailNormalized: string,
    phoneE164: string | null,
    excludePlayerId?: string | null
  ): Promise<AuthServiceError | null> {
    const emailRes = await this.db.execute(
      `SELECT id FROM players
       WHERE email_normalized = ?
         AND email_verified_at IS NOT NULL
         AND deleted_at IS NULL
       LIMIT 1`,
      [emailNormalized]
    );
    if (emailRes.rows.length > 0 && String((emailRes.rows[0] as Record<string, unknown>).id) !== excludePlayerId) {
      return {
        ok: false,
        status: 409,
        code: 'DUPLICATE_EMAIL',
        message: 'An account with this verified email address already exists. Please sign in or recover your account.',
      };
    }

    if (phoneE164) {
      const phoneRes = await this.db.execute(
        `SELECT id FROM players
         WHERE phone_e164 = ?
           AND phone_verified_at IS NOT NULL
           AND deleted_at IS NULL
         LIMIT 1`,
        [phoneE164]
      );
      if (phoneRes.rows.length > 0 && String((phoneRes.rows[0] as Record<string, unknown>).id) !== excludePlayerId) {
        return {
          ok: false,
          status: 409,
          code: 'DUPLICATE_PHONE',
          message: 'An account with this verified mobile number already exists. Please sign in or recover your account.',
        };
      }
    }

    return null;
  }

  async registerAccount(
    input: RegisterAccountInput
  ): Promise<AuthSuccessWithSession | AuthServiceError> {
    if (!this.isEmailAuthEnabled()) {
      return this.emailAuthDisabledError();
    }

    const displayName = sanitizeNickname(input.displayName, '');
    if (displayName.length < 2) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_DISPLAY_NAME',
        message: 'Display name must be between 2 and 20 characters.',
      };
    }

    const emailNormalized = normalizeEmail(input.email);
    if (!emailNormalized) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_EMAIL',
        message: 'Please enter a valid email address.',
      };
    }

    const rawMobile = String(input.mobileNumber ?? '').trim();
    let phoneE164: string | null = null;
    if (rawMobile.length > 0) {
      phoneE164 = normalizePhoneE164(input.countryCode || '+1', rawMobile);
      if (!phoneE164) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_PHONE',
          message: 'Please enter a valid country code and mobile number, or leave it blank.',
        };
      }
    }

    const password = String(input.password ?? '');
    if (password.length < 8 || password.length > 128) {
      return {
        ok: false,
        status: 400,
        code: 'WEAK_PASSWORD',
        message: 'Password must be at least 8 characters long.',
      };
    }

    if (input.ageConfirmed18Plus !== true) {
      return {
        ok: false,
        status: 400,
        code: 'AGE_CONFIRMATION_REQUIRED',
        message: 'You must confirm that you are 18 years or older to create a registered profile.',
      };
    }

    if (input.acceptedTermsAndPrivacy !== true) {
      return {
        ok: false,
        status: 400,
        code: 'TERMS_REQUIRED',
        message: 'You must accept the Terms of Service and Privacy Policy to register.',
      };
    }

    const dupError = await this.checkDuplicateVerifiedIdentity(
      emailNormalized,
      phoneE164,
      input.existingGuestPlayerId
    );
    if (dupError) return dupError;

    const now = Date.now();
    const passwordHash = hashPassword(password);
    const emailMasked = maskEmail(emailNormalized);
    const phoneMasked = phoneE164 ? maskPhoneE164(phoneE164) : null;

    let playerId: string;
    let canUpgradeExisting = false;
    if (input.existingGuestPlayerId) {
      const existing = await this.db.execute(
        `SELECT id, is_guest, account_status FROM players WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
        [input.existingGuestPlayerId]
      );
      if (existing.rows.length > 0) {
        const row = existing.rows[0] as Record<string, unknown>;
        if (String(row.account_status ?? 'guest') !== 'verified') {
          canUpgradeExisting = true;
        }
      }
    }

    if (canUpgradeExisting && input.existingGuestPlayerId) {
      playerId = input.existingGuestPlayerId;
      await this.db.execute(
        `UPDATE players
         SET nickname = ?,
             avatar_id = COALESCE(NULLIF(?, ''), avatar_id),
             account_status = 'pending_verification',
             email_normalized = ?,
             email_masked = ?,
             email_verified_at = NULL,
             phone_e164 = ?,
             phone_masked = ?,
             phone_verified_at = NULL,
             password_hash = ?,
             age_confirmed_18_at = ?,
             terms_accepted_at = ?,
             privacy_accepted_at = ?,
             updated_at = ?
         WHERE id = ?`,
        [
          displayName,
          input.avatarId ?? '',
          emailNormalized,
          emailMasked,
          phoneE164,
          phoneMasked,
          passwordHash,
          now,
          now,
          now,
          now,
          playerId,
        ]
      );
    } else {
      const created = await this.profileStore.createGuestProfile({
        nickname: displayName,
        avatarId: input.avatarId,
      });
      playerId = created.profile.playerId;
      await this.db.execute(
        `UPDATE players
         SET account_status = 'pending_verification',
             email_normalized = ?,
             email_masked = ?,
             email_verified_at = NULL,
             phone_e164 = ?,
             phone_masked = ?,
             phone_verified_at = NULL,
             password_hash = ?,
             age_confirmed_18_at = ?,
             terms_accepted_at = ?,
             privacy_accepted_at = ?,
             updated_at = ?
         WHERE id = ?`,
        [
          emailNormalized,
          emailMasked,
          phoneE164,
          phoneMasked,
          passwordHash,
          now,
          now,
          now,
          now,
          playerId,
        ]
      );
    }

    const sessionToken = await this.createSession(playerId, input.userAgent);
    const emailResult = await this.sendVerificationCodeInternal({
      playerId,
      purpose: 'email_verification',
      channel: 'email',
      targetValue: emailNormalized,
      displayName,
    });

    // Only dispatch mobile OTP when the mobile OTP feature flag is explicitly enabled AND a phone was supplied.
    let smsDelivery: { sent: boolean; code?: string; message?: string } | undefined;
    if (this.isMobileOtpEnabled() && phoneE164) {
      const smsResult = await this.sendVerificationCodeInternal({
        playerId,
        purpose: 'phone_verification',
        channel: 'sms',
        targetValue: phoneE164,
        displayName,
      });
      smsDelivery = smsResult.ok
        ? { sent: true }
        : { sent: false, code: smsResult.code, message: smsResult.message };
    }

    const account = (await this.getAccountDetails(playerId))!;
    return {
      ok: true,
      account,
      sessionToken,
      emailDelivery: emailResult.ok
        ? { sent: true }
        : { sent: false, code: emailResult.code, message: emailResult.message },
      ...(smsDelivery ? { smsDelivery } : {}),
    };
  }

  /**
   * Completes verified Google Sign-In (OpenID Connect) without duplicate accounts:
   * 1. Matches existing active player by `(auth_provider='google', auth_subject)` OR verified email.
   * 2. Otherwise upgrades `existingGuestPlayerId` in-place (preserving stats & match history).
   * 3. Otherwise creates a fresh verified registered player profile.
   */
  async completeGoogleSignIn(
    input: GoogleSignInInput
  ): Promise<AuthSuccessWithSession | AuthServiceError> {
    const subject = String(input.googleSubject ?? '').trim();
    const emailNormalized = normalizeEmail(input.email);
    if (!subject || !emailNormalized) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_GOOGLE_PROFILE',
        message: 'Google sign-in did not return a valid verified email address.',
      };
    }

    const displayName = sanitizeNickname(input.displayName, emailNormalized.split('@')[0] || 'Player');
    const emailMasked = maskEmail(emailNormalized);
    const now = Date.now();

    // 1. Existing Google-linked account
    let existingPlayerId: string | null = null;
    const bySub = await this.db.execute(
      `SELECT id FROM players
       WHERE auth_provider = 'google' AND auth_subject = ? AND deleted_at IS NULL
       LIMIT 1`,
      [subject]
    );
    if (bySub.rows.length > 0) {
      existingPlayerId = String((bySub.rows[0] as Record<string, unknown>).id);
    }

    // 2. Existing active account with matching email:
    //    - Reuse only if it is already the same Google-authenticated account.
    //    - Never auto-merge/overwrite an existing email-only, email_phone, pending email, or reviewer account,
    //      and never create a duplicate profile.
    if (!existingPlayerId) {
      const byEmail = await this.db.execute(
        `SELECT id, auth_provider, auth_subject FROM players
         WHERE email_normalized = ? AND deleted_at IS NULL
         ORDER BY email_verified_at DESC, updated_at DESC
         LIMIT 1`,
        [emailNormalized]
      );
      if (byEmail.rows.length > 0) {
        const emailRow = byEmail.rows[0] as Record<string, unknown>;
        const existingProvider = emailRow.auth_provider ? String(emailRow.auth_provider) : null;
        const existingSubject = emailRow.auth_subject ? String(emailRow.auth_subject) : null;
        if (existingProvider === 'google' && (!existingSubject || existingSubject === subject)) {
          existingPlayerId = String(emailRow.id);
        } else {
          return {
            ok: false,
            status: 409,
            code: 'EMAIL_ACCOUNT_EXISTS',
            message:
              'An existing email-based account already uses this email address. Your account, profile ID, match history, and rankings are preserved safely. Please sign in with a different Google account, play as a Guest, or contact lastdonkeygame@gmail.com for assistance.',
          };
        }
      }
    }

    let playerId: string;
    if (existingPlayerId) {
      playerId = existingPlayerId;
      await this.db.execute(
        `UPDATE players
         SET is_guest = 0,
             account_status = 'verified',
             auth_provider = 'google',
             auth_subject = ?,
             email_normalized = ?,
             email_masked = ?,
             email_verified_at = COALESCE(email_verified_at, ?),
             linked_at = COALESCE(linked_at, ?),
             age_confirmed_18_at = COALESCE(age_confirmed_18_at, ?),
             terms_accepted_at = COALESCE(terms_accepted_at, ?),
             privacy_accepted_at = COALESCE(privacy_accepted_at, ?),
             updated_at = ?
         WHERE id = ?`,
        [subject, emailNormalized, emailMasked, now, now, now, now, now, now, playerId]
      );
    } else {
      let canUpgradeGuest = false;
      if (input.existingGuestPlayerId) {
        const guestRow = await this.db.execute(
          `SELECT id, account_status FROM players WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
          [input.existingGuestPlayerId]
        );
        if (guestRow.rows.length > 0) {
          const status = String((guestRow.rows[0] as Record<string, unknown>).account_status ?? 'guest');
          if (status !== 'verified') {
            canUpgradeGuest = true;
          }
        }
      }

      if (canUpgradeGuest && input.existingGuestPlayerId) {
        playerId = input.existingGuestPlayerId;
        await this.db.execute(
          `UPDATE players
           SET nickname = CASE WHEN nickname LIKE 'Guest%' OR nickname = '' THEN ? ELSE nickname END,
               avatar_id = COALESCE(NULLIF(?, ''), avatar_id),
               is_guest = 0,
               account_status = 'verified',
               auth_provider = 'google',
               auth_subject = ?,
               email_normalized = ?,
               email_masked = ?,
               email_verified_at = ?,
               linked_at = COALESCE(linked_at, ?),
               age_confirmed_18_at = COALESCE(age_confirmed_18_at, ?),
               terms_accepted_at = COALESCE(terms_accepted_at, ?),
               privacy_accepted_at = COALESCE(privacy_accepted_at, ?),
               updated_at = ?
           WHERE id = ?`,
          [
            displayName,
            input.avatarId ?? '',
            subject,
            emailNormalized,
            emailMasked,
            now,
            now,
            now,
            now,
            now,
            now,
            playerId,
          ]
        );
      } else {
        const created = await this.profileStore.createGuestProfile({
          nickname: displayName,
          avatarId: input.avatarId,
        });
        playerId = created.profile.playerId;
        await this.db.execute(
          `UPDATE players
           SET is_guest = 0,
               account_status = 'verified',
               auth_provider = 'google',
               auth_subject = ?,
               email_normalized = ?,
               email_masked = ?,
               email_verified_at = ?,
               linked_at = ?,
               age_confirmed_18_at = ?,
               terms_accepted_at = ?,
               privacy_accepted_at = ?,
               updated_at = ?
           WHERE id = ?`,
          [subject, emailNormalized, emailMasked, now, now, now, now, now, now, playerId]
        );
      }
    }

    const sessionToken = await this.createSession(playerId, input.userAgent);
    const account = (await this.getAccountDetails(playerId))!;
    return { ok: true, account, sessionToken };
  }

  private async sendVerificationCodeInternal(params: {
    playerId: string | null;
    purpose: 'email_verification' | 'phone_verification' | 'account_recovery';
    channel: 'email' | 'sms';
    targetValue: string;
    displayName: string;
  }): Promise<{ ok: true } | AuthServiceError> {
    const now = Date.now();
    // Respect resend cooldown for the same target/purpose
    const recentRes = await this.db.execute(
      `SELECT created_at FROM verification_challenges
       WHERE target_value = ? AND purpose = ? AND channel = ?
       ORDER BY created_at DESC LIMIT 1`,
      [params.targetValue, params.purpose, params.channel]
    );
    if (recentRes.rows.length > 0) {
      const lastSent = Number((recentRes.rows[0] as Record<string, unknown>).created_at ?? 0);
      if (now - lastSent < CHALLENGE_COOLDOWN_MS) {
        return {
          ok: false,
          status: 429,
          code: 'VERIFICATION_COOLDOWN',
          message: 'Please wait a moment before requesting another verification code.',
        };
      }
    }

    const code = generateSixDigitCode();
    const delivery =
      params.channel === 'email'
        ? await this.transport.sendEmailCode({
            toEmail: params.targetValue,
            code,
            purpose: params.purpose === 'account_recovery' ? 'account_recovery' : 'email_verification',
            displayName: params.displayName,
          })
        : await this.transport.sendSmsCode({
            toPhoneE164: params.targetValue,
            code,
            purpose: params.purpose === 'account_recovery' ? 'account_recovery' : 'phone_verification',
          });

    if (!delivery.ok) {
      const isAccountRecoveryEmail =
        params.channel === 'email' && params.purpose === 'account_recovery';
      const isRateLimited = delivery.reason === 'rate_limited';
      return {
        ok: false,
        status: isRateLimited
          ? 429
          : delivery.code === 'EMAIL_PROVIDER_NOT_CONFIGURED' ||
              delivery.code === 'SMS_PROVIDER_NOT_CONFIGURED'
            ? 503
            : 502,
        code: delivery.code,
        message: isAccountRecoveryEmail
          ? getPlayerFriendlyEmailFailureMessage(delivery.reason)
          : delivery.message,
      };
    }

    const challengeId = `vch_${crypto.randomBytes(12).toString('hex')}`;
    const salt = crypto.randomBytes(12).toString('hex');
    const codeHash = delivery.externalManagedCheck
      ? 'external:twilio_verify'
      : hashVerificationCode(code, salt);

    // Invalidate prior unconsumed challenges for same player/channel/purpose
    await this.db.batchWrite([
      {
        sql: `UPDATE verification_challenges
              SET consumed_at = ?
              WHERE target_value = ? AND purpose = ? AND channel = ? AND consumed_at IS NULL`,
        args: [now, params.targetValue, params.purpose, params.channel],
      },
      {
        sql: `INSERT INTO verification_challenges (
                id, player_id, purpose, channel, target_value, code_hash, expires_at, attempts, max_attempts, consumed_at, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, NULL, ?)`,
        args: [
          challengeId,
          params.playerId,
          params.purpose,
          params.channel,
          params.targetValue,
          codeHash,
          now + CHALLENGE_TTL_MS,
          MAX_CHALLENGE_ATTEMPTS,
          now,
        ],
      },
    ]);

    return { ok: true };
  }

  async sendEmailVerification(playerId: string): Promise<SimpleAuthSuccess | AuthServiceError> {
    if (!this.isEmailAuthEnabled()) {
      return this.emailAuthDisabledError();
    }

    const res = await this.db.execute(
      `SELECT nickname, email_normalized, email_verified_at FROM players WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      [playerId]
    );
    if (res.rows.length === 0) {
      return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' };
    }
    const row = res.rows[0] as Record<string, unknown>;
    const email = row.email_normalized ? String(row.email_normalized) : null;
    if (!email) {
      return { ok: false, status: 400, code: 'NO_EMAIL_ON_ACCOUNT', message: 'No email address is registered on this account.' };
    }
    if (row.email_verified_at) {
      return { ok: true, message: 'Email is already verified.' };
    }

    const sendRes = await this.sendVerificationCodeInternal({
      playerId,
      purpose: 'email_verification',
      channel: 'email',
      targetValue: email,
      displayName: String(row.nickname ?? 'Player'),
    });
    if (!sendRes.ok) return sendRes;
    return { ok: true, message: 'Verification code sent to your email address.' };
  }

  async sendMobileOtp(playerId: string): Promise<SimpleAuthSuccess | AuthServiceError> {
    if (!this.isMobileOtpEnabled()) {
      return {
        ok: false,
        status: 403,
        code: 'MOBILE_OTP_DISABLED',
        message: 'Mobile OTP verification is currently disabled.',
      };
    }

    const res = await this.db.execute(
      `SELECT nickname, phone_e164, phone_verified_at FROM players WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      [playerId]
    );
    if (res.rows.length === 0) {
      return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' };
    }
    const row = res.rows[0] as Record<string, unknown>;
    const phone = row.phone_e164 ? String(row.phone_e164) : null;
    if (!phone) {
      return { ok: false, status: 400, code: 'NO_PHONE_ON_ACCOUNT', message: 'No mobile number is registered on this account.' };
    }
    if (row.phone_verified_at) {
      return { ok: true, message: 'Mobile number is already verified.' };
    }

    const sendRes = await this.sendVerificationCodeInternal({
      playerId,
      purpose: 'phone_verification',
      channel: 'sms',
      targetValue: phone,
      displayName: String(row.nickname ?? 'Player'),
    });
    if (!sendRes.ok) return sendRes;
    return { ok: true, message: 'OTP code sent to your mobile number.' };
  }

  private async consumeVerificationChallenge(params: {
    playerId?: string | null;
    targetValue: string;
    purpose: 'email_verification' | 'phone_verification' | 'account_recovery';
    channel: 'email' | 'sms';
    code: string;
  }): Promise<{ ok: true; playerId: string | null } | AuthServiceError> {
    const cleanCode = String(params.code ?? '').trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_VERIFICATION_CODE',
        message: 'Verification code must be a 6-digit number.',
      };
    }

    const res = await this.db.execute(
      `SELECT * FROM verification_challenges
       WHERE target_value = ? AND purpose = ? AND channel = ? AND consumed_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
      [params.targetValue, params.purpose, params.channel]
    );
    if (res.rows.length === 0) {
      return {
        ok: false,
        status: 400,
        code: 'CHALLENGE_NOT_FOUND',
        message: 'No active verification code found. Please request a new code.',
      };
    }

    const challenge = res.rows[0] as Record<string, unknown>;
    const now = Date.now();
    if (now > Number(challenge.expires_at)) {
      return {
        ok: false,
        status: 400,
        code: 'CHALLENGE_EXPIRED',
        message: 'This verification code has expired. Please request a new code.',
      };
    }

    const attempts = Number(challenge.attempts ?? 0);
    const maxAttempts = Number(challenge.max_attempts ?? MAX_CHALLENGE_ATTEMPTS);
    if (attempts >= maxAttempts) {
      return {
        ok: false,
        status: 429,
        code: 'TOO_MANY_ATTEMPTS',
        message: 'Too many invalid attempts. Please request a fresh verification code.',
      };
    }

    const storedHash = String(challenge.code_hash);
    const matched =
      storedHash === 'external:twilio_verify'
        ? Boolean(await this.transport.verifyExternalSmsCode?.(params.targetValue, cleanCode))
        : verifyHashedCode(cleanCode, storedHash);

    if (!matched) {
      await this.db.execute(
        `UPDATE verification_challenges SET attempts = attempts + 1 WHERE id = ?`,
        [String(challenge.id)]
      );
      return {
        ok: false,
        status: 400,
        code: 'INCORRECT_CODE',
        message: 'Incorrect verification code. Please check the code and try again.',
      };
    }

    await this.db.execute(
      `UPDATE verification_challenges SET consumed_at = ? WHERE id = ?`,
      [now, String(challenge.id)]
    );

    return {
      ok: true,
      playerId: challenge.player_id ? String(challenge.player_id) : params.playerId ?? null,
    };
  }

  async confirmEmailVerification(
    playerId: string,
    code: string
  ): Promise<SimpleAuthSuccess | AuthServiceError> {
    if (!this.isEmailAuthEnabled()) {
      return this.emailAuthDisabledError();
    }

    const res = await this.db.execute(
      `SELECT email_normalized, phone_e164, phone_verified_at FROM players WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      [playerId]
    );
    if (res.rows.length === 0) {
      return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' };
    }
    const row = res.rows[0] as Record<string, unknown>;
    const email = row.email_normalized ? String(row.email_normalized) : null;
    if (!email) {
      return { ok: false, status: 400, code: 'NO_EMAIL_ON_ACCOUNT', message: 'No email registered.' };
    }

    const check = await this.consumeVerificationChallenge({
      playerId,
      targetValue: email,
      purpose: 'email_verification',
      channel: 'email',
      code,
    });
    if (!check.ok) return check;

    const now = Date.now();
    const phoneVerified = row.phone_verified_at !== null && row.phone_verified_at !== undefined;
    const mobileOtpRequired = this.isMobileOtpEnabled() && Boolean(row.phone_e164);
    const fullyVerified = !mobileOtpRequired || phoneVerified;
    const providerLabel = phoneVerified ? 'email_phone' : 'email';

    try {
      await this.db.execute(
        `UPDATE players
         SET email_verified_at = ?,
             is_guest = ?,
             account_status = ?,
             auth_provider = CASE WHEN ? = 1 THEN ? ELSE auth_provider END,
             linked_at = CASE WHEN ? = 1 THEN COALESCE(linked_at, ?) ELSE linked_at END,
             updated_at = ?
         WHERE id = ?`,
        [
          now,
          fullyVerified ? 0 : 1,
          fullyVerified ? 'verified' : 'pending_verification',
          fullyVerified ? 1 : 0,
          providerLabel,
          fullyVerified ? 1 : 0,
          now,
          now,
          playerId,
        ]
      );
    } catch {
      return {
        ok: false,
        status: 409,
        code: 'DUPLICATE_EMAIL',
        message: 'This email address is already verified on another account.',
      };
    }

    const account = (await this.getAccountDetails(playerId))!;
    return {
      ok: true,
      account,
      message: fullyVerified
        ? 'Email verified! Your profile is now verified for ranked games and leaderboards.'
        : 'Email verified! Complete mobile OTP verification to finish.',
    };
  }

  async confirmMobileOtp(
    playerId: string,
    code: string
  ): Promise<SimpleAuthSuccess | AuthServiceError> {
    if (!this.isMobileOtpEnabled()) {
      return {
        ok: false,
        status: 403,
        code: 'MOBILE_OTP_DISABLED',
        message: 'Mobile OTP verification is currently disabled.',
      };
    }

    const res = await this.db.execute(
      `SELECT phone_e164, email_verified_at FROM players WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      [playerId]
    );
    if (res.rows.length === 0) {
      return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' };
    }
    const row = res.rows[0] as Record<string, unknown>;
    const phone = row.phone_e164 ? String(row.phone_e164) : null;
    if (!phone) {
      return { ok: false, status: 400, code: 'NO_PHONE_ON_ACCOUNT', message: 'No mobile number registered.' };
    }

    const check = await this.consumeVerificationChallenge({
      playerId,
      targetValue: phone,
      purpose: 'phone_verification',
      channel: 'sms',
      code,
    });
    if (!check.ok) return check;

    const now = Date.now();
    const bothVerified = row.email_verified_at !== null && row.email_verified_at !== undefined;
    try {
      await this.db.execute(
        `UPDATE players
         SET phone_verified_at = ?,
             is_guest = ?,
             account_status = ?,
             auth_provider = CASE WHEN ? = 1 THEN 'email_phone' ELSE auth_provider END,
             linked_at = CASE WHEN ? = 1 THEN COALESCE(linked_at, ?) ELSE linked_at END,
             updated_at = ?
         WHERE id = ?`,
        [
          now,
          bothVerified ? 0 : 1,
          bothVerified ? 'verified' : 'pending_verification',
          bothVerified ? 1 : 0,
          bothVerified ? 1 : 0,
          now,
          now,
          playerId,
        ]
      );
    } catch {
      return {
        ok: false,
        status: 409,
        code: 'DUPLICATE_PHONE',
        message: 'This mobile number is already verified on another account.',
      };
    }

    const account = (await this.getAccountDetails(playerId))!;
    return {
      ok: true,
      account,
      message: bothVerified
        ? 'Mobile number verified! Your profile is now fully verified for ranked play.'
        : 'Mobile number verified! Complete email verification to unlock ranked leaderboards.',
    };
  }

  async signIn(params: {
    identifier: string;
    password: string;
    userAgent?: string | null;
  }): Promise<AuthSuccessWithSession | AuthServiceError> {
    if (!this.isEmailAuthEnabled()) {
      return this.emailAuthDisabledError();
    }

    const rawIdentifier = String(params.identifier ?? '').trim();
    const password = String(params.password ?? '');
    if (!rawIdentifier || !password) {
      return {
        ok: false,
        status: 400,
        code: 'MISSING_CREDENTIALS',
        message: 'Enter your email address (or mobile number with country code) and password.',
      };
    }

    const emailNorm = normalizeEmail(rawIdentifier);
    const phoneNorm = parseFullPhoneE164(rawIdentifier);
    if (!emailNorm && !phoneNorm) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_IDENTIFIER',
        message: 'Enter a valid email address or mobile number including country code (e.g. +919876543210).',
      };
    }

    const res = emailNorm
      ? await this.db.execute(
          `SELECT * FROM players
           WHERE email_normalized = ? AND password_hash IS NOT NULL AND deleted_at IS NULL
           ORDER BY email_verified_at DESC, updated_at DESC LIMIT 1`,
          [emailNorm]
        )
      : await this.db.execute(
          `SELECT * FROM players
           WHERE phone_e164 = ? AND password_hash IS NOT NULL AND deleted_at IS NULL
           ORDER BY phone_verified_at DESC, updated_at DESC LIMIT 1`,
          [phoneNorm!]
        );

    if (res.rows.length === 0) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email/mobile number or password.',
      };
    }

    const row = res.rows[0] as Record<string, unknown>;
    if (!verifyPassword(password, row.password_hash ? String(row.password_hash) : null)) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email/mobile number or password.',
      };
    }

    const playerId = String(row.id);
    const sessionToken = await this.createSession(playerId, params.userAgent);
    const account = rowToAccountDetails(row);
    return { ok: true, account, sessionToken };
  }

  async signOut(authorizationHeader: string | undefined): Promise<{ ok: true }> {
    if (authorizationHeader?.startsWith('Bearer lds_')) {
      const tokenHash = sha256Hex(authorizationHeader.slice('Bearer '.length).trim());
      await this.db.execute(
        `UPDATE auth_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL`,
        [Date.now(), tokenHash]
      );
    }
    return { ok: true };
  }

  async requestAccountRecovery(identifier: string): Promise<SimpleAuthSuccess | AuthServiceError> {
    if (!this.isEmailAuthEnabled()) {
      return this.emailAuthDisabledError();
    }

    const emailNorm = normalizeEmail(identifier);
    const phoneNorm = parseFullPhoneE164(identifier);
    if (!emailNorm && !phoneNorm) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_IDENTIFIER',
        message: 'Enter your registered email address.',
      };
    }

    if (phoneNorm && !this.isMobileOtpEnabled()) {
      return {
        ok: false,
        status: 400,
        code: 'MOBILE_OTP_DISABLED',
        message: 'Mobile SMS recovery is currently disabled. Please recover your account using your verified email address.',
      };
    }

    const res = emailNorm
      ? await this.db.execute(
          `SELECT id, nickname, email_normalized FROM players
           WHERE email_normalized = ? AND email_verified_at IS NOT NULL AND deleted_at IS NULL LIMIT 1`,
          [emailNorm]
        )
      : await this.db.execute(
          `SELECT id, nickname, phone_e164 FROM players
           WHERE phone_e164 = ? AND phone_verified_at IS NOT NULL AND deleted_at IS NULL LIMIT 1`,
          [phoneNorm!]
        );

    if (res.rows.length === 0) {
      // Check if provider is configured so unconfigured servers still report honestly
      const status = this.getProviderStatus();
      if (emailNorm && !status.emailConfigured) {
        return {
          ok: false,
          status: 503,
          code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
          message: 'Email recovery provider is not configured on this server.',
        };
      }
      if (phoneNorm && !status.smsConfigured) {
        return {
          ok: false,
          status: 503,
          code: 'SMS_PROVIDER_NOT_CONFIGURED',
          message: 'Mobile OTP recovery provider is not configured on this server.',
        };
      }
      // Avoid account enumeration when provider is configured
      return {
        ok: true,
        message: 'If a verified account matches that contact, a recovery code has been sent.',
      };
    }

    const row = res.rows[0] as Record<string, unknown>;
    const sendRes = await this.sendVerificationCodeInternal({
      playerId: String(row.id),
      purpose: 'account_recovery',
      channel: emailNorm ? 'email' : 'sms',
      targetValue: emailNorm ?? phoneNorm!,
      displayName: String(row.nickname ?? 'Player'),
    });
    if (!sendRes.ok) return sendRes;

    return {
      ok: true,
      message: 'If a verified account matches that contact, a recovery code has been sent.',
    };
  }

  async completeAccountRecovery(params: {
    identifier: string;
    code: string;
    newPassword: string;
    userAgent?: string | null;
  }): Promise<AuthSuccessWithSession | AuthServiceError> {
    if (!this.isEmailAuthEnabled()) {
      return this.emailAuthDisabledError();
    }

    const emailNorm = normalizeEmail(params.identifier);
    const phoneNorm = parseFullPhoneE164(params.identifier);
    if (!emailNorm && !phoneNorm) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_IDENTIFIER',
        message: 'Enter your registered email address or mobile number with country code.',
      };
    }

    const newPassword = String(params.newPassword ?? '');
    if (newPassword.length < 8 || newPassword.length > 128) {
      return {
        ok: false,
        status: 400,
        code: 'WEAK_PASSWORD',
        message: 'New password must be at least 8 characters long.',
      };
    }

    const check = await this.consumeVerificationChallenge({
      targetValue: emailNorm ?? phoneNorm!,
      purpose: 'account_recovery',
      channel: emailNorm ? 'email' : 'sms',
      code: params.code,
    });
    if (!check.ok) return check;
    if (!check.playerId) {
      return {
        ok: false,
        status: 404,
        code: 'ACCOUNT_NOT_FOUND',
        message: 'Verified account not found.',
      };
    }

    const now = Date.now();
    const newHash = hashPassword(newPassword);
    await this.db.batchWrite([
      {
        sql: `UPDATE players SET password_hash = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
        args: [newHash, now, check.playerId],
      },
      {
        sql: `UPDATE auth_sessions SET revoked_at = ? WHERE player_id = ? AND revoked_at IS NULL`,
        args: [now, check.playerId],
      },
    ]);

    const account = await this.getAccountDetails(check.playerId);
    if (!account) {
      return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' };
    }
    const sessionToken = await this.createSession(account.playerId, params.userAgent);
    return { ok: true, account, sessionToken };
  }

  async deleteAccount(params: {
    playerId: string;
    password?: string;
  }): Promise<AccountDeletionResult> {
    const res = await this.db.execute(
      `SELECT id, password_hash, account_status FROM players WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      [params.playerId]
    );
    if (res.rows.length === 0) {
      return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' };
    }
    const row = res.rows[0] as Record<string, unknown>;
    const storedHash = row.password_hash ? String(row.password_hash) : null;
    if (storedHash) {
      if (!verifyPassword(String(params.password ?? ''), storedHash)) {
        return {
          ok: false,
          status: 401,
          code: 'INVALID_PASSWORD',
          message: 'Please enter your current password to permanently delete your account.',
        };
      }
    }

    const now = Date.now();
    const deadSecretHash = sha256Hex(crypto.randomBytes(32).toString('hex'));
    const deadRecoveryHash = sha256Hex(crypto.randomBytes(32).toString('hex'));

    // Find historical matches where this player participated so we can scrub their
    // display name and avatar from shared match snapshots while preserving opponents' records.
    const participatedRes = await this.db.execute(
      `SELECT mp.match_id, mp.seat_player_id, m.donkey_seat_player_id, m.donkey_name, m.standings_json
       FROM match_participants mp
       INNER JOIN matches m ON m.id = mp.match_id
       WHERE mp.profile_player_id = ?`,
      [params.playerId]
    );

    const matchSeatMap = new Map<
      string,
      {
        seatIds: Set<string>;
        donkeySeatPlayerId: string | null;
        donkeyName: string | null;
        standingsJson: string | null;
      }
    >();

    for (const rawMatchRow of participatedRes.rows) {
      const mRow = rawMatchRow as Record<string, unknown>;
      const matchId = String(mRow.match_id ?? '');
      const seatPlayerId = String(mRow.seat_player_id ?? '');
      if (!matchId || !seatPlayerId) continue;
      let entry = matchSeatMap.get(matchId);
      if (!entry) {
        entry = {
          seatIds: new Set<string>(),
          donkeySeatPlayerId: mRow.donkey_seat_player_id ? String(mRow.donkey_seat_player_id) : null,
          donkeyName: mRow.donkey_name ? String(mRow.donkey_name) : null,
          standingsJson: typeof mRow.standings_json === 'string' ? mRow.standings_json : null,
        };
        matchSeatMap.set(matchId, entry);
      }
      entry.seatIds.add(seatPlayerId);
    }

    const statements: InStatement[] = [
      {
        sql: `UPDATE players
              SET nickname = 'Deleted Player',
                  avatar_id = 'foxy',
                  secret_hash = ?,
                  recovery_code_hash = ?,
                  is_guest = 1,
                  auth_provider = NULL,
                  auth_subject = NULL,
                  linked_at = NULL,
                  account_status = 'deleted',
                  email_normalized = NULL,
                  email_masked = NULL,
                  email_verified_at = NULL,
                  phone_e164 = NULL,
                  phone_masked = NULL,
                  phone_verified_at = NULL,
                  password_hash = NULL,
                  age_confirmed_18_at = NULL,
                  terms_accepted_at = NULL,
                  privacy_accepted_at = NULL,
                  deleted_at = ?,
                  updated_at = ?
              WHERE id = ?`,
        args: [deadSecretHash, deadRecoveryHash, now, now, params.playerId],
      },
      {
        sql: `UPDATE auth_sessions
              SET revoked_at = COALESCE(revoked_at, ?),
                  user_agent = NULL
              WHERE player_id = ?`,
        args: [now, params.playerId],
      },
      {
        sql: `DELETE FROM verification_challenges WHERE player_id = ?`,
        args: [params.playerId],
      },
      {
        sql: `DELETE FROM leaderboard_stats WHERE player_id = ?`,
        args: [params.playerId],
      },
      {
        sql: `DELETE FROM ranking_point_transactions WHERE player_id = ?`,
        args: [params.playerId],
      },
      {
        sql: `UPDATE match_participants
              SET profile_player_id = NULL,
                  display_name = 'Deleted Player',
                  avatar_id = NULL
              WHERE profile_player_id = ?`,
        args: [params.playerId],
      },
    ];

    for (const [matchId, matchInfo] of matchSeatMap.entries()) {
      let updatedDonkeyName = matchInfo.donkeyName;
      let changed = false;

      if (matchInfo.donkeySeatPlayerId && matchInfo.seatIds.has(matchInfo.donkeySeatPlayerId)) {
        updatedDonkeyName = 'Deleted Player';
        changed = true;
      }

      let updatedStandingsJson = matchInfo.standingsJson;
      if (matchInfo.standingsJson) {
        try {
          const parsed = JSON.parse(matchInfo.standingsJson);
          if (Array.isArray(parsed)) {
            let standingsChanged = false;
            const scrubbed = parsed.map((item) => {
              if (
                item &&
                typeof item === 'object' &&
                typeof (item as Record<string, unknown>).seatPlayerId === 'string' &&
                matchInfo.seatIds.has(String((item as Record<string, unknown>).seatPlayerId))
              ) {
                standingsChanged = true;
                const copy: Record<string, unknown> = { ...(item as Record<string, unknown>) };
                copy.name = 'Deleted Player';
                delete copy.avatarId;
                return copy;
              }
              return item;
            });
            if (standingsChanged) {
              updatedStandingsJson = JSON.stringify(scrubbed);
              changed = true;
            }
          }
        } catch {
          // Ignore malformed legacy JSON snapshots so deletion never fails
        }
      }

      if (changed) {
        statements.push({
          sql: `UPDATE matches
                SET donkey_name = ?,
                    standings_json = ?,
                    updated_at = ?
                WHERE id = ?`,
          args: [updatedDonkeyName, updatedStandingsJson, now, matchId],
        });
      }
    }

    await this.db.batchWrite(statements);

    return { ok: true, deletedAt: now };
  }

  /**
   * Public external account deletion for users who have uninstalled the app.
   * Verifies account ownership cryptographically without relying on email delivery
   * (Resend) and avoids account enumeration via uniform 401 errors.
   */
  async deleteAccountWithCredentials(
    input: PublicAccountDeletionInput
  ): Promise<AccountDeletionResult> {
    if (String(input.confirmText ?? '').trim().toUpperCase() !== 'DELETE') {
      return {
        ok: false,
        status: 400,
        code: 'CONFIRMATION_REQUIRED',
        message: 'Please type DELETE to confirm permanent account deletion.',
      };
    }

    if (input.method === 'password') {
      const rawIdentifier = String(input.identifier ?? '').trim();
      const rawPassword = String(input.password ?? '');
      const email = normalizeEmail(rawIdentifier);
      const phone = email ? null : parseFullPhoneE164(rawIdentifier);

      if ((!email && !phone) || rawPassword.length < 1 || rawPassword.length > 128) {
        return {
          ok: false,
          status: 401,
          code: 'INVALID_CREDENTIALS',
          message:
            'We could not verify those credentials. If you signed in with Google, use the Verify with Google option instead.',
        };
      }

      const res = email
        ? await this.db.execute(
            `SELECT id, password_hash FROM players WHERE email_normalized = ? AND deleted_at IS NULL LIMIT 1`,
            [email]
          )
        : await this.db.execute(
            `SELECT id, password_hash FROM players WHERE phone_e164 = ? AND deleted_at IS NULL LIMIT 1`,
            [phone!]
          );

      const row = res.rows[0] as Record<string, unknown> | undefined;
      const storedHash = row?.password_hash ? String(row.password_hash) : null;

      if (!row || !storedHash) {
        // Perform a dummy scrypt comparison to reduce timing differences on missing/Google-only accounts
        verifyPassword(
          rawPassword,
          'scrypt:00000000000000000000000000000000:00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000'
        );
        return {
          ok: false,
          status: 401,
          code: 'INVALID_CREDENTIALS',
          message:
            'We could not verify those credentials. If you signed in with Google, use the Verify with Google option instead.',
        };
      }

      if (!verifyPassword(rawPassword, storedHash)) {
        return {
          ok: false,
          status: 401,
          code: 'INVALID_CREDENTIALS',
          message:
            'We could not verify those credentials. If you signed in with Google, use the Verify with Google option instead.',
        };
      }

      return this.deleteAccount({
        playerId: String(row.id),
        password: rawPassword,
      });
    }

    // Guest-only deletion verified via saved Profile Recovery Code (never bypasses password or Google auth)
    const normalizedCode = normalizeRecoveryCode(input.recoveryCode);
    if (!normalizedCode.startsWith('LD-') || normalizedCode.length !== 17) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message:
          'We could not verify that guest recovery code. Registered accounts must use Email & Password or Verify with Google.',
      };
    }

    const codeHash = sha256Hex(normalizedCode);
    const res = await this.db.execute(
      `SELECT id, is_guest, account_status, password_hash, auth_provider
       FROM players
       WHERE recovery_code_hash = ? AND deleted_at IS NULL
       LIMIT 1`,
      [codeHash]
    );
    const row = res.rows[0] as Record<string, unknown> | undefined;
    const isGuestOnly =
      Boolean(row) &&
      Number(row?.is_guest ?? 0) === 1 &&
      String(row?.account_status ?? '') === 'guest' &&
      !row?.password_hash &&
      !row?.auth_provider;

    if (!row || !isGuestOnly) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message:
          'We could not verify that guest recovery code. Registered accounts must use Email & Password or Verify with Google.',
      };
    }

    return this.deleteAccount({ playerId: String(row.id) });
  }

  /**
   * Provisions or idempotently synchronizes a dedicated, pre-verified Google Play
   * reviewer account using standard scrypt password hashing and existing verified
   * player semantics.
   *
   * Security invariants:
   * - Never hardcodes credentials or bypasses `signIn()` password verification.
   * - Never overwrites or modifies an existing non-reviewer player account.
   * - Revokes active reviewer sessions automatically when the configured password rotates.
   */
  async ensurePlayReviewerAccount(
    input: PlayReviewerProvisionInput
  ): Promise<PlayReviewerProvisionResult> {
    const emailNormalized = normalizeEmail(input.email);
    if (!emailNormalized) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_REVIEWER_EMAIL',
        message: 'PLAY_REVIEWER_EMAIL must be a valid email address.',
      };
    }

    const rawHash = typeof input.passwordHash === 'string' ? input.passwordHash.trim() : '';
    const rawPassword = typeof input.password === 'string' ? input.password : '';

    let validatedHash: string | null = null;
    if (rawHash.length > 0) {
      if (!isValidScryptPasswordHash(rawHash)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_REVIEWER_PASSWORD_HASH',
          message:
            'PLAY_REVIEWER_PASSWORD_HASH must be a valid scrypt hash generated by the reviewer provisioning tool.',
        };
      }
      validatedHash = rawHash;
    } else if (rawPassword.length > 0) {
      if (rawPassword.length < MIN_REVIEWER_PASSWORD_LENGTH || rawPassword.length > 128) {
        return {
          ok: false,
          status: 400,
          code: 'WEAK_REVIEWER_PASSWORD',
          message: `PLAY_REVIEWER_PASSWORD must be between ${MIN_REVIEWER_PASSWORD_LENGTH} and 128 characters long.`,
        };
      }
    } else {
      return {
        ok: false,
        status: 400,
        code: 'MISSING_REVIEWER_CREDENTIALS',
        message: 'Configure PLAY_REVIEWER_PASSWORD_HASH or PLAY_REVIEWER_PASSWORD.',
      };
    }

    const displayName = sanitizeNickname(input.displayName || 'Play Reviewer') || 'Play Reviewer';
    const emailMasked = maskEmail(emailNormalized);
    const now = Date.now();

    const existingRes = await this.db.execute(
      `SELECT * FROM players WHERE email_normalized = ? AND deleted_at IS NULL LIMIT 1`,
      [emailNormalized]
    );

    if (existingRes.rows.length > 0) {
      const row = existingRes.rows[0] as Record<string, unknown>;
      const existingProvider = row.auth_provider ? String(row.auth_provider) : null;
      if (existingProvider !== PLAY_REVIEWER_AUTH_PROVIDER) {
        return {
          ok: false,
          status: 409,
          code: 'EMAIL_BELONGS_TO_EXISTING_PLAYER',
          message:
            'Configured PLAY_REVIEWER_EMAIL already belongs to an existing player account and was not modified.',
        };
      }

      const playerId = String(row.id);
      const currentHash = row.password_hash ? String(row.password_hash) : null;
      const passwordChanged = validatedHash
        ? currentHash !== validatedHash
        : !verifyPassword(rawPassword, currentHash);

      const nextHash = passwordChanged
        ? (validatedHash ?? hashPassword(rawPassword))
        : currentHash!;

      const needsStatusSync =
        Number(row.is_guest ?? 1) !== 0 ||
        String(row.account_status ?? '') !== 'verified' ||
        row.email_verified_at == null ||
        row.age_confirmed_18_at == null ||
        row.terms_accepted_at == null ||
        row.privacy_accepted_at == null ||
        String(row.auth_subject ?? '') !== emailNormalized ||
        String(row.email_masked ?? '') !== emailMasked;

      const requestedDisplayName =
        typeof input.displayName === 'string' && input.displayName.trim().length > 0
          ? displayName
          : null;
      const needsNameSync = Boolean(requestedDisplayName && String(row.nickname ?? '') !== requestedDisplayName);

      if (!passwordChanged && !needsStatusSync && !needsNameSync) {
        return {
          ok: true,
          action: 'unchanged',
          passwordRotated: false,
          account: rowToAccountDetails(row),
        };
      }

      const statements = [
        {
          sql: `UPDATE players
                SET nickname = ?,
                    is_guest = 0,
                    auth_provider = ?,
                    auth_subject = ?,
                    linked_at = COALESCE(linked_at, ?),
                    account_status = 'verified',
                    email_masked = ?,
                    email_verified_at = COALESCE(email_verified_at, ?),
                    password_hash = ?,
                    age_confirmed_18_at = COALESCE(age_confirmed_18_at, ?),
                    terms_accepted_at = COALESCE(terms_accepted_at, ?),
                    privacy_accepted_at = COALESCE(privacy_accepted_at, ?),
                    updated_at = ?
                WHERE id = ? AND deleted_at IS NULL`,
          args: [
            requestedDisplayName ?? String(row.nickname ?? displayName),
            PLAY_REVIEWER_AUTH_PROVIDER,
            emailNormalized,
            now,
            emailMasked,
            now,
            nextHash,
            now,
            now,
            now,
            now,
            playerId,
          ],
        },
        ...(passwordChanged
          ? [
              {
                sql: `UPDATE auth_sessions SET revoked_at = ? WHERE player_id = ? AND revoked_at IS NULL`,
                args: [now, playerId],
              },
            ]
          : []),
      ];

      await this.db.batchWrite(statements);
      const updatedAccount = (await this.getAccountDetails(playerId))!;
      return {
        ok: true,
        action: 'updated',
        passwordRotated: passwordChanged,
        account: updatedAccount,
      };
    }

    // Create brand-new dedicated pre-verified reviewer player profile
    const created = await this.profileStore.createGuestProfile({
      nickname: displayName,
      avatarId: input.avatarId || 'solar-knight',
    });
    const playerId = created.profile.playerId;
    const passwordHash = validatedHash ?? hashPassword(rawPassword);

    await this.db.execute(
      `UPDATE players
       SET is_guest = 0,
           auth_provider = ?,
           auth_subject = ?,
           linked_at = ?,
           account_status = 'verified',
           email_normalized = ?,
           email_masked = ?,
           email_verified_at = ?,
           phone_e164 = NULL,
           phone_masked = NULL,
           phone_verified_at = NULL,
           password_hash = ?,
           age_confirmed_18_at = ?,
           terms_accepted_at = ?,
           privacy_accepted_at = ?,
           updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      [
        PLAY_REVIEWER_AUTH_PROVIDER,
        emailNormalized,
        now,
        emailNormalized,
        emailMasked,
        now,
        passwordHash,
        now,
        now,
        now,
        now,
        playerId,
      ]
    );

    const account = (await this.getAccountDetails(playerId))!;
    return {
      ok: true,
      action: 'created',
      passwordRotated: false,
      account,
    };
  }

  /**
   * Synchronizes the dedicated Google Play reviewer account from server-side
   * environment variables (`PLAY_REVIEWER_EMAIL` + `PLAY_REVIEWER_PASSWORD_HASH`
   * or `PLAY_REVIEWER_PASSWORD`). Does nothing when no reviewer env vars are set.
   */
  async syncPlayReviewerAccountFromEnv(
    env: NodeJS.ProcessEnv = process.env
  ): Promise<PlayReviewerEnvSyncResult> {
    const email = (env.PLAY_REVIEWER_EMAIL ?? '').trim();
    const passwordHash = (env.PLAY_REVIEWER_PASSWORD_HASH ?? '').trim();
    const password = env.PLAY_REVIEWER_PASSWORD ?? '';
    const displayName = (env.PLAY_REVIEWER_DISPLAY_NAME ?? '').trim();
    const avatarId = (env.PLAY_REVIEWER_AVATAR_ID ?? '').trim();

    if (!email && !passwordHash && !password) {
      return { status: 'disabled' };
    }

    const res = await this.ensurePlayReviewerAccount({
      email,
      ...(passwordHash ? { passwordHash } : { password }),
      ...(displayName ? { displayName } : {}),
      ...(avatarId ? { avatarId } : {}),
    });

    if (!res.ok) {
      return {
        status: 'error',
        code: res.code,
        message: res.message,
      };
    }

    return {
      status: res.action,
      passwordRotated: res.passwordRotated,
      account: res.account,
    };
  }

  // =========================================================================
  // ONE-TIME SECURE LEGACY EMAIL ACCOUNT → GOOGLE SIGN-IN MIGRATION
  // =========================================================================

  /**
   * Issues a short-lived (10m), single-use account linking challenge when a verified
   * Google identity matches an existing unlinked legacy email-based account.
   * Only eligible legacy accounts (email / email_phone / pending email) may be linked;
   * dedicated `play_reviewer` and already-linked Google accounts are never eligible.
   * Only the SHA-256 hash of the opaque challenge token is stored in the database.
   */
  async issueAccountLinkChallenge(input: {
    googleSubject: string;
    email: string;
    displayName?: string | null;
  }): Promise<IssuedAccountLinkChallenge | null> {
    const subject = String(input.googleSubject ?? '').trim();
    const emailNormalized = normalizeEmail(input.email);
    if (!subject || !emailNormalized) return null;

    const existingRes = await this.db.execute(
      `SELECT id, auth_provider, auth_subject, email_masked, password_hash
       FROM players
       WHERE email_normalized = ? AND deleted_at IS NULL
       ORDER BY email_verified_at DESC, updated_at DESC
       LIMIT 1`,
      [emailNormalized]
    );
    if (existingRes.rows.length === 0) return null;

    const row = existingRes.rows[0] as Record<string, unknown>;
    const provider = row.auth_provider ? String(row.auth_provider) : null;
    const existingSubject = row.auth_subject ? String(row.auth_subject) : null;
    if (!isEligibleLegacyProvider(provider) || existingSubject) {
      return null;
    }

    const subjectInUse = await this.db.execute(
      `SELECT id FROM players
       WHERE auth_provider = 'google' AND auth_subject = ? AND deleted_at IS NULL
       LIMIT 1`,
      [subject]
    );
    if (subjectInUse.rows.length > 0) {
      return null;
    }

    const now = Date.now();
    const expiresAt = now + LEGACY_LINK_CHALLENGE_TTL_MS;
    const linkToken = `alc_${crypto.randomBytes(32).toString('base64url')}`;
    const tokenHash = sha256Hex(linkToken);
    const emailMasked = row.email_masked ? String(row.email_masked) : maskEmail(emailNormalized);
    const displayName = sanitizeNickname(input.displayName ?? '', emailNormalized.split('@')[0] || 'Player');

    await this.db.execute(
      `INSERT INTO account_link_challenges (
         token_hash, target_player_id, google_subject, email_normalized,
         email_masked, display_name, expires_at, attempts, max_attempts,
         consumed_at, cancelled_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, NULL, NULL, ?)`,
      [
        tokenHash,
        String(row.id),
        subject,
        emailNormalized,
        emailMasked,
        displayName,
        expiresAt,
        MAX_LINK_CHALLENGE_ATTEMPTS,
        now,
      ]
    );

    return {
      linkToken,
      emailMasked,
      hasPassword: Boolean(row.password_hash),
      expiresAt,
      message: ACCOUNT_LINK_REQUIRED_MESSAGE,
    };
  }

  /**
   * Loads safe display metadata for an active link challenge without consuming it
   * or exposing any internal identifiers, raw email addresses, or tokens.
   */
  async getAccountLinkChallengePreview(
    rawLinkToken: unknown
  ): Promise<AccountLinkChallengePreview | null> {
    const token = typeof rawLinkToken === 'string' ? rawLinkToken.trim() : '';
    if (!token.startsWith('alc_') || token.length < 24 || token.length > 128) {
      return null;
    }
    const tokenHash = sha256Hex(token);
    const res = await this.db.execute(
      `SELECT c.email_masked, c.expires_at, c.attempts, c.max_attempts,
              c.consumed_at, c.cancelled_at, p.password_hash, p.auth_provider, p.auth_subject
       FROM account_link_challenges c
       JOIN players p ON p.id = c.target_player_id
       WHERE c.token_hash = ? AND p.deleted_at IS NULL
       LIMIT 1`,
      [tokenHash]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0] as Record<string, unknown>;
    const now = Date.now();
    const provider = row.auth_provider ? String(row.auth_provider) : null;
    if (
      row.consumed_at != null ||
      row.cancelled_at != null ||
      Number(row.expires_at) <= now ||
      Number(row.attempts ?? 0) >= Number(row.max_attempts ?? MAX_LINK_CHALLENGE_ATTEMPTS) ||
      !isEligibleLegacyProvider(provider) ||
      row.auth_subject != null
    ) {
      return null;
    }
    return {
      emailMasked: String(row.email_masked),
      hasPassword: Boolean(row.password_hash),
      expiresAt: Number(row.expires_at),
      message: ACCOUNT_LINK_REQUIRED_MESSAGE,
    };
  }

  private async loadActiveLinkChallenge(rawLinkToken: unknown): Promise<
    | {
        ok: true;
        tokenHash: string;
        targetPlayerId: string;
        googleSubject: string;
        emailNormalized: string;
        emailMasked: string;
        displayName: string;
        expiresAt: number;
        attempts: number;
        maxAttempts: number;
      }
    | AuthServiceError
  > {
    const token = typeof rawLinkToken === 'string' ? rawLinkToken.trim() : '';
    if (!token.startsWith('alc_') || token.length < 24 || token.length > 128) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_LINK_CHALLENGE',
        message: 'This account linking session is invalid. Please start Google Sign-In again.',
      };
    }

    const tokenHash = sha256Hex(token);
    const res = await this.db.execute(
      `SELECT * FROM account_link_challenges WHERE token_hash = ? LIMIT 1`,
      [tokenHash]
    );
    if (res.rows.length === 0) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_LINK_CHALLENGE',
        message: 'This account linking session is invalid. Please start Google Sign-In again.',
      };
    }

    const row = res.rows[0] as Record<string, unknown>;
    if (row.consumed_at != null) {
      return {
        ok: false,
        status: 409,
        code: 'LINK_CHALLENGE_ALREADY_USED',
        message: 'This account linking request has already been used. Please sign in with Google.',
      };
    }
    if (row.cancelled_at != null) {
      return {
        ok: false,
        status: 400,
        code: 'LINK_CHALLENGE_CANCELLED',
        message: 'This account linking request was cancelled. Please start Google Sign-In again.',
      };
    }
    const expiresAt = Number(row.expires_at ?? 0);
    if (Date.now() > expiresAt) {
      return {
        ok: false,
        status: 400,
        code: 'LINK_CHALLENGE_EXPIRED',
        message: 'This account linking session has expired. Please start Google Sign-In again.',
      };
    }
    const attempts = Number(row.attempts ?? 0);
    const maxAttempts = Number(row.max_attempts ?? MAX_LINK_CHALLENGE_ATTEMPTS);
    if (attempts >= maxAttempts) {
      return {
        ok: false,
        status: 429,
        code: 'TOO_MANY_ATTEMPTS',
        message: 'Too many failed verification attempts. Please start Google Sign-In again.',
      };
    }

    return {
      ok: true,
      tokenHash,
      targetPlayerId: String(row.target_player_id),
      googleSubject: String(row.google_subject),
      emailNormalized: String(row.email_normalized),
      emailMasked: String(row.email_masked),
      displayName: row.display_name ? String(row.display_name) : 'Player',
      expiresAt,
      attempts,
      maxAttempts,
    };
  }

  private async finalizeLegacyAccountLink(params: {
    tokenHash: string;
    targetPlayerId: string;
    googleSubject: string;
    emailNormalized: string;
    userAgent?: string | null;
  }): Promise<AuthSuccessWithSession | AuthServiceError> {
    const now = Date.now();

    // 1. Atomic single-use claim on the challenge row (prevents replay and concurrent races)
    const claimRes = await this.db.execute(
      `UPDATE account_link_challenges
       SET consumed_at = ?
       WHERE token_hash = ?
         AND consumed_at IS NULL
         AND cancelled_at IS NULL
         AND expires_at > ?
         AND attempts < max_attempts`,
      [now, params.tokenHash, now]
    );
    if (claimRes.rowsAffected !== 1) {
      return {
        ok: false,
        status: 409,
        code: 'LINK_CHALLENGE_ALREADY_USED',
        message: 'This account linking session has expired or was already used. Please try again.',
      };
    }

    // 2. Ensure this Google identity isn't already bound to a different player account
    const subjectConflict = await this.db.execute(
      `SELECT id FROM players
       WHERE auth_provider = 'google' AND auth_subject = ? AND deleted_at IS NULL
       LIMIT 1`,
      [params.googleSubject]
    );
    if (subjectConflict.rows.length > 0) {
      const existingId = String((subjectConflict.rows[0] as Record<string, unknown>).id);
      if (existingId !== params.targetPlayerId) {
        return {
          ok: false,
          status: 409,
          code: 'GOOGLE_ACCOUNT_ALREADY_LINKED',
          message: 'This Google account is already linked to another Last Donkey profile.',
        };
      }
    }

    // 3. Atomic conditional update on the ORIGINAL permanent Player ID.
    //    Preserves nickname, avatar, custom avatar, password hash, match history, stats,
    //    rankings, progression, notifications, and admin permissions intact.
    let linkRes;
    try {
      linkRes = await this.db.execute(
        `UPDATE players
         SET is_guest = 0,
             account_status = 'verified',
             auth_provider = 'google',
             auth_subject = ?,
             email_verified_at = COALESCE(email_verified_at, ?),
             linked_at = COALESCE(linked_at, ?),
             age_confirmed_18_at = COALESCE(age_confirmed_18_at, ?),
             terms_accepted_at = COALESCE(terms_accepted_at, ?),
             privacy_accepted_at = COALESCE(privacy_accepted_at, ?),
             updated_at = ?
         WHERE id = ?
           AND deleted_at IS NULL
           AND email_normalized = ?
           AND (auth_provider IS NULL OR auth_provider IN ('email', 'email_phone'))
           AND auth_subject IS NULL`,
        [
          params.googleSubject,
          now,
          now,
          now,
          now,
          now,
          now,
          params.targetPlayerId,
          params.emailNormalized,
        ]
      );
    } catch {
      return {
        ok: false,
        status: 409,
        code: 'ACCOUNT_ALREADY_LINKED',
        message: 'This account could not be linked because it was already linked elsewhere.',
      };
    }

    if (linkRes.rowsAffected !== 1) {
      return {
        ok: false,
        status: 409,
        code: 'ACCOUNT_ALREADY_LINKED',
        message: 'This account has already been linked or updated. Please sign in with Google.',
      };
    }

    // 4. Cancel any other stale pending link challenges for this same player
    await this.db.execute(
      `UPDATE account_link_challenges
       SET cancelled_at = ?
       WHERE target_player_id = ?
         AND token_hash <> ?
         AND consumed_at IS NULL
         AND cancelled_at IS NULL`,
      [now, params.targetPlayerId, params.tokenHash]
    );

    const sessionToken = await this.createSession(params.targetPlayerId, params.userAgent);
    const account = await this.getAccountDetails(params.targetPlayerId);
    if (!account) {
      return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' };
    }
    return { ok: true, account, sessionToken };
  }

  /**
   * Verifies ownership of the legacy email-based account via its existing scrypt
   * password and atomically links the verified Google identity to the original Player ID.
   * Available strictly for authorized migration of a verified Google challenge even
   * while normal email login/registration remains disabled.
   */
  async completeAccountLinkWithPassword(input: {
    linkToken: string;
    password: string;
    userAgent?: string | null;
  }): Promise<AuthSuccessWithSession | AuthServiceError> {
    const active = await this.loadActiveLinkChallenge(input.linkToken);
    if (!active.ok) return active;

    const rawPassword = typeof input.password === 'string' ? input.password : '';
    if (rawPassword.length < 1 || rawPassword.length > 128) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PASSWORD',
        message: 'Enter your existing account password to link your Google account.',
      };
    }

    const playerRes = await this.db.execute(
      `SELECT id, password_hash, auth_provider, auth_subject, email_normalized
       FROM players
       WHERE id = ? AND deleted_at IS NULL
       LIMIT 1`,
      [active.targetPlayerId]
    );
    if (playerRes.rows.length === 0) {
      return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' };
    }

    const row = playerRes.rows[0] as Record<string, unknown>;
    const provider = row.auth_provider ? String(row.auth_provider) : null;
    if (!isEligibleLegacyProvider(provider) || row.auth_subject != null) {
      return {
        ok: false,
        status: 409,
        code: 'ACCOUNT_ALREADY_LINKED',
        message: 'This account has already been linked. Please sign in with Google.',
      };
    }
    if (String(row.email_normalized ?? '') !== active.emailNormalized) {
      return {
        ok: false,
        status: 409,
        code: 'EMAIL_MISMATCH',
        message: 'Account details changed. Please start Google Sign-In again.',
      };
    }

    const storedHash = row.password_hash ? String(row.password_hash) : null;
    const passwordOk = storedHash
      ? verifyPassword(rawPassword, storedHash)
      : verifyPassword(rawPassword, DUMMY_SCRYPT_HASH) && false;

    if (!passwordOk) {
      await this.db.execute(
        `UPDATE account_link_challenges
         SET attempts = attempts + 1
         WHERE token_hash = ? AND consumed_at IS NULL AND cancelled_at IS NULL`,
        [active.tokenHash]
      );
      const remaining = Math.max(0, active.maxAttempts - (active.attempts + 1));
      return {
        ok: false,
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message:
          remaining > 0
            ? `Incorrect password. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining, or use Forgot Password.`
            : 'Incorrect password. Too many failed attempts — please start Google Sign-In again.',
      };
    }

    return this.finalizeLegacyAccountLink({
      tokenHash: active.tokenHash,
      targetPlayerId: active.targetPlayerId,
      googleSubject: active.googleSubject,
      emailNormalized: active.emailNormalized,
      userAgent: input.userAgent,
    });
  }

  /**
   * Sends a short-lived 6-digit recovery code to the verified email strictly bound
   * to the active account linking challenge (never accepts an arbitrary email).
   */
  async requestAccountLinkRecoveryCode(
    rawLinkToken: string
  ): Promise<SimpleAuthSuccess | AuthServiceError> {
    const active = await this.loadActiveLinkChallenge(rawLinkToken);
    if (!active.ok) return active;

    const sendRes = await this.sendVerificationCodeInternal({
      playerId: active.targetPlayerId,
      purpose: 'account_recovery',
      channel: 'email',
      targetValue: active.emailNormalized,
      displayName: active.displayName,
    });
    if (!sendRes.ok) return sendRes;

    return {
      ok: true,
      message: `A 6-digit recovery code has been sent to ${active.emailMasked}.`,
    };
  }

  /**
   * Verifies the 6-digit recovery code bound to the active account linking challenge
   * and atomically links the verified Google identity to the original permanent Player ID.
   */
  async completeAccountLinkWithRecoveryCode(input: {
    linkToken: string;
    code: string;
    userAgent?: string | null;
  }): Promise<AuthSuccessWithSession | AuthServiceError> {
    const active = await this.loadActiveLinkChallenge(input.linkToken);
    if (!active.ok) return active;

    const check = await this.consumeVerificationChallenge({
      playerId: active.targetPlayerId,
      targetValue: active.emailNormalized,
      purpose: 'account_recovery',
      channel: 'email',
      code: input.code,
    });
    if (!check.ok) {
      if (check.code === 'INCORRECT_CODE') {
        await this.db.execute(
          `UPDATE account_link_challenges
           SET attempts = attempts + 1
           WHERE token_hash = ? AND consumed_at IS NULL AND cancelled_at IS NULL`,
          [active.tokenHash]
        );
      }
      return check;
    }

    if (check.playerId && check.playerId !== active.targetPlayerId) {
      return {
        ok: false,
        status: 403,
        code: 'CHALLENGE_MISMATCH',
        message: 'Verification code does not match this account linking session.',
      };
    }

    return this.finalizeLegacyAccountLink({
      tokenHash: active.tokenHash,
      targetPlayerId: active.targetPlayerId,
      googleSubject: active.googleSubject,
      emailNormalized: active.emailNormalized,
      userAgent: input.userAgent,
    });
  }

  /**
   * Cancels a pending account linking challenge without modifying any player account.
   */
  async cancelAccountLinkChallenge(rawLinkToken: unknown): Promise<{ ok: true }> {
    const token = typeof rawLinkToken === 'string' ? rawLinkToken.trim() : '';
    if (token.startsWith('alc_') && token.length >= 24 && token.length <= 128) {
      await this.db.execute(
        `UPDATE account_link_challenges
         SET cancelled_at = ?
         WHERE token_hash = ? AND consumed_at IS NULL AND cancelled_at IS NULL`,
        [Date.now(), sha256Hex(token)]
      );
    }
    return { ok: true };
  }
}
