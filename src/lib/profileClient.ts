import type { DifficultyMode } from '../engine';
import type { LeaderboardPeriod, RankedPlayerCount } from './rankingConfig';
import type { AuthenticatedAccountDetails } from '../server/authService';
import type {
  LeaderboardPageResponse,
  PostGameRankingSummary,
} from '../server/leaderboardService';
import type {
  GameHistoryEntry,
  MatchStandingEntry,
  PlayerProfileSummary,
  ProfileWithHistory,
} from '../server/profileStore';
import type { VerificationProviderStatus } from '../server/verificationProviders';
import type { NotificationItem, PushDispatchSummary } from '../server/notificationService';
import type {
  AdminActiveWindowFilter,
  AdminMatchRow,
  AdminMatchSortField,
  AdminNotificationHistoryRow,
  AdminNotificationPushFilter,
  AdminNotificationScopeFilter,
  AdminNotificationSortField,
  AdminOverviewStats,
  AdminPlayerAccountFilter,
  AdminPlayerRow,
  AdminPlayerSortField,
  AdminPushDeviceRow,
  AdminPushPlatformFilter,
  AdminPushSortField,
  AdminPushStatusFilter,
  AdminSortDirection,
} from '../server/adminService';
import { isCapacitorAndroidRuntime } from './multiplayerClient';

interface LastDonkeyNativeAuthBridge {
  isSupported?: () => boolean;
  startGoogleSignIn?: (requestId: string, serverClientId: string, nonce: string) => void;
  cancelGoogleSignIn?: () => void;
  firebaseSignOut?: () => void;
}

interface NativeGoogleAuthEventDetail {
  requestId?: string;
  ok?: boolean;
  idToken?: string;
  firebaseIdToken?: string;
  cancelled?: boolean;
  code?: string;
  error?: string;
}

function getNativeGoogleAuthBridge(): LastDonkeyNativeAuthBridge | null {
  if (typeof window === 'undefined') return null;
  if (!isCapacitorAndroidRuntime()) return null;
  const bridge = (window as unknown as { LastDonkeyNativeAuth?: LastDonkeyNativeAuthBridge })
    .LastDonkeyNativeAuth;
  if (!bridge || typeof bridge.startGoogleSignIn !== 'function') return null;
  try {
    if (typeof bridge.isSupported === 'function' && !bridge.isSupported()) {
      return null;
    }
  } catch {
    return null;
  }
  return bridge;
}

export function isNativeGoogleAuthAvailable(): boolean {
  return getNativeGoogleAuthBridge() !== null;
}

function createNativeAuthRequestId(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = new Uint8Array(20);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let id = 'gauth_';
  for (let i = 0; i < bytes.length; i += 1) {
    id += alphabet[bytes[i] % alphabet.length];
  }
  return id;
}

export interface PendingAccountLinkChallenge {
  linkChallenge: string;
  emailMasked: string;
  hasPassword: boolean;
  expiresAt: number;
  message: string;
}

function parseAccountLinkChallenge(
  json: Record<string, unknown>
): PendingAccountLinkChallenge | null {
  if (json.code !== 'ACCOUNT_LINK_REQUIRED') return null;
  const linkChallenge =
    typeof json.linkChallenge === 'string' ? json.linkChallenge.trim() : '';
  if (!linkChallenge) return null;
  const emailMasked =
    typeof json.emailMasked === 'string' && json.emailMasked.trim()
      ? json.emailMasked.trim()
      : 'your existing email';
  const hasPassword = Boolean(json.hasPassword);
  const expiresAt =
    typeof json.expiresAt === 'number' && Number.isFinite(json.expiresAt)
      ? json.expiresAt
      : Date.now() + 10 * 60_000;
  const message =
    typeof json.error === 'string' && json.error.trim()
      ? json.error.trim()
      : 'We found your existing Last Donkey account. Link your Google account to continue playing with your existing profile, statistics and match history.';
  return { linkChallenge, emailMasked, hasPassword, expiresAt, message };
}

async function performNativeGoogleSignIn(
  purpose: 'signin' | 'delete_verify',
  existingCreds: StoredProfileCredentials | null
): Promise<
  | { ok: true; account: AuthenticatedAccountDetails; sessionToken: string }
  | {
      ok: false;
      linkRequired: true;
      challenge: PendingAccountLinkChallenge;
      code: 'ACCOUNT_LINK_REQUIRED';
      error: string;
    }
  | { ok: false; cancelled?: boolean; code?: string; error: string }
> {
  const bridge = getNativeGoogleAuthBridge();
  if (!bridge || typeof bridge.startGoogleSignIn !== 'function') {
    return {
      ok: false,
      code: 'UNAVAILABLE',
      error: 'Native Google Sign-In is not available in this app version.',
    };
  }

  let serverClientId: string;
  let nonce: string;
  try {
    const configRes = await fetch(`/api/auth/google/native/config?purpose=${purpose}`, {
      headers: purpose === 'signin' ? buildAuthHeader(existingCreds) : {},
      cache: 'no-store',
    });
    const configJson = (await configRes.json()) as
      | { ok: true; serverClientId: string; nonce: string }
      | { ok: false; code?: string; error?: string };
    if (!configRes.ok || !configJson.ok || !configJson.serverClientId || !configJson.nonce) {
      return {
        ok: false,
        code: !configJson.ok ? configJson.code : undefined,
        error: (!configJson.ok && configJson.error) || 'Google Sign-In is currently unavailable.',
      };
    }
    serverClientId = configJson.serverClientId;
    nonce = configJson.nonce;
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Unable to connect to server for Google Sign-In. Please check your internet connection.',
    };
  }

  const requestId = createNativeAuthRequestId();
  const nativeOutcome = await new Promise<
    | { ok: true; idToken: string; firebaseIdToken?: string }
    | { ok: false; cancelled?: boolean; code?: string; error: string }
  >((resolve) => {
    let settled = false;
    const finish = (
      outcome:
        | { ok: true; idToken: string; firebaseIdToken?: string }
        | { ok: false; cancelled?: boolean; code?: string; error: string }
    ) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('lastdonkey:native-google-auth', onNativeAuth as EventListener);
      window.clearTimeout(timeoutId);
      resolve(outcome);
    };

    const onNativeAuth = (evt: Event) => {
      const detail = (evt as CustomEvent<NativeGoogleAuthEventDetail>).detail;
      if (!detail || detail.requestId !== requestId) return;
      if (detail.ok && typeof detail.idToken === 'string' && detail.idToken.trim()) {
        finish({
          ok: true,
          idToken: detail.idToken.trim(),
          ...(typeof detail.firebaseIdToken === 'string' && detail.firebaseIdToken.trim()
            ? { firebaseIdToken: detail.firebaseIdToken.trim() }
            : {}),
        });
      } else {
        finish({
          ok: false,
          cancelled: Boolean(detail.cancelled),
          code: typeof detail.code === 'string' ? detail.code : undefined,
          error:
            typeof detail.error === 'string' && detail.error.trim()
              ? detail.error.trim()
              : detail.cancelled
                ? 'Google sign-in was cancelled.'
                : 'Google sign-in could not be completed. Please try again.',
        });
      }
    };

    const timeoutId = window.setTimeout(() => {
      try {
        bridge.cancelGoogleSignIn?.();
      } catch {
        // ignore cancel failure
      }
      finish({
        ok: false,
        code: 'TIMEOUT',
        error: 'Google sign-in timed out. Please try again.',
      });
    }, 2 * 60_000);

    window.addEventListener('lastdonkey:native-google-auth', onNativeAuth as EventListener);
    try {
      bridge.startGoogleSignIn?.(requestId, serverClientId, nonce);
    } catch {
      finish({
        ok: false,
        code: 'BRIDGE_ERROR',
        error: 'Could not open Google account picker. Please try again.',
      });
    }
  });

  if (!nativeOutcome.ok) {
    return nativeOutcome;
  }

  try {
    const verifyRes = await fetch('/api/auth/google/native', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(purpose === 'signin' ? buildAuthHeader(existingCreds) : {}),
      },
      cache: 'no-store',
      body: JSON.stringify({
        idToken: nativeOutcome.idToken,
        ...(nativeOutcome.firebaseIdToken ? { firebaseIdToken: nativeOutcome.firebaseIdToken } : {}),
        nonce,
        purpose,
      }),
    });
    const verifyJson = (await verifyRes.json()) as
      | { ok: true; account: AuthenticatedAccountDetails; sessionToken: string }
      | ({ ok: false; code?: string; error?: string } & Record<string, unknown>);
    if (!verifyRes.ok || !verifyJson.ok) {
      if (purpose === 'signin' && !verifyJson.ok) {
        const challenge = parseAccountLinkChallenge(verifyJson);
        if (challenge) {
          return {
            ok: false,
            linkRequired: true,
            challenge,
            code: 'ACCOUNT_LINK_REQUIRED',
            error: challenge.message,
          };
        }
      }
      return {
        ok: false,
        code: !verifyJson.ok ? verifyJson.code : undefined,
        error:
          (!verifyJson.ok && verifyJson.error) ||
          'Could not verify your Google account with the server.',
      };
    }
    return { ok: true, account: verifyJson.account, sessionToken: verifyJson.sessionToken };
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Unable to complete Google Sign-In with server. Please check your connection and try again.',
    };
  }
}

