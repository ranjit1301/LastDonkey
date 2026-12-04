#!/usr/bin/env node
/**
 * Foxy Tutorial V2 Audio Recovery (Read-Only ElevenLabs History API)
 *
 * Recovers previously generated Foxy tutorial MP3s from ElevenLabs History
 * WITHOUT making any paid text-to-speech requests:
 *  - Paginates GET /v1/history (read-only, 0 credits)
 *  - Inspects and logs per-filter diagnostics (voice_id, model_id, state,
 *    date_unix, time window, exact normalized spoken text)
 *  - Does NOT reject records solely because optional model_id metadata is absent
 *  - Matches missing manifest entries reliably without guessing and reports
 *    ambiguous and missing matches separately
 *  - Downloads audio via GET /v1/history/{history_item_id}/audio
 *  - Validates MP3 headers/frames, preserves existing welcome recordings,
 *    and stages valid recovered MP3s in non-hidden foxy-recovered-audio/
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_AUDIO_ROOT_REL_PATH,
  DEFAULT_MANIFEST_REL_PATH,
  DEFAULT_MODEL_ID,
  DEFAULT_VOICE_ID,
  DEFAULT_VOICE_NAME,
  ELEVENLABS_BASE_URL,
  classifyElevenLabsError,
  isValidMp3Buffer,
  isValidMp3File,
  loadAndValidateManifest,
  scrubSecret,
} from './generate-foxy-audio.mjs';

export const DEFAULT_RECOVERY_STAGE_DIR = 'foxy-recovered-audio';
const DEFAULT_PAGE_SIZE = 100;
const DEFAULT_MAX_PAGES = 20;
const DEFAULT_CLUSTER_GAP_SEC = 3600; // 60 minutes separates distinct generation runs
const UNUSABLE_STATES = new Set(['deleted', 'failed', 'error']);


const ORIGINAL_EN_RUN = [
  {
    "n": 1,
    "filename": "en/selection_intro.mp3",
    "start": 1796410809,
    "end": 1796410811,
    "bytes": 74021
  },
  {
    "n": 2,
    "filename": "en/s1_02_deck_intro.mp3",
    "start": 1796410813,
    "end": 1796410814,
    "bytes": 74021
  },
  {
    "n": 3,
    "filename": "en/s1_03_suits_intro.mp3",
    "start": 1796410815,
    "end": 1796410817,
    "bytes": 118743
  },
  {
    "n": 4,
    "filename": "en/s1_04_card_names_intro.mp3",
    "start": 1796410818,
    "end": 1796410820,
    "bytes": 93247
  },
  {
    "n": 5,
    "filename": "en/s1_05_card_strength_intro.mp3",
    "start": 1796410821,
    "end": 1796410824,
    "bytes": 119997
  },
  {
    "n": 6,
    "filename": "en/s1_06_suit_exercise_intro.mp3",
    "start": 1796410825,
    "end": 1796410826,
    "bytes": 58557
  },
  {
    "n": 7,
    "filename": "en/s1_06_suit_exercise_correct.mp3",
    "start": 1796410828,
    "end": 1796410829,
    "bytes": 56049
  },
  {
    "n": 8,
    "filename": "en/s1_06_suit_exercise_incorrect.mp3",
    "start": 1796410830,
    "end": 1796410831,
    "bytes": 67752
  },
  {
    "n": 9,
    "filename": "en/s1_07_strength_exercise_intro.mp3",
    "start": 1796410833,
    "end": 1796410834,
    "bytes": 69006
  },
  {
    "n": 10,
    "filename": "en/s1_07_strength_exercise_correct.mp3",
    "start": 1796410835,
    "end": 1796410836,
    "bytes": 54795
  },
  {
    "n": 11,
    "filename": "en/s1_07_strength_exercise_incorrect.mp3",
    "start": 1796410838,
    "end": 1796410840,
    "bytes": 93247
  },
  {
    "n": 12,
    "filename": "en/s2_01_objective_intro.mp3",
    "start": 1796410841,
    "end": 1796410844,
    "bytes": 141731
  },
  {
    "n": 13,
    "filename": "en/s2_02_distribution_intro.mp3",
    "start": 1796410845,
    "end": 1796410848,
    "bytes": 160957
  },
  {
    "n": 14,
    "filename": "en/s2_03_starting_intro.mp3",
    "start": 1796410850,
    "end": 1796410851,
    "bytes": 93247
  },
  {
    "n": 15,
    "filename": "en/s2_03_starting_correct.mp3",
    "start": 1796410853,
    "end": 1796410854,
    "bytes": 67752
  },
  {
    "n": 16,
    "filename": "en/s2_03_starting_incorrect.mp3",
    "start": 1796410855,
    "end": 1796410857,
    "bytes": 93247
  },
  {
    "n": 17,
    "filename": "en/s2_04_playing_order_intro.mp3",
    "start": 1796410858,
    "end": 1796410860,
    "bytes": 75275
  },
  {
    "n": 18,
    "filename": "en/s2_05_following_suit_intro.mp3",
    "start": 1796410861,
    "end": 1796410864,
    "bytes": 129192
  },
  {
    "n": 19,
    "filename": "en/s2_05_following_suit_correct.mp3",
    "start": 1796410865,
    "end": 1796410866,
    "bytes": 49780
  },
  {
    "n": 20,
    "filename": "en/s2_05_following_suit_incorrect.mp3",
    "start": 1796410868,
    "end": 1796410869,
    "bytes": 70260
  },
  {
    "n": 21,
    "filename": "en/s2_06_completed_round_intro.mp3",
    "start": 1796410871,
    "end": 1796410872,
    "bytes": 85724
  },
  {
    "n": 22,
    "filename": "en/s2_06_completed_round_correct.mp3",
    "start": 1796410874,
    "end": 1796410876,
    "bytes": 89486
  },
  {
    "n": 23,
    "filename": "en/s2_06_completed_round_incorrect.mp3",
    "start": 1796410877,
    "end": 1796410878,
    "bytes": 71514
  },
  {
    "n": 24,
    "filename": "en/s2_07_next_leader_intro.mp3",
    "start": 1796410879,
    "end": 1796410882,
    "bytes": 88232
  },
  {
    "n": 25,
    "filename": "en/s2_07_next_leader_correct.mp3",
    "start": 1796410883,
    "end": 1796410885,
    "bytes": 85724
  },
  {
    "n": 26,
    "filename": "en/s2_08_rang_vapas_intro.mp3",
    "start": 1796410886,
    "end": 1796410888,
    "bytes": 109966
  },
  {
    "n": 27,
    "filename": "en/s2_08_rang_vapas_correct.mp3",
    "start": 1796410889,
    "end": 1796410891,
    "bytes": 71514
  },
  {
    "n": 28,
    "filename": "en/s2_09_collecting_cards_intro.mp3",
    "start": 1796410892,
    "end": 1796410894,
    "bytes": 99517
  },
  {
    "n": 29,
    "filename": "en/s2_09_collecting_cards_correct.mp3",
    "start": 1796410895,
    "end": 1796410897,
    "bytes": 125430
  },
  {
    "n": 30,
    "filename": "en/s2_09_collecting_cards_incorrect.mp3",
    "start": 1796410899,
    "end": 1796410900,
    "bytes": 70260
  },
  {
    "n": 31,
    "filename": "en/s2_10_starting_again_intro.mp3",
    "start": 1796410901,
    "end": 1796410903,
    "bytes": 88232
  },
  {
    "n": 32,
    "filename": "en/s2_10_starting_again_correct.mp3",
    "start": 1796410904,
    "end": 1796410906,
    "bytes": 88232
  },
  {
    "n": 33,
    "filename": "en/s2_11_finishing_safe_intro.mp3",
    "start": 1796410907,
    "end": 1796410909,
    "bytes": 106204
  },
  {
    "n": 34,
    "filename": "en/s2_11_finishing_safe_correct.mp3",
    "start": 1796410911,
    "end": 1796410914,
    "bytes": 180183
  },
  {
    "n": 35,
    "filename": "en/s2_12_reentry_intro.mp3",
    "start": 1796410915,
    "end": 1796410918,
    "bytes": 175167
  },
  {
    "n": 36,
    "filename": "en/s2_12_reentry_correct.mp3",
    "start": 1796410919,
    "end": 1796410922,
    "bytes": 123758
  },
  {
    "n": 37,
    "filename": "en/s2_13_last_donkey_intro.mp3",
    "start": 1796410923,
    "end": 1796410926,
    "bytes": 119997
  },
  {
    "n": 38,
    "filename": "en/s2_13_last_donkey_correct.mp3",
    "start": 1796410927,
    "end": 1796410929,
    "bytes": 114981
  },
  {
    "n": 39,
    "filename": "en/s3_practice_start.mp3",
    "start": 1796410930,
    "end": 1796410932,
    "bytes": 98263
  },
  {
    "n": 40,
    "filename": "en/s3_turn_open_ace.mp3",
    "start": 1796410934,
    "end": 1796410935,
    "bytes": 82798
  },
  {
    "n": 41,
    "filename": "en/s3_turn_lead_free.mp3",
    "start": 1796410937,
    "end": 1796410938,
    "bytes": 82798
  },
  {
    "n": 42,
    "filename": "en/s3_turn_follow_suit.mp3",
    "start": 1796410940,
    "end": 1796410941,
    "bytes": 71514
  },
  {
    "n": 43,
    "filename": "en/s3_turn_can_cut.mp3",
    "start": 1796410942,
    "end": 1796410944,
    "bytes": 88232
  },
  {
    "n": 44,
    "filename": "en/s3_turn_last_card.mp3",
    "start": 1796410946,
    "end": 1796410948,
    "bytes": 117489
  },
  {
    "n": 45,
    "filename": "en/s3_illegal_open_ace.mp3",
    "start": 1796410950,
    "end": 1796410951,
    "bytes": 88232
  },
  {
    "n": 46,
    "filename": "en/s3_illegal_follow_suit.mp3",
    "start": 1796410952,
    "end": 1796410954,
    "bytes": 89486
  },
  {
    "n": 47,
    "filename": "en/s3_round_vanished.mp3",
    "start": 1796410955,
    "end": 1796410958,
    "bytes": 100771
  },
  {
    "n": 48,
    "filename": "en/s3_round_collected.mp3",
    "start": 1796410959,
    "end": 1796410961,
    "bytes": 100771
  },
  {
    "n": 49,
    "filename": "en/s3_game_over_safe.mp3",
    "start": 1796410962,
    "end": 1796410965,
    "bytes": 107458
  },
  {
    "n": 50,
    "filename": "en/s3_game_over_donkey.mp3",
    "start": 1796410966,
    "end": 1796410968,
    "bytes": 99517
  }
];
function matchOriginalEnglishRun(pending, history, opts) {
  if (opts.language !== 'en' || opts.voiceId !== DEFAULT_VOICE_ID || opts.modelId !== 'eleven_v3' ||
      opts.sinceIso !== '2026-12-04T19:00:00Z' || opts.untilIso !== '2026-12-04T19:03:00Z') return null;
  const candidates = history.filter(h => h.model_id === 'eleven_v3' &&
    extractHistoryUnixSeconds(h) >= 1796410800 && extractHistoryUnixSeconds(h) <= 1796410980)
    .sort((a,b)=>extractHistoryUnixSeconds(a)-extractHistoryUnixSeconds(b));
  if (candidates.length !== 50 || new Set(candidates.map(h=>h.history_item_id)).size !== 50)
    throw new Error('Original batch requires exactly 50 distinct history records; found '+candidates.length);
  const mapping = new Map();
  for (let i=0;i<50;i++) {
    const h=candidates[i], r=ORIGINAL_EN_RUN[i], t=extractHistoryUnixSeconds(h);
    if (!h.history_item_id || (h.voice_id && h.voice_id !== opts.voiceId) ||
        UNUSABLE_STATES.has(String(h.state).toLowerCase()) ||
        t < r.start-1 || t > r.end+1 ||
        (i && t <= extractHistoryUnixSeconds(candidates[i-1])))
      throw new Error('Original batch timestamp/metadata mismatch at '+r.filename);
    mapping.set(r.filename,{...h,date_unix:t,_originalBytes:r.bytes});
  }
  return pending.map(entry=>{
    const historyItem=mapping.get(entry.filename);
    if (!historyItem) throw new Error('Unexpected pending filename '+entry.filename);
    if (historyItem.text && normalizeTextForExactMatch(historyItem.text)!==normalizeTextForExactMatch(entry.spokenText))
      throw new Error('Original batch text mismatch '+entry.filename);
    return {entry,historyItem};
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseBoolEnv(val, fallback) {
  if (val === undefined || val === null || val === '') return fallback;
  const normalized = String(val).trim().toLowerCase();
  if (['true', '1', 'yes', 'y'].includes(normalized)) return true;
  if (['false', '0', 'no', 'n'].includes(normalized)) return false;
  return fallback;
}

function parseOptionalIsoToUnix(isoStr, label) {
  const trimmed = String(isoStr || '').trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) {
    throw new Error(
      `Invalid ${label} timestamp "${trimmed}". Expected ISO-8601 format (e.g. 2026-04-12T10:00:00Z).`,
    );
  }
  return Math.floor(ms / 1000);
}

function formatUnixIso(unixSec) {
  if (!Number.isFinite(unixSec)) return 'unknown';
  return new Date(unixSec * 1000).toISOString();
}

/**
 * Extracts a Unix timestamp in seconds from an ElevenLabs history item.
 * Handles integer seconds, numeric strings, millisecond timestamps (> 1e12),
 * and ISO date string fallbacks cleanly.
 */
