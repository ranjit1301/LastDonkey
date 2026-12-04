#!/usr/bin/env node
/**
 * Foxy Tutorial V2 Audio Generator (ElevenLabs Text-to-Speech)
 *
 * Reads dialogues and target filenames from public/audio/foxy/v2/manifest.json,
 * expands card symbols into natural spoken card names in-memory (never altering
 * manifest.json or tutorial subtitles), skips existing valid MP3 files,
 * validates voice/model support before paid calls, and saves validated MP3s.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_VOICE_ID = 'TRhGvMf9wk6h7b7QFbyr';
export const DEFAULT_VOICE_NAME = 'Foxy – Last Donkey';
export const DEFAULT_MODEL_ID = 'eleven_v3';
export const DEFAULT_OUTPUT_FORMAT = 'mp3_44100_128';
export const DEFAULT_MANIFEST_REL_PATH = 'public/audio/foxy/v2/manifest.json';
export const DEFAULT_AUDIO_ROOT_REL_PATH = 'public/audio/foxy/v2';
export const ELEVENLABS_BASE_URL = 'https://api.elevenlabs.io/v1';

const SAFE_FILENAME_RE = /^(en|te)\/[a-z0-9_]+\.mp3$/;
const CARD_CODE_RE = /(10|[2-9]|[AJQK])([♠♥♣♦])/g;
const PAREN_CARD_CODE_RE = /\s*\((10|[2-9]|[AJQK])([♠♥♣♦])\)/g;
const STANDALONE_SUIT_RE = /[♠♥♣♦]/g;

const EN_RANKS = {
  A: 'Ace',
  K: 'King',
  Q: 'Queen',
  J: 'Jack',
  '10': 'Ten',
  '9': 'Nine',
  '8': 'Eight',
  '7': 'Seven',
  '6': 'Six',
  '5': 'Five',
  '4': 'Four',
  '3': 'Three',
  '2': 'Two',
};

const EN_SUITS = {
  '♠': 'Spades',
  '♥': 'Hearts',
  '♣': 'Clubs',
  '♦': 'Diamonds',
};

const TE_RANKS = {
  A: 'ఏస్',
  K: 'కింగ్',
  Q: 'క్వీన్',
  J: 'జాక్',
  '10': 'పది',
  '9': 'తొమ్మిది',
  '8': 'ఎనిమిది',
  '7': 'ఏడు',
  '6': 'ఆరు',
  '5': 'ఐదు',
  '4': 'నాలుగు',
  '3': 'మూడు',
  '2': 'రెండు',
};

const TE_SUITS = {
  '♠': 'స్పేడ్స్',
  '♥': 'హార్ట్స్',
  '♣': 'క్లబ్స్',
  '♦': 'డైమండ్స్',
};

/**
 * Formats a rank + suit symbol pair into a natural spoken card name.
 */
export function formatSpokenCardName(rank, suit, language) {
  if (language === 'te') {
    const suitWord = TE_SUITS[suit];
    const rankWord = TE_RANKS[rank];
    if (!suitWord || !rankWord) return `${rank}${suit}`;
    return `${suitWord} ${rankWord}`;
  }
  const rankWord = EN_RANKS[rank];
  const suitWord = EN_SUITS[suit];
  if (!rankWord || !suitWord) return `${rank}${suit}`;
  return `${rankWord} of ${suitWord}`;
}

/**
 * Expands card symbols (e.g. A♠, K♣, 5♠, A♥, 4♦) into natural spoken card names
 * in English or Telugu without altering stored tutorial subtitles.
 */