const PROFILE_STORAGE_KEY = 'last_donkey_profile_v1';

export interface StoredProfileCredentials {
  playerId: string;
  profileSecret?: string;
  sessionToken?: string;
  recoveryCode?: string;
}

export interface AuthenticatedAccountWithAdmin extends AuthenticatedAccountDetails {
  isAdmin?: boolean;
}

export interface ProfileWithAccount extends ProfileWithHistory {
  account?: AuthenticatedAccountWithAdmin | null;
}

export function readStoredProfileCredentials(): StoredProfileCredentials | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredProfileCredentials>;
    const playerId = typeof parsed.playerId === 'string' ? parsed.playerId.trim() : '';
    const profileSecret =
      typeof parsed.profileSecret === 'string' && parsed.profileSecret.trim()
        ? parsed.profileSecret.trim()
        : undefined;
    const sessionToken =
      typeof parsed.sessionToken === 'string' && parsed.sessionToken.trim()
        ? parsed.sessionToken.trim()
        : undefined;

    if (playerId && (sessionToken || profileSecret)) {
      return {
        playerId,
        ...(profileSecret ? { profileSecret } : {}),
        ...(sessionToken ? { sessionToken } : {}),
        ...(typeof parsed.recoveryCode === 'string' && parsed.recoveryCode.trim()
          ? { recoveryCode: parsed.recoveryCode.trim() }
          : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStoredProfileCredentials(creds: StoredProfileCredentials | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!creds) {
      window.localStorage.removeItem(PROFILE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(creds));
    }
  } catch {
    // ignore restricted storage errors
  }
}

export function getProfileAuthCredentials(): {
  profilePlayerId?: string;
  profileSecret?: string;
  authSessionToken?: string;
} | null {
  const stored = readStoredProfileCredentials();
  if (!stored) return null;
  return {
    profilePlayerId: stored.playerId,
    ...(stored.profileSecret ? { profileSecret: stored.profileSecret } : {}),
    ...(stored.sessionToken ? { authSessionToken: stored.sessionToken } : {}),
  };
}

function buildAuthHeader(creds: StoredProfileCredentials | null): Record<string, string> {
  if (!creds) return {};
  if (creds.sessionToken) {
    return { Authorization: `Bearer ${creds.sessionToken}` };
  }
  if (creds.profileSecret) {
    return { Authorization: `Bearer ${creds.playerId}:${creds.profileSecret}` };
  }
  return {};
}

export async function fetchMyProfile(): Promise<
  | { ok: true; data: ProfileWithAccount; cachedRecoveryCode?: string }
  | { ok: false; status: number; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) {
    return { ok: false, status: 401, error: 'No local player profile found.' };
  }
  try {
    const res = await fetch('/api/profile/me', {
      headers: buildAuthHeader(creds),
      cache: 'no-store',
    });
    const json = (await res.json()) as
      | ({ ok: true } & ProfileWithAccount)
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        status: res.status,
        error: (!json.ok && json.error) || 'Failed to load profile.',
      };
    }
    return {
      ok: true,
      data: {
        profile: json.profile,
        onlineStats: json.onlineStats,
        practiceStats: json.practiceStats,
        ongoingGames: json.ongoingGames,
        completedGames: json.completedGames,
        account: json.account ?? null,
      },
      cachedRecoveryCode: creds.recoveryCode,
    };
  } catch {
    return { ok: false, status: 0, error: 'Unable to reach server.' };
  }
}

let inFlightGuestPromise: Promise<
  { ok: true; data: ProfileWithAccount; recoveryCode?: string } | { ok: false; error: string }
> | null = null;

export async function ensureGuestProfile(seed: {
  nickname?: string;
  avatarId?: string;
} = {}): Promise<
  { ok: true; data: ProfileWithAccount; recoveryCode?: string } | { ok: false; error: string }
> {
  const existing = readStoredProfileCredentials();
  if (existing) {
    const loaded = await fetchMyProfile();
    if (loaded.ok) {
      return { ok: true, data: loaded.data, recoveryCode: loaded.cachedRecoveryCode };
    }
    if (loaded.status !== 401 && loaded.status !== 404) {
      return { ok: false, error: loaded.error };
    }
  }

  if (inFlightGuestPromise) {
    return inFlightGuestPromise;
  }

  inFlightGuestPromise = (async () => {
    try {
      const res = await fetch('/api/profile/guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nickname: seed.nickname || undefined,
          avatarId: seed.avatarId || undefined,
        }),
      });
      const json = (await res.json()) as
        | {
            ok: true;
            profile: PlayerProfileSummary;
            profileSecret: string;
            recoveryCode: string;
            account?: AuthenticatedAccountDetails | null;
          }
        | { ok: false; error?: string };

      if (!res.ok || !json.ok) {
        return {
          ok: false,
          error: (!json.ok && json.error) || 'Could not initialize guest profile.',
        };
      }

      writeStoredProfileCredentials({
        playerId: json.profile.playerId,
        profileSecret: json.profileSecret,
        recoveryCode: json.recoveryCode,
      });

      return {
        ok: true,
        data: {
          profile: json.profile,
          onlineStats: { gamesPlayed: 0, wins: 0, losses: 0, winPercentage: 0 },
          practiceStats: { gamesPlayed: 0, wins: 0, losses: 0, winPercentage: 0 },
          ongoingGames: [],
          completedGames: [],
          account: json.account ?? null,
        },
        recoveryCode: json.recoveryCode,
      };
    } catch {
      return { ok: false, error: 'Unable to connect to server.' };
    } finally {
      inFlightGuestPromise = null;
    }
  })();

  return inFlightGuestPromise;
}