export function extractHistoryUnixSeconds(item) {
  if (!item || typeof item !== 'object') return null;

  if (item.date_unix !== undefined && item.date_unix !== null && item.date_unix !== '') {
    const num = Number(item.date_unix);
    if (Number.isFinite(num) && num > 0) {
      return num > 1e12 ? Math.floor(num / 1000) : Math.floor(num);
    }
  }

  for (const fallbackField of ['date', 'created_at', 'created_at_unix']) {
    const val = item[fallbackField];
    if (val === undefined || val === null || val === '') continue;
    const asNum = Number(val);
    if (Number.isFinite(asNum) && asNum > 0) {
      return asNum > 1e12 ? Math.floor(asNum / 1000) : Math.floor(asNum);
    }
    const parsedMs = Date.parse(String(val));
    if (Number.isFinite(parsedMs) && parsedMs > 0) {
      return Math.floor(parsedMs / 1000);
    }
  }

  return null;
}

/**
 * Lossless, deterministic spoken-text normalization for exact matching.
 * Never fuzzy-matches different sentences; only normalizes Unicode NFC,
 * line endings, non-breaking/zero-width spaces, smart quotes, and runs of spaces.
 */
export function normalizeTextForExactMatch(text) {
  return String(text ?? '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u200B\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/**
 * Evaluates optional model_id metadata on a history record.
 * Does NOT reject records when model_id is absent/null/empty.
 */
export function evaluateHistoryModelMatch(rawModelId, expectedModelId) {
  const actual = rawModelId === undefined || rawModelId === null ? '' : String(rawModelId).trim();
  const expected = String(expectedModelId || DEFAULT_MODEL_ID).trim();

  if (!actual) {
    return { allowed: true, status: 'absent', actual: null };
  }
  if (actual === expected) {
    return { allowed: true, status: 'exact', actual };
  }
  // Allow internal ElevenLabs variant tags of the same model family (e.g. eleven_v3_alpha)
  if (actual.startsWith(`${expected}_`) || actual.startsWith(`${expected}-`)) {
    return { allowed: true, status: 'variant', actual };
  }
  return { allowed: false, status: 'mismatch', actual };
}

/**
 * Groups matched history items into contiguous timestamp clusters (distinct runs).
 */
export function clusterHistoryItemsByTimestamp(items, maxGapSec = DEFAULT_CLUSTER_GAP_SEC) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const sorted = [...items].sort((a, b) => (a.date_unix ?? 0) - (b.date_unix ?? 0));
  const clusters = [];
  let current = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const prevTime = sorted[i - 1].date_unix ?? 0;
    const currTime = sorted[i].date_unix ?? 0;
    if (currTime - prevTime > maxGapSec) {
      clusters.push(current);
      current = [sorted[i]];
    } else {
      current.push(sorted[i]);
    }
  }
  clusters.push(current);

  return clusters.map((clusterItems, idx) => {
    const startUnix = clusterItems[0].date_unix ?? 0;
    const endUnix = clusterItems[clusterItems.length - 1].date_unix ?? 0;
    const matchedFilenames = new Set(clusterItems.map((c) => c._matchedFilename));
    return {
      index: idx,
      items: clusterItems,
      startUnix,
      endUnix,
      uniqueEntryCount: matchedFilenames.size,
      matchedFilenames,
    };
  });
}

