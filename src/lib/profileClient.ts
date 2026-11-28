import type { DifficultyMode } from '../engine';
import type {
  GameHistoryEntry,
  MatchStandingEntry,
  PlayerProfileSummary,
  ProfileWithHistory,
} from '../server/profileStore';

const PROFILE_STORAGE_KEY = 'last_donkey_profile_v1';

export interface StoredProfileCredentials {
  playerId: string;
  profileSecret: string;
  recoveryCode?: string;
}

export function readStoredProfileCredentials(): StoredProfileCredentials | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredProfileCredentials>;
    if (
      typeof parsed.playerId === 'string' &&
      parsed.playerId.trim().length > 0 &&
      typeof parsed.profileSecret === 'string' &&
      parsed.profileSecret.trim().length > 0
    ) {
      return {
        playerId: parsed.playerId.trim(),
        profileSecret: parsed.profileSecret.trim(),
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
  profilePlayerId: string;
  profileSecret: string;
} | null {
  const stored = readStoredProfileCredentials();
  if (!stored) return null;
  return {
    profilePlayerId: stored.playerId,
    profileSecret: stored.profileSecret,
  };
}

function buildAuthHeader(creds: StoredProfileCredentials): Record<string, string> {
  return {
    Authorization: `Bearer ${creds.playerId}:${creds.profileSecret}`,
  };
}

export async function fetchMyProfile(): Promise<
  { ok: true; data: ProfileWithHistory; cachedRecoveryCode?: string } | { ok: false; status: number; error: string }
> {
  const creds = readStoredProfileCredentials();
  if (!creds) {
    return { ok: false, status: 401, error: 'No local guest profile found.' };
  }
  try {
    const res = await fetch('/api/profile/me', {
      headers: buildAuthHeader(creds),
      cache: 'no-store',
    });
    const json = (await res.json()) as
      | ({ ok: true } & ProfileWithHistory)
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
      },
      cachedRecoveryCode: creds.recoveryCode,
    };
  } catch {
    return { ok: false, status: 0, error: 'Unable to reach server.' };
  }
}

export async function ensureGuestProfile(seed: {
  nickname?: string;
  avatarId?: string;
} = {}): Promise<
  { ok: true; data: ProfileWithHistory; recoveryCode?: string } | { ok: false; error: string }
> {
  const existing = readStoredProfileCredentials();
  if (existing) {
    const loaded = await fetchMyProfile();
    if (loaded.ok) {
      return { ok: true, data: loaded.data, recoveryCode: loaded.cachedRecoveryCode };
    }
    // Only recreate if credentials were explicitly rejected (401/404); keep existing on transient network errors
    if (loaded.status !== 401 && loaded.status !== 404) {
      return { ok: false, error: loaded.error };
    }
  }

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
      },
      recoveryCode: json.recoveryCode,
    };
  } catch {
    return { ok: false, error: 'Unable to connect to server.' };
  }
}

export async function updateMyProfile(updates: {
  nickname?: string;
  avatarId?: string;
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
  { ok: true; data: ProfileWithHistory; recoveryCode: string } | { ok: false; error: string }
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