export async function updateMyProfile(updates: {
  nickname?: string;
  avatarId?: string;
  customAvatarUrl?: string | null;
}): Promise<{ ok: true; profile: PlayerProfileSummary } | { ok: false; error: string }> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Profile not initialized.' };

  try {
    const res = await fetch('/api/profile/me', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeader(creds),
      },
      body: JSON.stringify(updates),
    });
    const json = (await res.json()) as
      | { ok: true; profile: PlayerProfileSummary }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Failed to update profile.' };
    }
    return { ok: true, profile: json.profile };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function rotateMyRecoveryCode(): Promise<
  { ok: true; recoveryCode: string } | { ok: false; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Profile not initialized.' };

  try {
    const res = await fetch('/api/profile/recovery-code/rotate', {
      method: 'POST',
      headers: buildAuthHeader(creds),
    });
    const json = (await res.json()) as
      | { ok: true; recoveryCode: string }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        error: (!json.ok && json.error) || 'Failed to generate new recovery code.',
      };
    }
    writeStoredProfileCredentials({
      ...creds,
      recoveryCode: json.recoveryCode,
    });
    return { ok: true, recoveryCode: json.recoveryCode };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function recoverProfileByCode(recoveryCode: string): Promise<
  { ok: true; data: ProfileWithAccount; recoveryCode: string } | { ok: false; error: string }
> {
  try {
    const cleanInput = recoveryCode.trim().toUpperCase();
    const res = await fetch('/api/profile/recover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recoveryCode: cleanInput }),
    });
    const json = (await res.json()) as
      | { ok: true; profile: PlayerProfileSummary; profileSecret: string }
      | { ok: false; error?: string };

    if (!res.ok || !json.ok) {
      return {
        ok: false,
        error: (!json.ok && json.error) || 'Could not recover profile with that code.',
      };
    }

    writeStoredProfileCredentials({
      playerId: json.profile.playerId,
      profileSecret: json.profileSecret,
      recoveryCode: cleanInput,
    });

    const full = await fetchMyProfile();
    if (!full.ok) {
      return {
        ok: true,
        data: {
          profile: json.profile,
          onlineStats: { gamesPlayed: 0, wins: 0, losses: 0, winPercentage: 0 },
          practiceStats: { gamesPlayed: 0, wins: 0, losses: 0, winPercentage: 0 },
          ongoingGames: [],
          completedGames: [],
        },
        recoveryCode: cleanInput,
      };
    }
    return { ok: true, data: full.data, recoveryCode: cleanInput };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

// =========================================================================
// PLAYER REGISTRATION, VERIFICATION & AUTHENTICATION CLIENT
// =========================================================================

export async function fetchVerificationProviders(): Promise<VerificationProviderStatus | null> {
  try {
    const res = await fetch('/api/auth/providers', { cache: 'no-store' });
    const json = (await res.json()) as
      | { ok: true; providers: VerificationProviderStatus }
      | { ok: false };
    if (!res.ok || !json.ok) return null;
    return json.providers;
  } catch {
    return null;
  }
}

export async function registerPlayerAccount(payload: {
  displayName: string;
  email: string;
  countryCode?: string;
  mobileNumber?: string;
  password: string;
  avatarId?: string;
  ageConfirmed18Plus: boolean;
  acceptedTermsAndPrivacy: boolean;
}): Promise<
  | {
      ok: true;
      account: AuthenticatedAccountDetails;
      data: ProfileWithAccount;
      emailDelivery?: { sent: boolean; code?: string; message?: string };
      smsDelivery?: { sent: boolean; code?: string; message?: string };
    }
  | { ok: false; code?: string; error: string }
> {
  const existing = readStoredProfileCredentials();
  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeader(existing),
      },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as
      | {
          ok: true;
          account: AuthenticatedAccountDetails;
          sessionToken: string;
          emailDelivery?: { sent: boolean; code?: string; message?: string };
          smsDelivery?: { sent: boolean; code?: string; message?: string };
        }
      | { ok: false; code?: string; error?: string };

    if (!res.ok || !json.ok) {
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Could not complete registration.',
      };
    }

    writeStoredProfileCredentials({
      playerId: json.account.playerId,
      sessionToken: json.sessionToken,
      ...(existing?.playerId === json.account.playerId && existing.profileSecret
        ? { profileSecret: existing.profileSecret }
        : {}),
      ...(existing?.playerId === json.account.playerId && existing.recoveryCode
        ? { recoveryCode: existing.recoveryCode }
        : {}),
    });

    const loaded = await fetchMyProfile();
    const fallbackData: ProfileWithAccount = {
      profile: {
        playerId: json.account.playerId,
        nickname: json.account.nickname,
        avatarId: json.account.avatarId,
        isGuest: json.account.isGuest,
        authProvider: json.account.authProvider,
        createdAt: json.account.createdAt,
        updatedAt: json.account.updatedAt,
      },
      onlineStats: { gamesPlayed: 0, wins: 0, losses: 0, winPercentage: 0 },
      practiceStats: { gamesPlayed: 0, wins: 0, losses: 0, winPercentage: 0 },
      ongoingGames: [],
      completedGames: [],
      account: json.account,
    };

    return {
      ok: true,
      account: json.account,
      data: loaded.ok ? loaded.data : fallbackData,
      emailDelivery: json.emailDelivery,
      smsDelivery: json.smsDelivery,
    };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function sendEmailVerificationCode(): Promise<
  { ok: true; message: string } | { ok: false; code?: string; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Please sign in first.' };
  try {
    const res = await fetch('/api/auth/verify/email/send', {
      method: 'POST',
      headers: buildAuthHeader(creds),
    });
    const json = (await res.json()) as
      | { ok: true; message?: string }
      | { ok: false; code?: string; error?: string };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Failed to send email verification code.',
      };
    }
    return { ok: true, message: json.message || 'Verification code sent to your email.' };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function confirmEmailVerificationCode(
  code: string
): Promise<
  | { ok: true; account: AuthenticatedAccountDetails; message: string }
  | { ok: false; code?: string; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Please sign in first.' };
  try {
    const res = await fetch('/api/auth/verify/email/confirm', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeader(creds),
      },
      body: JSON.stringify({ code }),
    });
    const json = (await res.json()) as
      | { ok: true; account: AuthenticatedAccountDetails; message?: string }
      | { ok: false; code?: string; error?: string };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Email verification failed.',
      };
    }
    return { ok: true, account: json.account, message: json.message || 'Email verified.' };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function sendMobileOtpCode(): Promise<
  { ok: true; message: string } | { ok: false; code?: string; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Please sign in first.' };
  try {
    const res = await fetch('/api/auth/verify/phone/send', {
      method: 'POST',
      headers: buildAuthHeader(creds),
    });
    const json = (await res.json()) as
      | { ok: true; message?: string }
      | { ok: false; code?: string; error?: string };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Failed to send mobile OTP.',
      };
    }
    return { ok: true, message: json.message || 'OTP sent to your mobile number.' };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function confirmMobileOtpCode(
  code: string
): Promise<
  | { ok: true; account: AuthenticatedAccountDetails; message: string }
  | { ok: false; code?: string; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Please sign in first.' };
  try {
    const res = await fetch('/api/auth/verify/phone/confirm', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeader(creds),
      },
      body: JSON.stringify({ code }),
    });
    const json = (await res.json()) as
      | { ok: true; account: AuthenticatedAccountDetails; message?: string }
      | { ok: false; code?: string; error?: string };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Mobile OTP verification failed.',
      };
    }
    return { ok: true, account: json.account, message: json.message || 'Mobile verified.' };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function signInPlayerAccount(params: {
  identifier: string;
  password: string;
}): Promise<
  { ok: true; account: AuthenticatedAccountDetails; data: ProfileWithAccount } | { ok: false; error: string }