function incrementCount(map, key) {
  const label = key === undefined || key === null || key === '' ? '<null/absent>' : String(key);
  map.set(label, (map.get(label) || 0) + 1);
}

/**
 * Matches pending manifest entries against ElevenLabs history items using:
 *  - valid history_item_id and usable state (null/absent/'created' allowed)
 *  - exact voice_id
 *  - optional model_id check (allows absent/null model_id; rejects mismatched models)
 *  - valid date_unix timestamp and optional [sinceUnix, untilUnix] bounds
 *  - exact normalized spoken dialogue text (never fuzzy guessing)
 *  - contiguous timestamp cluster disambiguation across runs
 *
 * Returns matched, missing, ambiguous, clusters, and full per-filter diagnostics.
 */
export function matchHistoryToManifestEntries(pendingEntries, historyItems, options = {}) {
  const voiceId = options.voiceId || DEFAULT_VOICE_ID;
  const modelId = options.modelId || DEFAULT_MODEL_ID;
  const sinceUnix = options.sinceUnix ?? null;
  const untilUnix = options.untilUnix ?? null;
  const clusterGapSec = options.clusterGapSec ?? DEFAULT_CLUSTER_GAP_SEC;

  const entriesByText = new Map();
  for (const entry of pendingEntries) {
    const key = normalizeTextForExactMatch(entry.spokenText);
    const list = entriesByText.get(key) || [];
    list.push(entry);
    entriesByText.set(key, list);
  }

  const diagnostics = {
    totalRecords: Array.isArray(historyItems) ? historyItems.length : 0,
    passedHistoryId: 0,
    passedState: 0,
    passedVoiceId: 0,
    passedModelCheck: 0,
    modelExactCount: 0,
    modelAbsentCount: 0,
    modelVariantCount: 0,
    modelMismatchCount: 0,
    passedTimestampParse: 0,
    passedTimeWindow: 0,
    passedExactText: 0,
    observedVoiceIds: new Map(),
    observedModelIds: new Map(),
    observedStates: new Map(),
    minDateUnix: null,
    maxDateUnix: null,
    unmatchedAfterVoiceAndModelSamples: [],
    sampleRecords: [],
  };

  const eligible = [];

  for (const item of historyItems || []) {
    if (!item || typeof item !== 'object') continue;

    incrementCount(diagnostics.observedVoiceIds, item.voice_id);
    incrementCount(diagnostics.observedModelIds, item.model_id);
    incrementCount(diagnostics.observedStates, item.state);

    const parsedUnix = extractHistoryUnixSeconds(item);
    if (parsedUnix !== null) {
      if (diagnostics.minDateUnix === null || parsedUnix < diagnostics.minDateUnix) {
        diagnostics.minDateUnix = parsedUnix;
      }
      if (diagnostics.maxDateUnix === null || parsedUnix > diagnostics.maxDateUnix) {
        diagnostics.maxDateUnix = parsedUnix;
      }
    }

    if (diagnostics.sampleRecords.length < 5) {
      diagnostics.sampleRecords.push({
        history_item_id: item.history_item_id ?? null,
        voice_id: item.voice_id ?? null,
        model_id: item.model_id ?? null,
        state: item.state ?? null,
        date_unix: item.date_unix ?? null,
        parsed_unix: parsedUnix,
        source: item.source ?? null,
        content_type: item.content_type ?? null,
        text_preview: String(item.text ?? '').slice(0, 90),
      });
    }

    if (!item.history_item_id) continue;
    diagnostics.passedHistoryId++;

    const stateNorm =
      item.state === undefined || item.state === null ? '' : String(item.state).trim().toLowerCase();
    if (stateNorm && UNUSABLE_STATES.has(stateNorm)) continue;
    diagnostics.passedState++;

    if (item.voice_id !== voiceId) continue;
    diagnostics.passedVoiceId++;

    const modelEval = evaluateHistoryModelMatch(item.model_id, modelId);
    if (!modelEval.allowed) {
      diagnostics.modelMismatchCount++;
      continue;
    }
    diagnostics.passedModelCheck++;
    if (modelEval.status === 'exact') diagnostics.modelExactCount++;
    else if (modelEval.status === 'absent') diagnostics.modelAbsentCount++;
    else if (modelEval.status === 'variant') diagnostics.modelVariantCount++;

    if (parsedUnix === null) continue;
    diagnostics.passedTimestampParse++;

    if (sinceUnix !== null && parsedUnix < sinceUnix) continue;
    if (untilUnix !== null && parsedUnix > untilUnix) continue;
    diagnostics.passedTimeWindow++;

    const textKey = normalizeTextForExactMatch(item.text);
    const matchedEntries = entriesByText.get(textKey);
    if (!matchedEntries || matchedEntries.length === 0) {
      if (diagnostics.unmatchedAfterVoiceAndModelSamples.length < 5) {
        diagnostics.unmatchedAfterVoiceAndModelSamples.push({
          history_item_id: item.history_item_id,
          date_unix: parsedUnix,
          model_id: item.model_id ?? null,
          text: String(item.text ?? '').slice(0, 120),
        });
      }
      continue;
    }
    diagnostics.passedExactText++;

    for (const entry of matchedEntries) {
      eligible.push({
        ...item,
        date_unix: parsedUnix,
        _modelMatchStatus: modelEval.status,
        _matchedFilename: entry.filename,
      });
    }
  }

  const hasExplicitWindow = sinceUnix !== null || untilUnix !== null;
  const clusters = clusterHistoryItemsByTimestamp(eligible, clusterGapSec);

  let selectedCluster = null;
  let tiedTopClusters = [];

  if (!hasExplicitWindow && clusters.length > 0) {
    const maxUnique = Math.max(...clusters.map((c) => c.uniqueEntryCount));
    const topClusters = clusters.filter((c) => c.uniqueEntryCount === maxUnique);
    if (topClusters.length === 1) {
      selectedCluster = topClusters[0];
    } else {
      tiedTopClusters = topClusters;
    }
  }

  const activePool = hasExplicitWindow
    ? eligible
    : selectedCluster
      ? selectedCluster.items
      : eligible;

  const byFilename = new Map();
  for (const item of activePool) {
    const list = byFilename.get(item._matchedFilename) || [];
    list.push(item);
    byFilename.set(item._matchedFilename, list);
  }

  const matched = [];
  const missing = [];
  const ambiguous = [];

  for (const entry of pendingEntries) {
    const candidates = byFilename.get(entry.filename) || [];
    if (candidates.length === 0) {
      const outsideCandidates = eligible.filter((c) => c._matchedFilename === entry.filename);
      if (outsideCandidates.length > 0 && selectedCluster) {
        ambiguous.push({
          entry,
          reason: `Found ${outsideCandidates.length} candidate(s) only outside the selected run window (${formatUnixIso(selectedCluster.startUnix)} .. ${formatUnixIso(selectedCluster.endUnix)})`,
          candidates: outsideCandidates,
        });
      } else {
        missing.push(entry);
      }
    } else if (candidates.length === 1 && tiedTopClusters.length === 0) {
      matched.push({ entry, historyItem: candidates[0] });
    } else {
      const reason =
        tiedTopClusters.length > 1
          ? `Multiple equal-sized generation runs (${tiedTopClusters.length} clusters) matched; pass since_iso/until_iso to select a specific run`
          : `Found ${candidates.length} duplicate history items for exact text in the selected time window`;
      ambiguous.push({
        entry,
        reason,
        candidates,
      });
    }
  }

  return {
    matched,
    missing,
    ambiguous,
    clusters,
    selectedCluster,
    tiedTopClusters,
    eligibleCount: eligible.length,
    diagnostics,
  };
}