export function expandCardSymbolsForSpeech(dialogue, language) {
  if (typeof dialogue !== 'string') return '';
  let text = dialogue;

  // Handle parenthesized card codes like "స్పేడ్స్ ఏస్ (A♠)" or "highest Club (K♣)"
  text = text.replace(PAREN_CARD_CODE_RE, (match, rank, suit, offset, fullStr) => {
    const spoken = formatSpokenCardName(rank, suit, language);
    const preceding = fullStr.slice(0, offset).trimEnd();
    const precedingLower = preceding.toLowerCase();
    const spokenLower = spoken.toLowerCase();

    // If the exact spoken card name was already stated right before the parentheses,
    // drop the redundant parenthesized code instead of repeating it aloud.
    if (precedingLower.endsWith(spokenLower)) {
      return '';
    }

    const following = fullStr.slice(offset + match.length);
    const hasTrailingComma = /^\s*[,.;!?]/.test(following);
    if (language === 'en') {
      return hasTrailingComma ? `, the ${spoken}` : `, the ${spoken},`;
    }
    return hasTrailingComma ? `, ${spoken}` : `, ${spoken},`;
  });

  // Expand remaining inline card codes like "glowing A♠", "5♠", "మీ K♦"
  text = text.replace(CARD_CODE_RE, (_match, rank, suit) =>
    formatSpokenCardName(rank, suit, language),
  );

  // Expand any stray standalone suit symbols
  text = text.replace(STANDALONE_SUIT_RE, (suit) =>
    language === 'te' ? (TE_SUITS[suit] ?? suit) : (EN_SUITS[suit] ?? suit),
  );

  // Clean up spacing around punctuation produced by expansion
  return text
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/,\s*,/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Checks whether a 4-byte sequence at `offset` is a valid MPEG audio frame header.
 */
function hasValidMpegFrameHeader(buf, offset) {
  if (offset + 4 > buf.length) return false;
  const b0 = buf[offset];
  const b1 = buf[offset + 1];
  const b2 = buf[offset + 2];

  // 11-bit frame sync (0xFF followed by 0b111xxxxx)
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return false;
  // MPEG Audio version ID: 01 is reserved
  const versionBits = (b1 >> 3) & 0x03;
  if (versionBits === 0x01) return false;
  // Layer description: 00 is reserved
  const layerBits = (b1 >> 1) & 0x03;
  if (layerBits === 0x00) return false;
  // Bitrate index: 1111 is invalid
  const bitrateIdx = (b2 >> 4) & 0x0f;
  if (bitrateIdx === 0x0f) return false;
  // Sampling rate frequency index: 11 is reserved
  const sampleRateIdx = (b2 >> 2) & 0x03;
  if (sampleRateIdx === 0x03) return false;

  return true;
}

/**
 * Validates that a Buffer contains a non-trivial, well-formed MP3 payload
 * (ID3v2 + MPEG audio frame, or raw MPEG audio frame).
 */
export function isValidMp3Buffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 1024) {
    return false;
  }

  // Immediately reject accidental JSON, HTML, or XML error responses
  const firstByte = buf[0];
  if (firstByte === 0x7b || firstByte === 0x5b || firstByte === 0x3c) {
    return false;
  }

  let audioOffset = 0;

  // ID3v2 tag header ("ID3")
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    if (buf.length < 10) return false;
    const majorVer = buf[3];
    const revVer = buf[4];
    if (majorVer === 0xff || revVer === 0xff) return false;
    const s0 = buf[6];
    const s1 = buf[7];
    const s2 = buf[8];
    const s3 = buf[9];
    if ((s0 & 0x80) || (s1 & 0x80) || (s2 & 0x80) || (s3 & 0x80)) {
      return false;
    }
    const tagSize = (s0 << 21) | (s1 << 14) | (s2 << 7) | s3;
    audioOffset = 10 + tagSize;
    if (audioOffset + 4 > buf.length) return false;
  }

  // Allow limited zero-padding or sync search immediately following ID3v2 header
  const searchLimit = Math.min(buf.length - 4, audioOffset + 2048);
  for (let i = audioOffset; i <= searchLimit; i++) {
    if (hasValidMpegFrameHeader(buf, i)) {
      return true;
    }
  }

  return false;
}

export function isValidMp3File(filePath) {
  try {
    if (!fs.existsSync(filePath)) return false;
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 1024) return false;
    const buf = fs.readFileSync(filePath);
    return isValidMp3Buffer(buf);
  } catch {
    return false;
  }
}

/**
 * Loads and validates public/audio/foxy/v2/manifest.json entries.
 */