> {
  try {
    const res = await fetch('/api/auth/signin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const json = (await res.json()) as
      | { ok: true; account: AuthenticatedAccountDetails; sessionToken: string }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Sign in failed.' };
    }

    writeStoredProfileCredentials({
      playerId: json.account.playerId,
      sessionToken: json.sessionToken,
    });

    const loaded = await fetchMyProfile();
    if (!loaded.ok) {
      return {
        ok: true,
        account: json.account,
        data: {
          profile: {
            playerId: json.account.playerId,
            nickname: json.account.nickname,
            avatarId: json.account.avatarId,
            isGuest: json.account.isGuest,
            authProvider: json.account.authProvider,
            createdAt: json.account.createdAt,
            updatedAt: json.account.updatedAt,
          },
          onlineStats: { gamesPlayed: 0, wins: 0, losses: 0, winPercentage: 0 },
          practiceStats: { gamesPlayed: 0, wins: 0, losses: 0, winPercentage: 0 },
          ongoingGames: [],
          completedGames: [],
          account: json.account,
        },
      };
    }
    return { ok: true, account: json.account, data: loaded.data };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

async function finalizeAuthenticatedSession(
  account: AuthenticatedAccountWithAdmin,
  sessionToken: string,
  existing: StoredProfileCredentials | null
): Promise<{ ok: true; account: AuthenticatedAccountWithAdmin; data: ProfileWithAccount }> {
  writeStoredProfileCredentials({
    playerId: account.playerId,
    sessionToken,
    ...(existing?.playerId === account.playerId && existing.profileSecret
      ? { profileSecret: existing.profileSecret }
      : {}),
    ...(existing?.playerId === account.playerId && existing.recoveryCode
      ? { recoveryCode: existing.recoveryCode }
      : {}),
  });

  const loaded = await fetchMyProfile();
  if (!loaded.ok) {
    return {
      ok: true,
      account,
      data: {
        profile: {
          playerId: account.playerId,
          nickname: account.nickname,
          avatarId: account.avatarId,
          isGuest: account.isGuest,
          authProvider: account.authProvider,
          createdAt: account.createdAt,
          updatedAt: account.updatedAt,
        },
        onlineStats: { gamesPlayed: 0, wins: 0, losses: 0, winPercentage: 0 },
        practiceStats: { gamesPlayed: 0, wins: 0, losses: 0, winPercentage: 0 },
        ongoingGames: [],
        completedGames: [],
        account,
      },
    };
  }
  return { ok: true, account, data: loaded.data };
}

export async function startGoogleSignInPopup(): Promise<
  | { ok: true; account: AuthenticatedAccountWithAdmin; data: ProfileWithAccount }
  | {
      ok: false;
      linkRequired: true;
      challenge: PendingAccountLinkChallenge;
      code: 'ACCOUNT_LINK_REQUIRED';
      error: string;
    }
  | { ok: false; cancelled?: boolean; code?: string; error: string }
> {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'Google Sign-In is only available in the browser.' };
  }

  const existing = readStoredProfileCredentials();

  // Installed Android app with Credential Manager bridge: use native account picker
  // and server-side Google ID token verification (no WebView popup or cookie-jar split).
  if (isNativeGoogleAuthAvailable()) {
    const nativeRes = await performNativeGoogleSignIn('signin', existing);
    if (!nativeRes.ok) {
      return nativeRes;
    }
    return finalizeAuthenticatedSession(nativeRes.account, nativeRes.sessionToken, existing);
  }



  let launchUrl: string;
  try {
    const res = await fetch('/api/auth/google/url', {
      headers: buildAuthHeader(existing),
      credentials: 'include',
      cache: 'no-store',
    });
    const json = (await res.json()) as
      | { ok: true; url: string; startUrl?: string }
      | { ok: false; code?: string; error?: string };
    if (!res.ok || !json.ok || !json.url) {
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Google Sign-In is currently unavailable.',
      };
    }
    // Prefer same-origin first-party startUrl so the popup binds its HttpOnly OAuth cookie
    // on a top-level navigation response (fixes Brave Shields & Safari ITP cookie blocking).
    launchUrl = json.startUrl || json.url;
  } catch {
    return { ok: false, error: 'Unable to connect to server for Google Sign-In.' };
  }

  const width = 520;
  const height = 640;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
  const popup = window.open(
    launchUrl,
    'last_donkey_google_oauth',
    `width=${width},height=${height},left=${left},top=${top},popup=yes,noopener=no`
  );

  if (!popup) {
    // Clean same-tab redirect fallback when popups are blocked (e.g. strict mobile/Brave settings)
    window.location.assign(launchUrl);
    return {
      ok: false,
      cancelled: true,
      error: 'Redirecting to Google Sign-In…',
    };
  }

  const popupResult = await new Promise<
    { ok: true } | { ok: false; cancelled?: boolean; error: string }
  >((resolve) => {
    let settled = false;
    const finish = (outcome: { ok: true } | { ok: false; cancelled?: boolean; error: string }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      window.clearInterval(pollTimer);
      window.clearTimeout(timeoutTimer);
      resolve(outcome);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source && event.source !== popup) return;
      const data = event.data as { type?: unknown; error?: unknown } | null;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'OAUTH_AUTH_SUCCESS' || data.type === 'OAUTH_AUTH_LINK_REQUIRED') {
        finish({ ok: true });
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        finish({
          ok: false,
          error:
            typeof data.error === 'string' && data.error.trim()
              ? data.error
              : 'Google sign-in could not be completed.',
        });
      }
    };

    const pollTimer = window.setInterval(() => {
      if (popup.closed) {
        finish({ ok: false, cancelled: true, error: 'Google sign-in was cancelled.' });
      }
    }, 400);

    const timeoutTimer = window.setTimeout(() => {
      try {
        if (!popup.closed) popup.close();
      } catch {
        // ignore close errors
      }
      finish({ ok: false, error: 'Google sign-in timed out. Please try again.' });
    }, 3 * 60_000);

    window.addEventListener('message', onMessage);
  });

  if (!popupResult.ok) {
    return popupResult;
  }

  try {
    const exchangeRes = await fetch('/api/auth/google/exchange', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
    });
    const json = (await exchangeRes.json()) as
      | { ok: true; account: AuthenticatedAccountWithAdmin; sessionToken: string }
      | ({ ok: false; code?: string; error?: string } & Record<string, unknown>);
    if (!exchangeRes.ok || !json.ok) {
      if (!json.ok) {
        const challenge = parseAccountLinkChallenge(json);
        if (challenge) {
          return {
            ok: false,
            linkRequired: true,
            challenge,
            code: 'ACCOUNT_LINK_REQUIRED',
            error: challenge.message,
          };
        }
      }
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Could not finalize Google Sign-In session.',
      };
    }

    return finalizeAuthenticatedSession(json.account, json.sessionToken, existing);
  } catch {
    return { ok: false, error: 'Unable to complete Google Sign-In with server.' };
  }
}