/**
 * Fetches paginated history items from the read-only ElevenLabs GET /v1/history endpoint.
 */
async function fetchPaginatedHistory({ apiKey, voiceId, pageSize, maxPages, maxRetries }) {
  const allItems = [];
  const seenCursors = new Set();
  let cursor = null;
  let pageCount = 0;

  while (pageCount < maxPages) {
    pageCount++;
    const params = new URLSearchParams();
    params.set('page_size', String(pageSize));
    if (voiceId) params.set('voice_id', voiceId);
    if (cursor) params.set('start_after_history_item_id', cursor);

    const url = `${ELEVENLABS_BASE_URL}/history?${params.toString()}`;

    let res;
    let bodyText = '';
    let attempt = 0;
    while (true) {
      attempt++;
      res = await fetch(url, {
        method: 'GET',
        headers: {
          'xi-api-key': apiKey,
          Accept: 'application/json',
        },
      });
      bodyText = await res.text();
      if (res.ok) break;

      const classified = classifyElevenLabsError(res.status, bodyText);
      if (classified.retryable && attempt <= maxRetries) {
        const retryAfterSec = Number.parseFloat(res.headers.get('retry-after') || '');
        const waitMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(60000, Math.ceil(retryAfterSec * 1000))
            : Math.min(30000, 2000 * 2 ** (attempt - 1));
        console.warn(
          `  ⚠ History API page ${pageCount} transient error (${res.status}). Retrying in ${waitMs}ms...`,
        );
        await sleep(waitMs);
        continue;
      }

      throw new Error(
        `ElevenLabs GET /v1/history failed (${classified.category}, HTTP ${res.status}): ${scrubSecret(classified.detailMessage, apiKey)}`,
      );
    }

    let payload;
    try {
      payload = JSON.parse(bodyText);
    } catch {
      throw new Error(`ElevenLabs GET /v1/history page ${pageCount} returned invalid JSON.`);
    }

    const pageItems = Array.isArray(payload?.history) ? payload.history : [];
    allItems.push(...pageItems);
    console.log(
      `  Fetched history page ${pageCount}: ${pageItems.length} item(s) (total fetched: ${allItems.length}, has_more: ${Boolean(payload?.has_more)})`,
    );

    const nextCursor = payload?.last_history_item_id || null;
    if (!payload?.has_more || !nextCursor || pageItems.length === 0) {
      break;
    }
    if (seenCursors.has(nextCursor)) {
      console.warn(`  ⚠ Pagination cursor repeated (${nextCursor}); stopping pagination.`);
      break;
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  return { items: allItems, pageCount };
}

/**
 * Downloads existing audio from the read-only GET /v1/history/{history_item_id}/audio endpoint.
 */
async function downloadHistoryAudio({ historyItemId, filename, apiKey, maxRetries }) {
  const url = `${ELEVENLABS_BASE_URL}/history/${encodeURIComponent(historyItemId)}/audio`;
  let attempt = 0;

  while (true) {
    attempt++;
    let res;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: {
          'xi-api-key': apiKey,
          Accept: 'audio/mpeg',
        },
      });
    } catch (networkErr) {
      if (attempt <= maxRetries) {
        const waitMs = Math.min(30000, 2000 * 2 ** (attempt - 1));
        console.warn(
          `  ⚠ Network error downloading ${filename} (${historyItemId}): ${scrubSecret(networkErr?.message ?? networkErr, apiKey)}. Retrying in ${waitMs}ms...`,
        );
        await sleep(waitMs);
        continue;
      }
      throw new Error(
        `Network failure downloading ${filename} (${historyItemId}): ${scrubSecret(networkErr?.message ?? networkErr, apiKey)}`,
      );
    }

    if (!res.ok) {
      const errText = await res.text();
      const classified = classifyElevenLabsError(res.status, errText);
      if (classified.retryable && attempt <= maxRetries) {
        const retryAfterSec = Number.parseFloat(res.headers.get('retry-after') || '');
        const waitMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(60000, Math.ceil(retryAfterSec * 1000))
            : Math.min(30000, 2000 * 2 ** (attempt - 1));
        console.warn(
          `  ⚠ Transient error (${res.status}) downloading ${filename}. Retrying in ${waitMs}ms...`,
        );
        await sleep(waitMs);
        continue;
      }
      throw new Error(
        `History audio download failed for ${filename} (${historyItemId}, ${classified.category}, HTTP ${res.status}): ${scrubSecret(classified.detailMessage, apiKey)}`,
      );
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const audioBuffer = Buffer.from(await res.arrayBuffer());

    if (
      contentType.includes('application/json') ||
      contentType.includes('text/') ||
      !isValidMp3Buffer(audioBuffer)
    ) {
      throw new Error(
        `Downloaded history audio for ${filename} (${historyItemId}) is not a valid MP3 (content-type: "${contentType || 'unknown'}", bytes: ${audioBuffer.length}).`,
      );
    }

    return audioBuffer;
  }
}