export function loadAndValidateManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Manifest file not found: ${manifestPath}`);
  }
  const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('Manifest must be a non-empty JSON array.');
  }

  const seenFilenames = new Set();
  const entries = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') {
      throw new Error(`Invalid manifest entry at index ${i}.`);
    }
    const { language, dialogue, filename } = item;
    if (language !== 'en' && language !== 'te') {
      throw new Error(`Unsupported language "${String(language)}" at index ${i}.`);
    }
    if (typeof dialogue !== 'string' || dialogue.trim().length === 0) {
      throw new Error(`Empty dialogue at index ${i} (${String(filename)}).`);
    }
    if (typeof filename !== 'string' || !SAFE_FILENAME_RE.test(filename)) {
      throw new Error(`Unsafe or invalid filename "${String(filename)}" at index ${i}.`);
    }
    if (!filename.startsWith(`${language}/`)) {
      throw new Error(
        `Filename "${filename}" does not match language directory "${language}/" at index ${i}.`,
      );
    }
    if (seenFilenames.has(filename)) {
      throw new Error(`Duplicate manifest filename: ${filename}`);
    }
    seenFilenames.add(filename);

    const spokenText = expandCardSymbolsForSpeech(dialogue, language);
    if (STANDALONE_SUIT_RE.test(spokenText)) {
      throw new Error(`Unexpanded card symbol remained in "${filename}": ${spokenText}`);
    }

    entries.push({
      language,
      dialogue,
      spokenText,
      filename,
    });
  }

  return entries;
}

/**
 * Scrubs any accidental occurrence of the API key from logs or error messages.
 */
export function scrubSecret(message, secret) {
  const str = String(message ?? '');
  if (!secret || secret.length < 4) return str;
  return str.split(secret).join('[REDACTED]');
}

/**
 * Classifies an ElevenLabs HTTP error response into fatal vs retryable categories.
 */
export function classifyElevenLabsError(status, responseText) {
  let detailStatus = '';
  let detailMessage = '';
  try {
    const parsed = JSON.parse(responseText);
    if (parsed && typeof parsed === 'object') {
      const detail = parsed.detail;
      if (detail && typeof detail === 'object') {
        detailStatus = String(detail.status ?? '').toLowerCase();
        detailMessage = String(detail.message ?? '');
      } else if (typeof detail === 'string') {
        detailMessage = detail;
      }
    }
  } catch {
    detailMessage = String(responseText ?? '').slice(0, 300);
  }

  const combined = `${detailStatus} ${detailMessage}`.toLowerCase();

  // Quota / credit exhaustion must stop immediately — never retry!
  if (
    status === 402 ||
    detailStatus === 'quota_exceeded' ||
    combined.includes('quota_exceeded') ||
    combined.includes('insufficient') ||
    combined.includes('not enough credits') ||
    combined.includes('character limit') ||
    combined.includes('exceeds your quota')
  ) {
    return {
      category: 'insufficient_credits',
      retryable: false,
      detailStatus,
      detailMessage: detailMessage || `HTTP ${status}`,
    };
  }

  // Authentication / authorization errors must stop immediately
  if (
    status === 401 ||
    status === 403 ||
    detailStatus === 'invalid_api_key' ||
    detailStatus === 'unauthorized' ||
    combined.includes('invalid api key') ||
    combined.includes('missing_permissions')
  ) {
    return {
      category: 'auth_error',
      retryable: false,
      detailStatus,
      detailMessage: detailMessage || `HTTP ${status}`,
    };
  }

  // Rate limits / concurrency / transient upstream errors are retryable with backoff
  if (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    detailStatus === 'too_many_concurrent_requests' ||
    detailStatus === 'system_busy' ||
    combined.includes('rate limit')
  ) {
    return {
      category: 'rate_limit_or_transient',
      retryable: true,
      detailStatus,
      detailMessage: detailMessage || `HTTP ${status}`,
    };
  }

  // Validation / bad voice / bad model errors must stop immediately
  return {
    category: 'api_error',
    retryable: false,
    detailStatus,
    detailMessage: detailMessage || `HTTP ${status}`,
  };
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

function parseArgs(argv) {
  const opts = {
    dryRun: parseBoolEnv(process.env.DRY_RUN, true),
    verifyOnly: false,
    language: (process.env.TARGET_LANGUAGE || 'all').trim().toLowerCase(),
    voiceId: (process.env.ELEVENLABS_VOICE_ID || DEFAULT_VOICE_ID).trim(),
    modelId: (process.env.ELEVENLABS_MODEL_ID || DEFAULT_MODEL_ID).trim(),
    delayMs: Number.parseInt(process.env.REQUEST_DELAY_MS || '1200', 10),
    maxRetries: Number.parseInt(process.env.MAX_RETRIES || '3', 10),
    stageDir: (process.env.ARTIFACT_STAGE_DIR || '').trim(),
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--live' || arg === '--no-dry-run') opts.dryRun = false;
    else if (arg === '--verify-only') opts.verifyOnly = true;
    else if (arg === '--language' && argv[i + 1]) opts.language = argv[++i].toLowerCase();
    else if (arg === '--delay-ms' && argv[i + 1]) opts.delayMs = Number.parseInt(argv[++i], 10);
    else if (arg === '--stage-dir' && argv[i + 1]) opts.stageDir = argv[++i];
  }

  if (!['all', 'en', 'te'].includes(opts.language)) {
    throw new Error(`Invalid language filter "${opts.language}". Expected "all", "en", or "te".`);
  }
  if (!Number.isFinite(opts.delayMs) || opts.delayMs < 0) {
    opts.delayMs = 1200;
  }
  if (!Number.isFinite(opts.maxRetries) || opts.maxRetries < 0 || opts.maxRetries > 5) {
    opts.maxRetries = 3;
  }

  return opts;
}

async function elevenLabsFetchJson(endpoint, apiKey) {
  const res = await fetch(`${ELEVENLABS_BASE_URL}${endpoint}`, {
    method: 'GET',
    headers: {
      'xi-api-key': apiKey,
      Accept: 'application/json',
    },
  });
  const text = await res.text();
  if (!res.ok) {
    const classified = classifyElevenLabsError(res.status, text);
    const err = new Error(
      `ElevenLabs GET ${endpoint} failed (${classified.category}, HTTP ${res.status}): ${scrubSecret(classified.detailMessage, apiKey)}`,
    );
    err.classified = classified;
    err.httpStatus = res.status;
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`ElevenLabs GET ${endpoint} returned non-JSON response.`);
  }
}

/**
 * Validates that the ElevenLabs API key is valid and supports the configured
 * model (`eleven_v3`) and voice (`TRhGvMf9wk6h7b7QFbyr`), and checks remaining credits
 * if the API key includes subscription read permission.
 */
async function validateElevenLabsAccess({ apiKey, voiceId, modelId, plannedChars, requiredLanguages }) {
  console.log('\n--- Pre-flight ElevenLabs API Validation (read-only, 0 credits) ---');

  // 1. Validate model support
  const models = await elevenLabsFetchJson('/models', apiKey);
  if (!Array.isArray(models)) {
    throw new Error('Unexpected /v1/models response format.');
  }
  const matchedModel = models.find((m) => m && m.model_id === modelId);
  if (!matchedModel) {
    throw new Error(
      `Selected model "${modelId}" was not found in ElevenLabs /v1/models for this account.`,
    );
  }
  if (matchedModel.can_do_text_to_speech === false) {
    throw new Error(`Model "${modelId}" does not support text-to-speech.`);
  }
  if (Array.isArray(matchedModel.languages) && matchedModel.languages.length > 0) {
    const supportedCodes = new Set(
      matchedModel.languages.map((lang) => String(lang?.language_id ?? '').toLowerCase()),
    );
    for (const reqLang of requiredLanguages) {
      if (!supportedCodes.has(reqLang)) {
        throw new Error(
          `Model "${modelId}" does not list required language "${reqLang}" in supported languages.`,
        );
      }
    }
  }
  console.log(`✓ Model verified: ${matchedModel.model_id} (${matchedModel.name ?? 'TTS enabled'})`);

  // 2. Validate voice access
  const voice = await elevenLabsFetchJson(`/voices/${encodeURIComponent(voiceId)}`, apiKey);
  if (!voice || voice.voice_id !== voiceId) {
    throw new Error(`Voice ID "${voiceId}" could not be verified.`);
  }
  console.log(`✓ Voice verified: ${voice.name ?? DEFAULT_VOICE_NAME} (${voice.voice_id})`);

  // 3. Check subscription / remaining character credits (if key allows user_read)
  let remainingCharacters = null;
  try {
    const sub = await elevenLabsFetchJson('/user/subscription', apiKey);
    const used = Number(sub?.character_count);
    const limit = Number(sub?.character_limit);
    if (Number.isFinite(used) && Number.isFinite(limit) && limit >= 0) {
      remainingCharacters = Math.max(0, limit - used);
      console.log(
        `✓ Subscription quota: ${remainingCharacters.toLocaleString()} characters remaining (${used.toLocaleString()} / ${limit.toLocaleString()} used, tier: ${sub?.tier ?? 'unknown'})`,
      );
      if (plannedChars > 0 && remainingCharacters < plannedChars) {
        throw new Error(
          `Insufficient ElevenLabs credits: planned generation requires ~${plannedChars.toLocaleString()} characters, but only ${remainingCharacters.toLocaleString()} remain.`,
        );
      }
    }
  } catch (err) {
    if (err?.classified?.category === 'auth_error' && err.httpStatus === 403) {
      console.log(
        'ℹ Subscription quota endpoint returned 403 (scoped API key without user_read). Proceeding using TTS error enforcement.',
      );
    } else if (err?.classified?.category === 'auth_error') {
      throw err;
    } else if (String(err?.message ?? '').includes('Insufficient ElevenLabs credits')) {
      throw err;
    } else {
      console.log(
        `ℹ Could not read subscription quota (${scrubSecret(err?.message ?? err, apiKey)}). Will still enforce hard stop on credit errors.`,
      );
    }
  }

  return { model: matchedModel, voice, remainingCharacters };
}

/**
 * Calls ElevenLabs TTS for a single entry with safe rate-limit retry handling.
 * Never retries auth errors, credit errors, validation errors, or invalid audio.
 */
async function synthesizeSingleMp3({ entry, apiKey, voiceId, modelId, maxRetries }) {
  const url = `${ELEVENLABS_BASE_URL}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${encodeURIComponent(DEFAULT_OUTPUT_FORMAT)}`;
  const payload = JSON.stringify({
    text: entry.spokenText,
    model_id: modelId,
    language_code: entry.language,
  });

  let attempt = 0;
  while (true) {
    attempt++;
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          Accept: 'audio/mpeg',
          'Content-Type': 'application/json',
        },
        body: payload,
      });
    } catch (networkErr) {
      if (attempt <= maxRetries) {
        const waitMs = Math.min(30000, 2000 * 2 ** (attempt - 1));
        console.warn(
          `  ⚠ Network error on ${entry.filename} (attempt ${attempt}/${maxRetries + 1}): ${scrubSecret(networkErr?.message ?? networkErr, apiKey)}. Retrying in ${waitMs}ms...`,
        );
        await sleep(waitMs);
        continue;
      }
      throw new Error(
        `Network failure generating ${entry.filename}: ${scrubSecret(networkErr?.message ?? networkErr, apiKey)}`,
      );
    }

    if (!res.ok) {
      const errBody = await res.text();
      const classified = classifyElevenLabsError(res.status, errBody);
      if (classified.retryable && attempt <= maxRetries) {
        const retryAfterSec = Number.parseFloat(res.headers.get('retry-after') || '');
        const backoffMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(60000, Math.ceil(retryAfterSec * 1000))
            : Math.min(30000, 3000 * 2 ** (attempt - 1));
        console.warn(
          `  ⚠ Rate limit / transient error (${res.status}) on ${entry.filename} (attempt ${attempt}/${maxRetries + 1}). Waiting ${backoffMs}ms before retry...`,
        );
        await sleep(backoffMs);
        continue;
      }

      const stopErr = new Error(
        `Stopped on ${entry.filename} (${classified.category}, HTTP ${res.status}): ${scrubSecret(classified.detailMessage, apiKey)}`,
      );
      stopErr.classified = classified;
      throw stopErr;
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const arrayBuffer = await res.arrayBuffer();
    const audioBuffer = Buffer.from(arrayBuffer);

    if (
      (contentType.includes('application/json') || contentType.includes('text/')) ||
      !isValidMp3Buffer(audioBuffer)
    ) {
      throw new Error(
        `Invalid MP3 response for ${entry.filename} (content-type: "${contentType || 'unknown'}", bytes: ${audioBuffer.length}). Stopping immediately.`,
      );
    }

    return audioBuffer;
  }
}

/**
 * Verifies all manifest entries on disk and optionally stages valid MP3s into
 * a clean artifact directory preserving en/ and te/ subdirectories.
 */
export function verifyAudioDirectory(entries, audioRoot, stageDir = '') {
  const valid = [];
  const missing = [];
  const invalid = [];

  for (const entry of entries) {
    const absPath = path.resolve(audioRoot, entry.filename);
    if (!absPath.startsWith(path.resolve(audioRoot) + path.sep)) {
      throw new Error(`Resolved path escaped audio root: ${entry.filename}`);
    }
    if (!fs.existsSync(absPath)) {
      missing.push(entry);
    } else if (!isValidMp3File(absPath)) {
      invalid.push(entry);
    } else {
      valid.push({ ...entry, bytes: fs.statSync(absPath).size, absPath });
    }
  }

  if (stageDir) {
    const resolvedStage = path.resolve(stageDir);
    fs.rmSync(resolvedStage, { recursive: true, force: true });
    fs.mkdirSync(path.join(resolvedStage, 'en'), { recursive: true });
    fs.mkdirSync(path.join(resolvedStage, 'te'), { recursive: true });
    for (const item of valid) {
      const dest = path.join(resolvedStage, item.filename);
      fs.copyFileSync(item.absPath, dest);
    }
  }

  return { valid, missing, invalid };
}

function appendStepSummary(markdown) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  try {
    fs.appendFileSync(summaryPath, `${markdown}\n`, 'utf8');
  } catch {
    // Ignore summary write failures outside GitHub Actions
  }
}

async function main() {
  const repoRoot = process.cwd();
  const manifestPath = path.resolve(repoRoot, DEFAULT_MANIFEST_REL_PATH);
  const audioRoot = path.resolve(repoRoot, DEFAULT_AUDIO_ROOT_REL_PATH);
  const opts = parseArgs(process.argv.slice(2));
  const apiKey = (process.env.ELEVENLABS_API_KEY || '').trim();

  const allEntries = loadAndValidateManifest(manifestPath);
  const targetEntries =
    opts.language === 'all'
      ? allEntries
      : allEntries.filter((entry) => entry.language === opts.language);

  if (opts.verifyOnly) {
    const verification = verifyAudioDirectory(allEntries, audioRoot, opts.stageDir);
    const validEn = verification.valid.filter((e) => e.language === 'en').length;
    const validTe = verification.valid.filter((e) => e.language === 'te').length;
    console.log('\n=== Foxy Tutorial Audio Verification Report ===');
    console.log(
      `Valid MP3s: ${verification.valid.length}/${allEntries.length} (EN: ${validEn}, TE: ${validTe})`,
    );
    console.log(`Invalid MP3s: ${verification.invalid.length}`);
    console.log(`Missing MP3s: ${verification.missing.length}`);

    if (verification.invalid.length > 0) {
      console.log('\nInvalid MP3 files:');
      for (const e of verification.invalid) console.log(`  - ${e.filename}`);
    }
    if (verification.missing.length > 0) {
      console.log('\nMissing MP3 files:');
      for (const e of verification.missing) console.log(`  - ${e.filename}`);
    }
    if (opts.stageDir) {
      console.log(`\nStaged ${verification.valid.length} valid MP3 file(s) into ${opts.stageDir}`);
    }

    appendStepSummary(
      [
        '### Foxy Tutorial Audio Verification',
        `- **Valid MP3s:** ${verification.valid.length} / ${allEntries.length} (English: ${validEn}, Telugu: ${validTe})`,
        `- **Invalid MP3s:** ${verification.invalid.length}`,
        `- **Missing MP3s:** ${verification.missing.length}`,
      ].join('\n'),
    );

    if (verification.invalid.length > 0) {
      process.exitCode = 1;
    }
    return;
  }

  // Classify existing vs missing/invalid entries
  const existingValid = [];
  const invalidExisting = [];
  const pending = [];

  for (const entry of targetEntries) {
    const absPath = path.resolve(audioRoot, entry.filename);
    if (!fs.existsSync(absPath)) {
      pending.push(entry);
    } else if (isValidMp3File(absPath)) {
      existingValid.push(entry);
    } else {
      invalidExisting.push(entry);
    }
  }

  const pendingEn = pending.filter((e) => e.language === 'en');
  const pendingTe = pending.filter((e) => e.language === 'te');
  const enChars = pendingEn.reduce((sum, e) => sum + e.spokenText.length, 0);
  const teChars = pendingTe.reduce((sum, e) => sum + e.spokenText.length, 0);
  const totalChars = enChars + teChars;
  // ElevenLabs eleven_v3 standard credit usage is ~1 credit per character
  const estimatedCredits = totalChars;

  console.log('=== Foxy Tutorial Audio Generator ===');
  console.log(`Mode: ${opts.dryRun ? 'DRY RUN (no paid API calls)' : 'LIVE GENERATION'}`);
  console.log(`Voice: ${DEFAULT_VOICE_NAME} (${opts.voiceId})`);
  console.log(`Model: ${opts.modelId} | Format: ${DEFAULT_OUTPUT_FORMAT}`);
  console.log(`Language filter: ${opts.language}`);
  console.log(`Manifest entries (selected): ${targetEntries.length} / ${allEntries.length} total`);
  console.log(`Existing valid MP3s (skipped & preserved): ${existingValid.length}`);
  for (const e of existingValid) {
    console.log(`  [SKIP valid] ${e.filename}`);
  }
  if (invalidExisting.length > 0) {
    console.error(`Existing INVALID MP3 files detected (${invalidExisting.length}):`);
    for (const e of invalidExisting) {
      console.error(`  [INVALID] ${e.filename}`);
    }
    throw new Error(
      'Refusing to proceed while corrupted/invalid existing MP3 files are present. Inspect or remove invalid files first.',
    );
  }

  console.log(
    `\nMissing files to generate: ${pending.length} (EN: ${pendingEn.length}, TE: ${pendingTe.length})`,
  );
  console.log(
    `Character count (after spoken card-symbol expansion): ${totalChars.toLocaleString()} (EN: ${enChars.toLocaleString()}, TE: ${teChars.toLocaleString()})`,
  );
  console.log(
    `Estimated ElevenLabs credit consumption (~1 credit/char for ${opts.modelId}): ~${estimatedCredits.toLocaleString()} credits`,
  );

  // Show expanded card-symbol previews so the user can inspect spoken text in dry-run logs
  const expandedExamples = pending.filter((e) => e.spokenText !== e.dialogue);
  if (expandedExamples.length > 0) {
    console.log(`\nCard-symbol speech expansions (${expandedExamples.length} entries):`);
    for (const e of expandedExamples) {
      console.log(`  - ${e.filename}`);
      console.log(`      Subtitle: ${e.dialogue}`);
      console.log(`      Spoken  : ${e.spokenText}`);
    }
  }

  if (opts.dryRun) {
    console.log('\nMissing files list:');
    for (const e of pending) {
      console.log(`  - ${e.filename} (${e.spokenText.length} chars)`);
    }

    if (apiKey) {
      const requiredLanguages = [...new Set(pending.map((e) => e.language))];
      await validateElevenLabsAccess({
        apiKey,
        voiceId: opts.voiceId,
        modelId: opts.modelId,
        plannedChars: totalChars,
        requiredLanguages,
      });
    } else {
      console.log(
        '\nℹ ELEVENLABS_API_KEY not set during dry-run; skipped read-only API validation. Set the GitHub secret before live generation.',
      );
    }

    appendStepSummary(
      [
        '### Foxy Tutorial Audio — Dry Run Summary',
        `- **Voice:** ${DEFAULT_VOICE_NAME} (\`${opts.voiceId}\`)`,
        `- **Model:** \`${opts.modelId}\``,
        `- **Existing valid MP3s (preserved):** ${existingValid.length}`,
        `- **Missing MP3s to generate:** ${pending.length} (English: ${pendingEn.length}, Telugu: ${pendingTe.length})`,
        `- **Total spoken characters:** ${totalChars.toLocaleString()} (English: ${enChars.toLocaleString()}, Telugu: ${teChars.toLocaleString()})`,
        `- **Estimated ElevenLabs credits (~1 credit/char):** ~${estimatedCredits.toLocaleString()}`,
        '- **Paid API requests made:** 0',
      ].join('\n'),
    );

    console.log('\nDry run complete. 0 paid requests were made.');
    return;
  }

  // Live generation requires API key
  if (!apiKey) {
    throw new Error(
      'Missing ELEVENLABS_API_KEY environment variable. Configure the ELEVENLABS_API_KEY GitHub Actions secret before running in live mode.',
    );
  }

  if (pending.length === 0) {
    console.log('\nAll selected MP3 files already exist and are valid. 0 paid requests needed.');
    return;
  }

  // Pre-flight voice, model, and quota validation before spending any credits
  const requiredLanguages = [...new Set(pending.map((e) => e.language))];
  await validateElevenLabsAccess({
    apiKey,
    voiceId: opts.voiceId,
    modelId: opts.modelId,
    plannedChars: totalChars,
    requiredLanguages,
  });

  console.log(`\n--- Starting Live Generation (${pending.length} files, delay: ${opts.delayMs}ms) ---`);
  let generatedCount = 0;
  let generatedChars = 0;
  let failureError = null;

  for (let i = 0; i < pending.length; i++) {
    const entry = pending[i];
    const absPath = path.resolve(audioRoot, entry.filename);

    // Double-check before each paid request to avoid any duplicate generation
    if (isValidMp3File(absPath)) {
      console.log(`[${i + 1}/${pending.length}] SKIP (already valid): ${entry.filename}`);
      continue;
    }

    console.log(
      `[${i + 1}/${pending.length}] Generating ${entry.filename} (${entry.language}, ${entry.spokenText.length} chars)...`,
    );

    try {
      const mp3Buffer = await synthesizeSingleMp3({
        entry,
        apiKey,
        voiceId: opts.voiceId,
        modelId: opts.modelId,
        maxRetries: opts.maxRetries,
      });

      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      const tmpPath = `${absPath}.tmp`;
      fs.writeFileSync(tmpPath, mp3Buffer);
      if (!isValidMp3File(tmpPath)) {
        fs.rmSync(tmpPath, { force: true });
        throw new Error(`Written MP3 failed post-write validation for ${entry.filename}.`);
      }
      fs.renameSync(tmpPath, absPath);

      generatedCount++;
      generatedChars += entry.spokenText.length;
      console.log(`  ✓ Saved ${entry.filename} (${mp3Buffer.length.toLocaleString()} bytes)`);
    } catch (err) {
      failureError = err;
      console.error(
        `  ✗ ${scrubSecret(err?.message ?? err, apiKey)}`,
      );
      console.error(
        `Stopping remaining generation to protect credits. ${generatedCount} newly generated file(s) have been preserved on disk for artifact upload.`,
      );
      break;
    }

    if (i < pending.length - 1 && opts.delayMs > 0) {
      await sleep(opts.delayMs);
    }
  }

  appendStepSummary(
    [
      '### Foxy Tutorial Audio — Generation Run Summary',
      `- **Voice:** ${DEFAULT_VOICE_NAME} (\`${opts.voiceId}\`)`,
      `- **Model:** \`${opts.modelId}\``,
      `- **Newly generated valid MP3s:** ${generatedCount} / ${pending.length}`,
      `- **Characters synthesized:** ${generatedChars.toLocaleString()}`,
      `- **Status:** ${failureError ? 'Stopped early (partial audio preserved in artifact)' : 'Completed cleanly'}`,
    ].join('\n'),
  );

  if (failureError) {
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