/**
 * Completes a same-tab Google OAuth redirect return (`/?google_auth=complete` or `link_required`)
 * by exchanging the short-lived HttpOnly cookie for either a session or a legacy account link challenge.
 */
export async function completeGoogleRedirectSignIn(): Promise<
  | { ok: true; account: AuthenticatedAccountWithAdmin; data: ProfileWithAccount }
  | {
      ok: false;
      linkRequired: true;
      challenge: PendingAccountLinkChallenge;
      code: 'ACCOUNT_LINK_REQUIRED';
      error: string;
    }
  | { ok: false; code?: string; error: string }
> {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'Browser environment required.' };
  }
  const existing = readStoredProfileCredentials();
  try {
    const exchangeRes = await fetch('/api/auth/google/exchange', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
    });
    const json = (await exchangeRes.json()) as
      | { ok: true; account: AuthenticatedAccountWithAdmin; sessionToken: string }
      | ({ ok: false; code?: string; error?: string } & Record<string, unknown>);
    if (!exchangeRes.ok || !json.ok) {
      if (!json.ok) {
        const challenge = parseAccountLinkChallenge(json);
        if (challenge) {
          return {
            ok: false,
            linkRequired: true,
            challenge,
            code: 'ACCOUNT_LINK_REQUIRED',
            error: challenge.message,
          };
        }
      }
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Google sign-in session expired. Please try again.',
      };
    }

    return finalizeAuthenticatedSession(json.account, json.sessionToken, existing);
  } catch {
    return { ok: false, error: 'Unable to complete Google Sign-In with server.' };
  }
}

export async function submitAccountLinkPassword(
  linkToken: string,
  password: string
): Promise<
  | { ok: true; account: AuthenticatedAccountWithAdmin; data: ProfileWithAccount }
  | { ok: false; code?: string; error: string }
> {
  const existing = readStoredProfileCredentials();
  try {
    const res = await fetch('/api/auth/google/link/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      cache: 'no-store',
      body: JSON.stringify({ linkToken, password }),
    });
    const json = (await res.json()) as
      | { ok: true; account: AuthenticatedAccountWithAdmin; sessionToken: string }
      | { ok: false; code?: string; error?: string };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Could not verify your account password.',
      };
    }
    return finalizeAuthenticatedSession(json.account, json.sessionToken, existing);
  } catch {
    return { ok: false, error: 'Unable to reach server to link your account.' };
  }
}

export async function requestAccountLinkRecovery(
  linkToken: string
): Promise<{ ok: true; message: string } | { ok: false; code?: string; error: string }> {
  try {
    const res = await fetch('/api/auth/google/link/recovery/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      cache: 'no-store',
      body: JSON.stringify({ linkToken }),
    });
    const json = (await res.json()) as
      | { ok: true; message: string }
      | { ok: false; code?: string; error?: string };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Could not send recovery code.',
      };
    }
    return { ok: true, message: json.message };
  } catch {
    return { ok: false, error: 'Unable to reach server to send a recovery code.' };
  }
}

export async function submitAccountLinkRecoveryCode(
  linkToken: string,
  code: string
): Promise<
  | { ok: true; account: AuthenticatedAccountWithAdmin; data: ProfileWithAccount }
  | { ok: false; code?: string; error: string }
> {
  const existing = readStoredProfileCredentials();
  try {
    const res = await fetch('/api/auth/google/link/recovery/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      cache: 'no-store',
      body: JSON.stringify({ linkToken, code }),
    });
    const json = (await res.json()) as
      | { ok: true; account: AuthenticatedAccountWithAdmin; sessionToken: string }
      | { ok: false; code?: string; error?: string };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Could not verify the recovery code.',
      };
    }
    return finalizeAuthenticatedSession(json.account, json.sessionToken, existing);
  } catch {
    return { ok: false, error: 'Unable to reach server to verify your recovery code.' };
  }
}

export async function cancelAccountLink(linkToken?: string): Promise<void> {
  try {
    await fetch('/api/auth/google/link/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      cache: 'no-store',
      body: JSON.stringify(linkToken ? { linkToken } : {}),
    });
  } catch {
    // Best-effort cancellation; server challenges also auto-expire in 10 minutes
  }
}

export async function signOutPlayerAccount(): Promise<void> {
  const creds = readStoredProfileCredentials();
  try {
    if (creds) {
      await fetch('/api/auth/signout', {
        method: 'POST',
        headers: buildAuthHeader(creds),
      });
    }
  } catch {
    // Clear local session regardless of network state
  }
  try {
    getNativeGoogleAuthBridge()?.firebaseSignOut?.();
  } catch {
    // ignore native sign-out failure
  }
  writeStoredProfileCredentials(null);
}

export async function requestAccountRecoveryCode(
  identifier: string
): Promise<{ ok: true; message: string } | { ok: false; code?: string; error: string }> {
  try {
    const res = await fetch('/api/auth/recovery/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier }),
    });
    const json = (await res.json()) as
      | { ok: true; message?: string }
      | { ok: false; code?: string; error?: string };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Could not request recovery code.',
      };
    }
    return { ok: true, message: json.message || 'Recovery code sent if account exists.' };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function completeAccountRecoveryFlow(params: {
  identifier: string;
  code: string;
  newPassword: string;
}): Promise<
  { ok: true; account: AuthenticatedAccountDetails; data: ProfileWithAccount } | { ok: false; error: string }