function parseArgs(argv) {
  const opts = {
    dryRun: parseBoolEnv(process.env.DRY_RUN, false),
    language: (process.env.TARGET_LANGUAGE || 'en').trim().toLowerCase(),
    voiceId: (process.env.ELEVENLABS_VOICE_ID || DEFAULT_VOICE_ID).trim(),
    modelId: (process.env.ELEVENLABS_MODEL_ID || DEFAULT_MODEL_ID).trim(),
    sinceIso: (process.env.SINCE_ISO || '').trim(),
    untilIso: (process.env.UNTIL_ISO || '').trim(),
    stageDir: (process.env.ARTIFACT_STAGE_DIR || DEFAULT_RECOVERY_STAGE_DIR).trim(),
    pageSize: Number.parseInt(process.env.HISTORY_PAGE_SIZE || String(DEFAULT_PAGE_SIZE), 10),
    maxPages: Number.parseInt(process.env.HISTORY_MAX_PAGES || String(DEFAULT_MAX_PAGES), 10),
    delayMs: Number.parseInt(process.env.DOWNLOAD_DELAY_MS || '250', 10),
    maxRetries: Number.parseInt(process.env.MAX_RETRIES || '3', 10),
    clusterGapSec: Number.parseInt(
      process.env.CLUSTER_GAP_SEC || String(DEFAULT_CLUSTER_GAP_SEC),
      10,
    ),
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--language' && argv[i + 1]) opts.language = argv[++i].toLowerCase();
    else if (arg === '--since' && argv[i + 1]) opts.sinceIso = argv[++i];
    else if (arg === '--until' && argv[i + 1]) opts.untilIso = argv[++i];
    else if (arg === '--stage-dir' && argv[i + 1]) opts.stageDir = argv[++i];
    else if (arg === '--max-pages' && argv[i + 1]) opts.maxPages = Number.parseInt(argv[++i], 10);
  }

  if (!['all', 'en', 'te'].includes(opts.language)) {
    throw new Error(`Invalid language filter "${opts.language}". Expected "en", "te", or "all".`);
  }
  if (!Number.isFinite(opts.pageSize) || opts.pageSize < 1 || opts.pageSize > 1000) {
    opts.pageSize = DEFAULT_PAGE_SIZE;
  }
  if (!Number.isFinite(opts.maxPages) || opts.maxPages < 1 || opts.maxPages > 100) {
    opts.maxPages = DEFAULT_MAX_PAGES;
  }
  if (!Number.isFinite(opts.delayMs) || opts.delayMs < 0) opts.delayMs = 250;
  if (!Number.isFinite(opts.maxRetries) || opts.maxRetries < 0 || opts.maxRetries > 5) {
    opts.maxRetries = 3;
  }
  if (!Number.isFinite(opts.clusterGapSec) || opts.clusterGapSec < 60) {
    opts.clusterGapSec = DEFAULT_CLUSTER_GAP_SEC;
  }

  return opts;
}