> {
  try {
    const res = await fetch('/api/auth/recovery/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const json = (await res.json()) as
      | { ok: true; account: AuthenticatedAccountDetails; sessionToken: string }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Account recovery failed.' };
    }
    writeStoredProfileCredentials({
      playerId: json.account.playerId,
      sessionToken: json.sessionToken,
    });
    const loaded = await fetchMyProfile();
    if (!loaded.ok) {
      return {
        ok: true,
        account: json.account,
        data: {
          profile: {
            playerId: json.account.playerId,
            nickname: json.account.nickname,
            avatarId: json.account.avatarId,
            isGuest: json.account.isGuest,
            authProvider: json.account.authProvider,
            createdAt: json.account.createdAt,
            updatedAt: json.account.updatedAt,
          },
          onlineStats: { gamesPlayed: 0, wins: 0, losses: 0, winPercentage: 0 },
          practiceStats: { gamesPlayed: 0, wins: 0, losses: 0, winPercentage: 0 },
          ongoingGames: [],
          completedGames: [],
          account: json.account,
        },
      };
    }
    return { ok: true, account: json.account, data: loaded.data };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function deleteMyAccount(
  password?: string
): Promise<{ ok: true; deletedAt?: number } | { ok: false; error: string }> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'No active account session.' };
  try {
    const res = await fetch('/api/auth/account', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeader(creds),
      },
      body: JSON.stringify({ password }),
    });
    const json = (await res.json()) as
      | { ok: true; deletedAt?: number }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Could not delete account.' };
    }
    writeStoredProfileCredentials(null);
    return { ok: true, deletedAt: json.deletedAt };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function submitPublicAccountDeletion(
  payload:
    | { method: 'password'; identifier: string; password: string; confirmText: string }
    | { method: 'recovery_code'; recoveryCode: string; confirmText: string }
): Promise<{ ok: true; deletedAt?: number } | { ok: false; code?: string; error: string }> {
  try {
    const res = await fetch('/api/public/delete-account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as
      | { ok: true; deletedAt?: number }
      | { ok: false; code?: string; error?: string };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Could not process account deletion request.',
      };
    }
    // If the deleted guest recovery code matches the local browser profile, clear it cleanly
    const stored = readStoredProfileCredentials();
    if (
      payload.method === 'recovery_code' &&
      stored?.recoveryCode &&
      stored.recoveryCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase() ===
        payload.recoveryCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
    ) {
      writeStoredProfileCredentials(null);
    }
    return { ok: true, deletedAt: json.deletedAt };
  } catch {
    return { ok: false, error: 'Unable to reach server. Please try again.' };
  }
}

/**
 * Verifies Google account ownership via OAuth 2.0 PKCE without passing any local guest
 * Authorization header (preventing unintended guest linking) and without persisting
 * the temporary verification session to localStorage.
 */
export async function verifyGoogleAccountForDeletion(): Promise<
  | { ok: true; account: AuthenticatedAccountDetails; sessionToken: string }
  | { ok: false; cancelled?: boolean; code?: string; error: string }
> {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'Google verification is only available in the browser.' };
  }

  // Installed Android app with Credential Manager bridge: verify ownership natively
  // without passing any local guest Authorization header or overwriting localStorage.
  if (isNativeGoogleAuthAvailable()) {
    return performNativeGoogleSignIn('delete_verify', null);
  }

  let launchUrl: string;
  try {
    const res = await fetch('/api/auth/google/url', {
      credentials: 'include',
      cache: 'no-store',
    });
    const json = (await res.json()) as
      | { ok: true; url: string; startUrl?: string }
      | { ok: false; code?: string; error?: string };
    if (!res.ok || !json.ok || !json.url) {
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Google Sign-In is currently unavailable.',
      };
    }
    launchUrl = json.startUrl || json.url;
  } catch {
    return { ok: false, error: 'Unable to connect to server for Google verification.' };
  }

  const width = 520;
  const height = 640;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
  const popup = window.open(
    launchUrl,
    'last_donkey_google_delete_verify',
    `width=${width},height=${height},left=${left},top=${top},popup=yes,noopener=no`
  );

  if (!popup) {
    return {
      ok: false,
      error: 'Popup was blocked by your browser. Please allow popups for this site and try again.',
    };
  }

  const popupResult = await new Promise<
    { ok: true } | { ok: false; cancelled?: boolean; error: string }
  >((resolve) => {
    let settled = false;
    const finish = (outcome: { ok: true } | { ok: false; cancelled?: boolean; error: string }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      window.clearInterval(pollTimer);
      window.clearTimeout(timeoutTimer);
      resolve(outcome);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source && event.source !== popup) return;
      const data = event.data as { type?: unknown; error?: unknown } | null;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        finish({ ok: true });
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        finish({
          ok: false,
          error:
            typeof data.error === 'string' && data.error.trim()
              ? data.error
              : 'Google verification could not be completed.',
        });
      }
    };

    const pollTimer = window.setInterval(() => {
      if (popup.closed) {
        finish({ ok: false, cancelled: true, error: 'Google verification was cancelled.' });
      }
    }, 400);

    const timeoutTimer = window.setTimeout(() => {
      try {
        if (!popup.closed) popup.close();
      } catch {
        // ignore close errors
      }
      finish({ ok: false, error: 'Google verification timed out. Please try again.' });
    }, 3 * 60_000);

    window.addEventListener('message', onMessage);
  });

  if (!popupResult.ok) {
    return popupResult;
  }

  try {
    const exchangeRes = await fetch('/api/auth/google/exchange', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
    });
    const json = (await exchangeRes.json()) as
      | { ok: true; account: AuthenticatedAccountDetails; sessionToken: string }
      | { ok: false; code?: string; error?: string };
    if (!exchangeRes.ok || !json.ok) {
      return {
        ok: false,
        code: !json.ok ? json.code : undefined,
        error: (!json.ok && json.error) || 'Could not finalize Google ownership verification.',
      };
    }
    return { ok: true, account: json.account, sessionToken: json.sessionToken };
  } catch {
    return { ok: false, error: 'Unable to complete Google verification with server.' };
  }
}

export async function deleteAccountWithSessionToken(params: {
  sessionToken: string;
  playerId?: string;
  password?: string;
}): Promise<{ ok: true; deletedAt?: number } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/auth/account', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.sessionToken}`,
      },
      cache: 'no-store',
      body: JSON.stringify({
        ...(params.password ? { password: params.password } : {}),
      }),
    });
    const json = (await res.json()) as
      | { ok: true; deletedAt?: number }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Could not delete account.' };
    }
    const stored = readStoredProfileCredentials();
    if (params.playerId && stored?.playerId === params.playerId) {
      writeStoredProfileCredentials(null);
    }
    return { ok: true, deletedAt: json.deletedAt };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function revokeVerificationSessionToken(sessionToken: string): Promise<void> {
  try {
    await fetch('/api/auth/signout', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sessionToken}`,
      },
      cache: 'no-store',
    });
  } catch {
    // ignore network errors on cleanup signout
  }
}

// =========================================================================
// LEADERBOARD & POST-GAME RANKING SUMMARY CLIENT
// =========================================================================

export async function fetchLeaderboard(params: {
  playerCount: RankedPlayerCount;
  period: LeaderboardPeriod;
  page?: number;
  pageSize?: number;
}): Promise<{ ok: true; data: LeaderboardPageResponse } | { ok: false; error: string }> {
  const creds = readStoredProfileCredentials();
    const qs = new URLSearchParams({
    playerCount: String(params.playerCount),
    deckMode: params.playerCount >= 7 ? 'double' : 'single',
    period: params.period,
    page: String(params.page ?? 1),
    pageSize: String(params.pageSize ?? 25),
  });
  try {
    const res = await fetch(`/api/leaderboard?${qs.toString()}`, {
      headers: buildAuthHeader(creds),
      cache: 'no-store',
    });
    const json = (await res.json()) as
      | ({ ok: true } & LeaderboardPageResponse)
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        error: (!json.ok && json.error) || 'Failed to load leaderboard.',
      };
    }
    return {
      ok: true,
      data: {
        playerCount: json.playerCount,
        deckMode: json.deckMode ?? (json.playerCount >= 7 ? 'double' : 'single'),
        period: json.period,
        periodKey: json.periodKey,
        page: json.page,
        pageSize: json.pageSize,
        totalPlayers: json.totalPlayers,
        hasMore: json.hasMore,
        entries: json.entries,
        viewerEntry: json.viewerEntry,
      },
    };
  } catch {
    return { ok: false, error: 'Unable to load leaderboard right now.' };
  }
}

export async function fetchMatchRankingSummary(
  matchId: string
): Promise<{ ok: true; summary: PostGameRankingSummary } | { ok: false; error: string }> {
  const creds = readStoredProfileCredentials();
  if (!creds) {
    return {
      ok: true,
      summary: {
        matchId,
        status: 'guest_ineligible',
        playerCountCategory: null,
        reason: 'Guest players are not eligible for competitive ranking points.',
      },
    };
  }
  try {
    const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/ranking-summary`, {
      headers: buildAuthHeader(creds),
      cache: 'no-store',
    });
    const json = (await res.json()) as
      | { ok: true; summary: PostGameRankingSummary }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        error: (!json.ok && json.error) || 'Could not load ranking summary.',
      };
    }
    return { ok: true, summary: json.summary };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function fetchMatchStatus(
  matchId: string
): Promise<{ ok: true; match: GameHistoryEntry } | { ok: false; error: string }> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Profile not initialized.' };

  try {
    const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}`, {
      headers: buildAuthHeader(creds),
      cache: 'no-store',
    });
    const json = (await res.json()) as
      | { ok: true; match: GameHistoryEntry }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Match status unavailable.' };
    }
    return { ok: true, match: json.match };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function submitPracticeMatch(payload: {
  matchId: string;
  difficulty: DifficultyMode;
  playerCount: number;
  yourSeatPlayerId: string;
  yourDisplayName: string;
  yourAvatarId?: string | null;
  yourFinishOrder: number | null;
  yourIsDonkey: boolean;
  yourRemoved?: boolean;
  donkeySeatPlayerId: string | null;
  donkeyName: string | null;
  endReason: string | null;
  tricksPlayed: number;
  standings: MatchStandingEntry[];
  startedAt?: number;
  completedAt?: number;
}): Promise<boolean> {
  const creds = readStoredProfileCredentials();
  if (!creds) return false;
  try {
    const res = await fetch('/api/matches/practice', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeader(creds),
      },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// =========================================================================
// NOTIFICATIONS & FCM PUSH TOKEN CLIENT
// =========================================================================

export async function fetchNotifications(limit = 50): Promise<
  | { ok: true; notifications: NotificationItem[]; unreadCount: number }
  | { ok: false; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Sign in or create a guest profile to view notifications.' };
  try {
    const res = await fetch(`/api/notifications?limit=${Math.max(1, Math.min(100, limit))}`, {
      headers: buildAuthHeader(creds),
      cache: 'no-store',
    });
    const json = (await res.json()) as
      | { ok: true; notifications: NotificationItem[]; unreadCount: number }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Could not load notifications.' };
    }
    return { ok: true, notifications: json.notifications, unreadCount: json.unreadCount };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function markNotificationRead(notificationId: string): Promise<number | null> {
  const creds = readStoredProfileCredentials();
  if (!creds) return null;
  try {
    const res = await fetch('/api/notifications/read', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeader(creds),
      },
      body: JSON.stringify({ notificationId }),
    });
    const json = (await res.json()) as { ok: boolean; unreadCount?: number };
    return res.ok && json.ok && typeof json.unreadCount === 'number' ? json.unreadCount : null;
  } catch {
    return null;
  }
}

export async function markAllNotificationsRead(): Promise<boolean> {
  const creds = readStoredProfileCredentials();
  if (!creds) return false;
  try {
    const res = await fetch('/api/notifications/read-all', {
      method: 'POST',
      headers: buildAuthHeader(creds),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function registerPushToken(token: string, platform: 'android' | 'web' = 'android'): Promise<boolean> {
  const creds = readStoredProfileCredentials();
  if (!creds || !token.trim()) return false;
  try {
    const res = await fetch('/api/notifications/push-token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeader(creds),
      },
      body: JSON.stringify({ token: token.trim(), platform, enabled: true }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function disablePushToken(token?: string): Promise<boolean> {
  const creds = readStoredProfileCredentials();
  if (!creds) return false;
  try {
    const res = await fetch('/api/notifications/push-token', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeader(creds),
      },
      body: JSON.stringify({ ...(token ? { token } : {}) }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// =========================================================================
// SECURE ADMIN DASHBOARD CLIENT (Enforced server-side via RBAC allowlist)
// =========================================================================

export async function fetchAdminOverview(): Promise<
  { ok: true; overview: AdminOverviewStats } | { ok: false; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/admin/overview', {
      headers: buildAuthHeader(creds),
      cache: 'no-store',
    });
    const json = (await res.json()) as
      | { ok: true; overview: AdminOverviewStats }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Admin access denied.' };
    }
    return { ok: true, overview: json.overview };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function fetchAdminPlayers(params: {
  search?: string;
  accountType?: AdminPlayerAccountFilter;
  activeWindow?: AdminActiveWindowFilter;
  sortBy?: AdminPlayerSortField;
  sortDir?: AdminSortDirection;
  limit?: number;
  offset?: number;
} = {}): Promise<
  { ok: true; players: AdminPlayerRow[]; total: number; limit: number; offset: number }
  | { ok: false; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Authentication required.' };
  try {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.accountType && params.accountType !== 'all') qs.set('accountType', params.accountType);
    if (params.activeWindow && params.activeWindow !== 'all') qs.set('activeWindow', params.activeWindow);
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    if (params.sortDir) qs.set('sortDir', params.sortDir);
    if (typeof params.limit === 'number') qs.set('limit', String(params.limit));
    if (typeof params.offset === 'number') qs.set('offset', String(params.offset));
    const res = await fetch(`/api/admin/players?${qs.toString()}`, {
      headers: buildAuthHeader(creds),
      cache: 'no-store',
    });
    const json = (await res.json()) as
      | { ok: true; players: AdminPlayerRow[]; total: number; limit?: number; offset?: number }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Admin access denied.' };
    }
    return {
      ok: true,
      players: json.players,
      total: json.total,
      limit: json.limit ?? params.limit ?? 50,
      offset: json.offset ?? params.offset ?? 0,
    };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function fetchAdminMatches(params: {
  search?: string;
  mode?: string;
  status?: string;
  difficulty?: string;
  sortBy?: AdminMatchSortField;
  sortDir?: AdminSortDirection;
  limit?: number;
  offset?: number;
} = {}): Promise<
  { ok: true; matches: AdminMatchRow[]; total: number; limit: number; offset: number }
  | { ok: false; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Authentication required.' };
  try {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.mode && params.mode !== 'all') qs.set('mode', params.mode);
    if (params.status && params.status !== 'all') qs.set('status', params.status);
    if (params.difficulty && params.difficulty !== 'all') qs.set('difficulty', params.difficulty);
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    if (params.sortDir) qs.set('sortDir', params.sortDir);
    if (typeof params.limit === 'number') qs.set('limit', String(params.limit));
    if (typeof params.offset === 'number') qs.set('offset', String(params.offset));
    const res = await fetch(`/api/admin/matches?${qs.toString()}`, {
      headers: buildAuthHeader(creds),
      cache: 'no-store',
    });
    const json = (await res.json()) as
      | { ok: true; matches: AdminMatchRow[]; total: number; limit?: number; offset?: number }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Admin access denied.' };
    }
    return {
      ok: true,
      matches: json.matches,
      total: json.total,
      limit: json.limit ?? params.limit ?? 25,
      offset: json.offset ?? params.offset ?? 0,
    };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function fetchAdminPushDevices(params: {
  search?: string;
  status?: AdminPushStatusFilter;
  platform?: AdminPushPlatformFilter;
  sortBy?: AdminPushSortField;
  sortDir?: AdminSortDirection;
  limit?: number;
  offset?: number;
} = {}): Promise<
  {
    ok: true;
    devices: AdminPushDeviceRow[];
    total: number;
    enabledCount: number;
    disabledCount: number;
    limit: number;
    offset: number;
  }
  | { ok: false; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Authentication required.' };
  try {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.status) qs.set('status', params.status);
    if (params.platform && params.platform !== 'all') qs.set('platform', params.platform);
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    if (params.sortDir) qs.set('sortDir', params.sortDir);
    if (typeof params.limit === 'number') qs.set('limit', String(params.limit));
    if (typeof params.offset === 'number') qs.set('offset', String(params.offset));
    const res = await fetch(`/api/admin/push-devices?${qs.toString()}`, {
      headers: buildAuthHeader(creds),
      cache: 'no-store',
    });
    const json = (await res.json()) as
      | {
          ok: true;
          devices: AdminPushDeviceRow[];
          total: number;
          enabledCount: number;
          disabledCount: number;
          limit?: number;
          offset?: number;
        }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Admin access denied.' };
    }
    return {
      ok: true,
      devices: json.devices,
      total: json.total,
      enabledCount: json.enabledCount,
      disabledCount: json.disabledCount,
      limit: json.limit ?? params.limit ?? 25,
      offset: json.offset ?? params.offset ?? 0,
    };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function fetchAdminNotifications(params: {
  search?: string;
  scope?: AdminNotificationScopeFilter;
  category?: string;
  pushStatus?: AdminNotificationPushFilter;
  sortBy?: AdminNotificationSortField;
  sortDir?: AdminSortDirection;
  limit?: number;
  offset?: number;
} = {}): Promise<
  {
    ok: true;
    notifications: AdminNotificationHistoryRow[];
    total: number;
    limit: number;
    offset: number;
    deliveryReceiptNotice: string;
  }
  | { ok: false; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Authentication required.' };
  try {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.scope && params.scope !== 'all') qs.set('scope', params.scope);
    if (params.category && params.category !== 'all') qs.set('category', params.category);
    if (params.pushStatus && params.pushStatus !== 'all') qs.set('pushStatus', params.pushStatus);
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    if (params.sortDir) qs.set('sortDir', params.sortDir);
    if (typeof params.limit === 'number') qs.set('limit', String(params.limit));
    if (typeof params.offset === 'number') qs.set('offset', String(params.offset));
    const res = await fetch(`/api/admin/notifications?${qs.toString()}`, {
      headers: buildAuthHeader(creds),
      cache: 'no-store',
    });
    const json = (await res.json()) as
      | {
          ok: true;
          notifications: AdminNotificationHistoryRow[];
          total: number;
          limit?: number;
          offset?: number;
          deliveryReceiptNotice?: string;
        }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Admin access denied.' };
    }
    return {
      ok: true,
      notifications: json.notifications,
      total: json.total,
      limit: json.limit ?? params.limit ?? 25,
      offset: json.offset ?? params.offset ?? 0,
      deliveryReceiptNotice: json.deliveryReceiptNotice ?? '',
    };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function sendAdminNotification(payload: {
  recipientPlayerId?: string | null;
  title: string;
  body: string;
  category?: string;
  actionUrl?: string | null;
  sendPush?: boolean;
}): Promise<
  { ok: true; notification: NotificationItem; push: PushDispatchSummary }
  | { ok: false; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/admin/notifications/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeader(creds),
      },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as
      | { ok: true; notification: NotificationItem; push: PushDispatchSummary }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Failed to send notification.' };
    }
    return { ok: true, notification: json.notification, push: json.push };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export interface AvatarReportItem {
  id: string;
  reportedPlayerId: string;
  reportedNickname: string;
  reportedAvatarId: string;
  reportedCustomAvatarUrl: string | null;
  reporterPlayerId: string;
  reporterNickname: string;
  reason: string;
  status: 'open' | 'removed' | 'dismissed';
  createdAt: number;
  resolvedAt: number | null;
  resolvedByPlayerId: string | null;
}

export async function deleteMyCustomAvatar(): Promise<
  { ok: true; profile: PlayerProfileSummary } | { ok: false; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/profile/me/avatar', {
      method: 'DELETE',
      headers: buildAuthHeader(creds),
    });
    const json = (await res.json()) as
      | { ok: true; profile: PlayerProfileSummary }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Could not remove photo.' };
    }
    return { ok: true, profile: json.profile };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function reportPlayerAvatar(
  reportedPlayerId: string,
  reason: string
): Promise<{ ok: true; reportId: string } | { ok: false; error: string }> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Please wait for your profile to load before reporting.' };
  try {
    const res = await fetch(`/api/avatars/${encodeURIComponent(reportedPlayerId)}/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeader(creds),
      },
      body: JSON.stringify({ reason }),
    });
    const json = (await res.json()) as
      | { ok: true; reportId: string }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Could not submit report.' };
    }
    return { ok: true, reportId: json.reportId };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function fetchAdminAvatarReports(
  status: 'open' | 'removed' | 'dismissed' | 'all' = 'open'
): Promise<{ ok: true; reports: AvatarReportItem[] } | { ok: false; error: string }> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch(`/api/admin/avatar-reports?status=${encodeURIComponent(status)}`, {
      headers: buildAuthHeader(creds),
      cache: 'no-store',
    });
    const json = (await res.json()) as
      | { ok: true; reports: AvatarReportItem[] }
      | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Admin access denied.' };
    }
    return { ok: true, reports: json.reports };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function adminRemovePlayerAvatar(
  targetPlayerId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch(`/api/admin/avatars/${encodeURIComponent(targetPlayerId)}/remove`, {
      method: 'POST',
      headers: buildAuthHeader(creds),
    });
    const json = (await res.json()) as { ok: true } | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Could not remove photo.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function adminDismissAvatarReport(
  reportId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const creds = readStoredProfileCredentials();
  if (!creds) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch(
      `/api/admin/avatar-reports/${encodeURIComponent(reportId)}/dismiss`,
      {
        method: 'POST',
        headers: buildAuthHeader(creds),
      }
    );
    const json = (await res.json()) as { ok: true } | { ok: false; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: (!json.ok && json.error) || 'Could not dismiss report.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}