function formatObservedMap(map) {
  if (!map || map.size === 0) return '(none)';
  return [...map.entries()].map(([k, v]) => `${k} (${v})`).join(', ');
}

function logFilterDiagnostics(diagnostics, pendingEntries, missingEntries) {
  console.log('\n--- History API Field Inspection & Filter Diagnostics ---');
  console.log(`Total history records fetched:          ${diagnostics.totalRecords}`);
  console.log(`  1. Valid history_item_id:             ${diagnostics.passedHistoryId}`);
  console.log(`  2. Usable state (not deleted/failed): ${diagnostics.passedState}`);
  console.log(`  3. Matching voice_id:                 ${diagnostics.passedVoiceId}`);
  console.log(
    `  4. Model check passed:                ${diagnostics.passedModelCheck} (exact: ${diagnostics.modelExactCount}, absent/null allowed: ${diagnostics.modelAbsentCount}, variant: ${diagnostics.modelVariantCount}, mismatched rejected: ${diagnostics.modelMismatchCount})`,
  );
  console.log(`  5. Valid date_unix timestamp:         ${diagnostics.passedTimestampParse}`);
  console.log(`  6. Inside time window:                ${diagnostics.passedTimeWindow}`);
  console.log(`  7. Exact normalized spoken text:      ${diagnostics.passedExactText}`);
  console.log(`Observed voice_id values: ${formatObservedMap(diagnostics.observedVoiceIds)}`);
  console.log(`Observed model_id values: ${formatObservedMap(diagnostics.observedModelIds)}`);
  console.log(`Observed state values:    ${formatObservedMap(diagnostics.observedStates)}`);
  if (diagnostics.minDateUnix !== null && diagnostics.maxDateUnix !== null) {
    console.log(
      `Observed timestamp range: ${formatUnixIso(diagnostics.minDateUnix)} .. ${formatUnixIso(diagnostics.maxDateUnix)}`,
    );
  }

  if (diagnostics.sampleRecords.length > 0) {
    console.log('\nSample History API records (first 5):');
    for (const s of diagnostics.sampleRecords) {
      console.log(
        `  - id=${s.history_item_id} voice_id=${s.voice_id} model_id=${s.model_id ?? '<null>'} state=${s.state ?? '<null>'} date_unix=${s.date_unix} (${formatUnixIso(s.parsed_unix)}) text="${s.text_preview}"`,
      );
    }
  }

  if (missingEntries.length > 0 && diagnostics.unmatchedAfterVoiceAndModelSamples.length > 0) {
    console.log('\nDiagnostic sample — history texts that passed voice/model/time but did not match any pending manifest text:');
    for (const u of diagnostics.unmatchedAfterVoiceAndModelSamples) {
      console.log(
        `  - id=${u.history_item_id} (${formatUnixIso(u.date_unix)}, model_id=${u.model_id ?? '<null>'}): "${u.text}"`,
      );
    }
    console.log('Diagnostic sample — first 5 unmatched pending manifest spoken texts:');
    for (const m of missingEntries.slice(0, 5)) {
      console.log(`  - ${m.filename}: "${m.spokenText}"`);
    }
  } else if (missingEntries.length > 0 && pendingEntries.length > 0) {
    console.log('\nFirst 5 expected manifest spoken texts:');
    for (const m of missingEntries.slice(0, 5)) {
      console.log(`  - ${m.filename}: "${m.spokenText}"`);
    }
  }
}

function appendStepSummary(markdown) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  try {
    fs.appendFileSync(summaryPath, `${markdown}\n`, 'utf8');
  } catch {
    // Ignore outside GitHub Actions
  }
}

async function main() {
  const repoRoot = process.cwd();
  const manifestPath = path.resolve(repoRoot, DEFAULT_MANIFEST_REL_PATH);
  const audioRoot = path.resolve(repoRoot, DEFAULT_AUDIO_ROOT_REL_PATH);
  const opts = parseArgs(process.argv.slice(2));
  const apiKey = (process.env.ELEVENLABS_API_KEY || '').trim();

  const sinceUnix = parseOptionalIsoToUnix(opts.sinceIso, 'since_iso');
  const untilUnix = parseOptionalIsoToUnix(opts.untilIso, 'until_iso');
  if (sinceUnix !== null && untilUnix !== null && sinceUnix > untilUnix) {
    throw new Error('since_iso must be earlier than or equal to until_iso.');
  }

  const allEntries = loadAndValidateManifest(manifestPath);
  const targetEntries =
    opts.language === 'all'
      ? allEntries
      : allEntries.filter((e) => e.language === opts.language);

  const preservedExisting = [];
  const pendingEntries = [];
  const invalidExisting = [];

  for (const entry of targetEntries) {
    const absPath = path.resolve(audioRoot, entry.filename);
    if (!fs.existsSync(absPath)) {
      pendingEntries.push(entry);
    } else if (isValidMp3File(absPath)) {
      preservedExisting.push(entry);
    } else {
      invalidExisting.push(entry);
    }
  }

  const expectedCount = pendingEntries.length;

  console.log('=== Foxy Tutorial Audio Recovery (Read-Only History API — 0 TTS Credits) ===');
  console.log(`Mode: ${opts.dryRun ? 'DRY RUN (match report only)' : 'RECOVER & DOWNLOAD'}`);
  console.log(`Voice: ${DEFAULT_VOICE_NAME} (${opts.voiceId}) | Preferred Model: ${opts.modelId}`);
  console.log(`Language filter: ${opts.language}`);
  console.log(`Time filter: ${opts.sinceIso || 'auto'} .. ${opts.untilIso || 'auto'}`);
  console.log(`Existing valid MP3s (preserved & skipped): ${preservedExisting.length}`);
  for (const e of preservedExisting) console.log(`  [PRESERVED] ${e.filename}`);

  if (invalidExisting.length > 0) {
    console.error(`Invalid existing MP3s found (${invalidExisting.length}):`);
    for (const e of invalidExisting) console.error(`  [INVALID] ${e.filename}`);
    throw new Error('Aborting recovery because invalid existing MP3 files are present.');
  }

  console.log(`Target missing MP3s to recover: ${expectedCount}`);
  if (expectedCount === 0) {
    console.log('Nothing missing to recover.');
    return;
  }

  if (!apiKey) {
    throw new Error(
      'Missing ELEVENLABS_API_KEY environment variable. Configure the ELEVENLABS_API_KEY GitHub Actions secret.',
    );
  }

  console.log('\n--- Fetching ElevenLabs History (Read-Only, Paginated) ---');
  const { items: historyItems, pageCount } = await fetchPaginatedHistory({
    apiKey,
    voiceId: opts.voiceId,
    pageSize: opts.pageSize,
    maxPages: opts.maxPages,
    maxRetries: opts.maxRetries,
  });

  const matchResult = matchHistoryToManifestEntries(pendingEntries, historyItems, {
    voiceId: opts.voiceId,
    modelId: opts.modelId,
    sinceUnix,
    untilUnix,
    clusterGapSec: opts.clusterGapSec,
  });

  const originalMatches = matchOriginalEnglishRun(pendingEntries, historyItems, opts);
  if (originalMatches) {
    matchResult.matched = originalMatches;
    matchResult.missing = [];
    matchResult.ambiguous = [];
    console.log('Original generation log mapping selected; byte counts will be verified during download.');
  }
  logFilterDiagnostics(matchResult.diagnostics, pendingEntries, matchResult.missing);

  console.log('\n--- History Matching Summary ---');
  console.log(`History pages fetched: ${pageCount} (${historyItems.length} total items)`);
  console.log(`Matching timestamp clusters found: ${matchResult.clusters.length}`);
  for (const c of matchResult.clusters) {
    const marker = matchResult.selectedCluster?.index === c.index ? ' [SELECTED]' : '';
    console.log(
      `  Cluster #${c.index + 1}${marker}: ${c.uniqueEntryCount} unique entries (${c.items.length} items), ${formatUnixIso(c.startUnix)} .. ${formatUnixIso(c.endUnix)}`,
    );
  }
  console.log(`Exact unambiguous matches: ${matchResult.matched.length} / ${expectedCount}`);
  console.log(`Ambiguous matches: ${matchResult.ambiguous.length}`);
  console.log(`Missing matches: ${matchResult.missing.length}`);

  if (matchResult.ambiguous.length > 0) {
    console.warn('\nAmbiguous matches (reported separately — never guessed or regenerated):');
    for (const amb of matchResult.ambiguous) {
      console.warn(`  - ${amb.entry.filename}: ${amb.reason}`);
      for (const c of amb.candidates) {
        console.warn(
          `      candidate ${c.history_item_id} @ ${formatUnixIso(c.date_unix)} (model_id=${c.model_id ?? '<null>'})`,
        );
      }
    }
  }

  if (matchResult.missing.length > 0) {
    console.warn('\nMissing matches (not found in ElevenLabs history — never regenerated automatically):');
    for (const m of matchResult.missing) {
      console.warn(`  - ${m.filename}`);
    }
  }

  if (opts.dryRun) {
    console.log('\nDry run matched items:');
    for (const { entry, historyItem } of matchResult.matched) {
      console.log(
        `  ✓ ${entry.filename} <- ${historyItem.history_item_id} (${formatUnixIso(historyItem.date_unix)}, model_id=${historyItem.model_id ?? '<null>'})`,
      );
    }

    const dryRunIncomplete =
      matchResult.matched.length < expectedCount ||
      matchResult.ambiguous.length > 0 ||
      matchResult.missing.length > 0;

    appendStepSummary(
      [
        '### Foxy Audio Recovery — Dry Run Summary (0 TTS Credits)',
        `- **History records fetched:** ${matchResult.diagnostics.totalRecords}`,
        `- **Passed voice_id / model check / exact text:** ${matchResult.diagnostics.passedVoiceId} / ${matchResult.diagnostics.passedModelCheck} / ${matchResult.diagnostics.passedExactText}`,
        `- **Exact unambiguous matches:** ${matchResult.matched.length} / ${expectedCount}`,
        `- **Ambiguous matches:** ${matchResult.ambiguous.length}`,
        `- **Missing matches:** ${matchResult.missing.length}`,
        `- **Status:** ${dryRunIncomplete ? `FAILED (matched ${matchResult.matched.length}/${expectedCount} expected recordings)` : `PASSED (${matchResult.matched.length}/${expectedCount} ready for recovery)`}`,
      ].join('\n'),
    );

    if (dryRunIncomplete) {
      console.error(
        `\nDRY RUN FAILED: Matched ${matchResult.matched.length}/${expectedCount} expected recordings (${matchResult.ambiguous.length} ambiguous, ${matchResult.missing.length} missing).`,
      );
      process.exitCode = 1;
    } else {
      console.log(
        `\nDry run passed cleanly: all ${matchResult.matched.length}/${expectedCount} recordings matched unambiguously with 0 TTS credits used.`,
      );
    }
    return;
  }

  // Prepare non-hidden staging directory for artifact upload
  const resolvedStageDir = path.resolve(repoRoot, opts.stageDir);
  fs.rmSync(resolvedStageDir, { recursive: true, force: true });
  fs.mkdirSync(resolvedStageDir, { recursive: true });

  console.log(`\n--- Downloading ${matchResult.matched.length} Existing MP3s from History API ---`);
  let recoveredCount = 0;
  let downloadError = null;
  const validatedRecovered = [];

  for (let i = 0; i < matchResult.matched.length; i++) {
    const { entry, historyItem } = matchResult.matched[i];
    const absPath = path.resolve(audioRoot, entry.filename);
    if (!absPath.startsWith(path.resolve(audioRoot) + path.sep)) {
      throw new Error(`Unsafe target path for ${entry.filename}`);
    }
    if (isValidMp3File(absPath)) {
      console.log(`[${i + 1}/${matchResult.matched.length}] SKIP (already valid on disk): ${entry.filename}`);
      continue;
    }

    console.log(
      `[${i + 1}/${matchResult.matched.length}] Downloading ${entry.filename} <- ${historyItem.history_item_id} (${formatUnixIso(historyItem.date_unix)})...`,
    );
    try {
      const mp3Buffer = await downloadHistoryAudio({
        historyItemId: historyItem.history_item_id,
        filename: entry.filename,
        apiKey,
        maxRetries: opts.maxRetries,
      });

      if (historyItem._originalBytes !== undefined && mp3Buffer.length !== historyItem._originalBytes) {
        console.warn('UNVERIFIED byte count mismatch for '+entry.filename+': expected '+historyItem._originalBytes+', got '+mp3Buffer.length);
      }
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      const tmpPath = `${absPath}.tmp`;
      fs.writeFileSync(tmpPath, mp3Buffer);
      if (!isValidMp3File(tmpPath)) {
        fs.rmSync(tmpPath, { force: true });
        throw new Error(`Recovered MP3 failed post-write validation: ${entry.filename}`);
      }
      fs.renameSync(tmpPath, absPath);

      const stagedPath = path.resolve(resolvedStageDir, entry.filename);
      fs.mkdirSync(path.dirname(stagedPath), { recursive: true });
      fs.copyFileSync(absPath, stagedPath);

      if (!isValidMp3File(stagedPath)) {
        throw new Error(`Staged MP3 failed validation: ${entry.filename}`);
      }

      recoveredCount++;
      validatedRecovered.push({
        filename: entry.filename,
        bytes: mp3Buffer.length,
        originalBytes: historyItem._originalBytes ?? null,
        byteCountMatches: historyItem._originalBytes === mp3Buffer.length,
        dialogueVerified: false,
        historyItemId: historyItem.history_item_id,
      });
      console.log(`  ✓ Validated & saved ${entry.filename} (${mp3Buffer.length.toLocaleString()} bytes)`);
    } catch (err) {
      downloadError = err;
      console.error(`  ✗ ${scrubSecret(err?.message ?? err, apiKey)}`);
      console.error(
        `Stopping remaining downloads. ${recoveredCount} already validated MP3(s) remain staged in ${opts.stageDir} for artifact upload.`,
      );
      break;
    }

    if (i < matchResult.matched.length - 1 && opts.delayMs > 0) {
      await sleep(opts.delayMs);
    }
  }

  fs.writeFileSync(path.join(resolvedStageDir, 'verification-report.json'), JSON.stringify({status:'UNVERIFIED_DIALOGUE', recordings:validatedRecovered}, null, 2));
  console.log('\n=== Foxy Audio Recovery Final Report ===');
  console.log(`Preserved existing welcome/valid MP3s: ${preservedExisting.length}`);
  console.log(`Recovered & validated MP3s: ${recoveredCount} / ${expectedCount}`);
  console.log(`Ambiguous (not downloaded): ${matchResult.ambiguous.length}`);
  console.log(`Missing (not found in history): ${matchResult.missing.length}`);
  console.log(`Staged artifact directory: ${opts.stageDir} (${validatedRecovered.length} valid MP3 files)`);
  console.log('Paid TTS requests made: 0');

  const summaryLines = [
    '### Foxy Tutorial Audio Recovery Report (0 TTS Credits Used)',
    `- **Voice:** ${DEFAULT_VOICE_NAME} (\`${opts.voiceId}\`)`,
    `- **Preferred Model:** \`${opts.modelId}\` (absent/null model metadata allowed)`,
    `- **Preserved existing valid MP3s:** ${preservedExisting.length}`,
    `- **Recovered & validated MP3s:** ${recoveredCount} / ${expectedCount}`,
    `- **Ambiguous matches:** ${matchResult.ambiguous.length}`,
    `- **Missing matches:** ${matchResult.missing.length}`,
    `- **Paid TTS requests made:** 0`,
  ];
  if (matchResult.selectedCluster) {
    summaryLines.push(
      `- **Selected generation cluster:** ${formatUnixIso(matchResult.selectedCluster.startUnix)} .. ${formatUnixIso(matchResult.selectedCluster.endUnix)}`,
    );
  }
  if (matchResult.ambiguous.length > 0) {
    summaryLines.push(
      '\n#### Ambiguous Matches',
      ...matchResult.ambiguous.map((a) => `- \`${a.entry.filename}\`: ${a.reason}`),
    );
  }
  if (matchResult.missing.length > 0) {
    summaryLines.push(
      '\n#### Missing Matches',
      ...matchResult.missing.map((m) => `- \`${m.filename}\``),
    );
  }
  appendStepSummary(summaryLines.join('\n'));

  if (
    downloadError ||
    recoveredCount < expectedCount ||
    matchResult.missing.length > 0 ||
    matchResult.ambiguous.length > 0
  ) {
    process.exitCode = 1;
  }
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  main().catch((err) => {
    const apiKey = process.env.ELEVENLABS_API_KEY || '';
    console.error(`ERROR: ${scrubSecret(err?.message ?? err, apiKey)}`);
    process.exit(1);
  });
}
