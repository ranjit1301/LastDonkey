import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import {
  DEFAULT_MODEL_ID,
  DEFAULT_VOICE_ID,
  classifyElevenLabsError,
  expandCardSymbolsForSpeech,
  isValidMp3Buffer,
  loadAndValidateManifest,
  scrubSecret,
  verifyAudioDirectory,
} from '../../scripts/generate-foxy-audio.mjs';
import {
  evaluateHistoryModelMatch,
  extractHistoryUnixSeconds,
  matchHistoryToManifestEntries,
  normalizeTextForExactMatch,
} from '../../scripts/recover-foxy-audio.mjs';

const root = process.cwd();

describe('Foxy Tutorial Audio Generator & GitHub Actions Workflow', () => {
  it('uses the configured Foxy voice ID and eleven_v3 model', () => {
    assert.equal(DEFAULT_VOICE_ID, 'TRhGvMf9wk6h7b7QFbyr');
    assert.equal(DEFAULT_MODEL_ID, 'eleven_v3');
  });

  it('loads all 102 manifest entries and expands every card symbol naturally without modifying subtitles', () => {
    const manifestPath = resolve(root, 'public/audio/foxy/v2/manifest.json');
    const entries = loadAndValidateManifest(manifestPath);
    assert.equal(entries.length, 102);
    assert.equal(entries.filter((e) => e.language === 'en').length, 51);
    assert.equal(entries.filter((e) => e.language === 'te').length, 51);

    for (const entry of entries) {
      assert.doesNotMatch(
        entry.spokenText,
        /[♠♥♣♦]/,
        `Card symbol remained in spokenText for ${entry.filename}: ${entry.spokenText}`,
      );
    }

    assert.equal(
      expandCardSymbolsForSpeech(
        'Nice try! Only the Ace of Spades can start the game—tap the glowing A♠.',
        'en',
      ),
      'Nice try! Only the Ace of Spades can start the game—tap the glowing Ace of Spades.',
    );
    assert.equal(
      expandCardSymbolsForSpeech(
        'Right! Chotu played the highest Club (K♣), so he collects all 3 cards—including your cutting card.',
        'en',
      ),
      'Right! Chotu played the highest Club, the King of Clubs, so he collects all 3 cards—including your cutting card.',
    );
    assert.equal(
      expandCardSymbolsForSpeech(
        'స్పేడ్స్ ఏస్ (A♠) ఎవరి దగ్గర ఉంటే వాళ్లే ముందుగా అది వేయాలి. మెరుస్తున్న A♠ కార్డ్ ట్యాప్ చేయండి!',
        'te',
      ),
      'స్పేడ్స్ ఏస్ ఎవరి దగ్గర ఉంటే వాళ్లే ముందుగా అది వేయాలి. మెరుస్తున్న స్పేడ్స్ ఏస్ కార్డ్ ట్యాప్ చేయండి!',
    );
    assert.equal(
      expandCardSymbolsForSpeech('అందరూ స్పేడ్స్ వేశారు, 5♠ మీ చివరి కార్డ్.', 'te'),
      'అందరూ స్పేడ్స్ వేశారు, స్పేడ్స్ ఐదు మీ చివరి కార్డ్.',
    );
  });

  it('validates the two existing welcome MP3 recordings and rejects invalid payloads', () => {
    const audioRoot = resolve(root, 'public/audio/foxy/v2');
    const entries = loadAndValidateManifest(resolve(audioRoot, 'manifest.json'));
    const report = verifyAudioDirectory(entries, audioRoot);

    assert.equal(report.invalid.length, 0);
    assert.equal(report.valid.length, 2);
    assert.deepEqual(
      report.valid.map((v) => v.filename).sort(),
      ['en/s1_01_welcome_intro.mp3', 'te/s1_01_welcome_intro.mp3'],
    );
    assert.equal(report.missing.length, 100);
    assert.equal(report.missing.filter((m) => m.language === 'en').length, 50);
    assert.equal(report.missing.filter((m) => m.language === 'te').length, 50);

    // Reject JSON, HTML, empty, and tiny buffers
    assert.equal(isValidMp3Buffer(Buffer.from('{"detail":"quota_exceeded"}')), false);
    assert.equal(isValidMp3Buffer(Buffer.from('<html><body>Error</body></html>')), false);
    assert.equal(isValidMp3Buffer(Buffer.alloc(2048, 0x00)), false);
  });

  it('classifies auth errors and credit exhaustion as non-retryable and rate limits as retryable', () => {
    const authErr = classifyElevenLabsError(
      401,
      JSON.stringify({ detail: { status: 'invalid_api_key', message: 'Invalid API key' } }),
    );
    assert.equal(authErr.category, 'auth_error');
    assert.equal(authErr.retryable, false);

    const quotaOn429 = classifyElevenLabsError(
      429,
      JSON.stringify({
        detail: { status: 'quota_exceeded', message: 'This request exceeds your quota' },
      }),
    );
    assert.equal(quotaOn429.category, 'insufficient_credits');
    assert.equal(quotaOn429.retryable, false);

    const rateLimit = classifyElevenLabsError(
      429,
      JSON.stringify({
        detail: { status: 'too_many_concurrent_requests', message: 'Too many requests' },
      }),
    );
    assert.equal(rateLimit.category, 'rate_limit_or_transient');
    assert.equal(rateLimit.retryable, true);

    assert.equal(
      scrubSecret('Failed with key sk_test_secret_12345', 'sk_test_secret_12345'),
      'Failed with key [REDACTED]',
    );
  });

  it('configures .github/workflows/foxy-audio.yml with non-hidden staging dir and strict artifact verification', () => {
    const workflowPath = resolve(root, '.github/workflows/foxy-audio.yml');
    assert.equal(existsSync(workflowPath), true, 'Missing .github/workflows/foxy-audio.yml');
    const workflow = readFileSync(workflowPath, 'utf8');

    assert.match(workflow, /^on:\s*\n\s+workflow_dispatch:/m);
    assert.doesNotMatch(workflow, /^\s+push:/m);
    assert.doesNotMatch(workflow, /^\s+pull_request:/m);
    assert.doesNotMatch(workflow, /^\s+schedule:/m);
    assert.match(workflow, /dry_run:[\s\S]*?default:\s*true/);
    assert.match(workflow, /permissions:\s*\n\s+contents:\s*read/);
    assert.match(workflow, /ELEVENLABS_API_KEY:\s*\$\{\{\s*secrets\.ELEVENLABS_API_KEY\s*\}\}/);
    assert.match(workflow, /ELEVENLABS_VOICE_ID:\s*TRhGvMf9wk6h7b7QFbyr/);
    assert.match(workflow, /ELEVENLABS_MODEL_ID:\s*eleven_v3/);
    assert.match(workflow, /--stage-dir foxy-audio-artifact/);
    assert.doesNotMatch(workflow, /\.foxy-audio-artifact/);
    assert.match(workflow, /if:\s*always\(\)/);
    assert.match(workflow, /if:\s*\$\{\{\s*always\(\)\s*&&\s*!inputs\.dry_run\s*\}\}/);
    assert.match(workflow, /uses:\s*actions\/upload-artifact@v4/);
    assert.match(workflow, /name:\s*Foxy-Tutorial-Audio/);
    assert.match(workflow, /path:\s*foxy-audio-artifact/);
    assert.match(workflow, /if-no-files-found:\s*error/);
    assert.doesNotMatch(workflow, /git commit|git push/i);
  });

  it('matches 50 English history items even when optional model_id metadata is absent/null, normalizes timestamps and quotes, and logs filter diagnostics', () => {
    const audioRoot = resolve(root, 'public/audio/foxy/v2');
    const allEntries = loadAndValidateManifest(resolve(audioRoot, 'manifest.json'));
    const pendingEn = allEntries.filter(
      (e) => e.language === 'en' && e.filename !== 'en/s1_01_welcome_intro.mp3',
    );
    assert.equal(pendingEn.length, 50);

    // Every pending English entry must have a distinct normalized spoken text
    const uniqueSpoken = new Set(pendingEn.map((e) => normalizeTextForExactMatch(e.spokenText)));
    assert.equal(uniqueSpoken.size, 50);

    // Check model_id helper allows absent/null, exact, and variant tags while rejecting mismatched models
    assert.deepEqual(evaluateHistoryModelMatch(null, 'eleven_v3'), {
      allowed: true,
      status: 'absent',
      actual: null,
    });
    assert.deepEqual(evaluateHistoryModelMatch(undefined, 'eleven_v3'), {
      allowed: true,
      status: 'absent',
      actual: null,
    });
    assert.deepEqual(evaluateHistoryModelMatch('eleven_v3', 'eleven_v3'), {
      allowed: true,
      status: 'exact',
      actual: 'eleven_v3',
    });
    assert.deepEqual(evaluateHistoryModelMatch('eleven_v3_alpha', 'eleven_v3'), {
      allowed: true,
      status: 'variant',
      actual: 'eleven_v3_alpha',
    });
    assert.equal(evaluateHistoryModelMatch('eleven_multilingual_v2', 'eleven_v3').allowed, false);

    // Check timestamp extraction handles seconds, string seconds, milliseconds, and ISO fallback
    assert.equal(extractHistoryUnixSeconds({ date_unix: 1775980000 }), 1775980000);
    assert.equal(extractHistoryUnixSeconds({ date_unix: '1775980000' }), 1775980000);
    assert.equal(extractHistoryUnixSeconds({ date_unix: 1775980000000 }), 1775980000);
    assert.equal(
      extractHistoryUnixSeconds({ date: '2026-04-12T10:00:00Z' }),
      Math.floor(Date.parse('2026-04-12T10:00:00Z') / 1000),
    );

    // Simulate run 47403606401 where ElevenLabs History returns model_id: null on items,
    // smart apostrophes in one text, and millisecond date_unix on another
    const runStartUnix = 1775980000;
    const historyItems = [
      ...pendingEn.map((entry, idx) => ({
        history_item_id: `run47403_${idx}`,
        voice_id: DEFAULT_VOICE_ID,
        model_id: idx % 3 === 0 ? null : idx % 3 === 1 ? undefined : DEFAULT_MODEL_ID,
        text: idx === 0 ? entry.spokenText.replace(/'/g, '\u2019') : entry.spokenText,
        date_unix: idx === 1 ? (runStartUnix + idx * 3) * 1000 : runStartUnix + idx * 3,
        state: idx % 2 === 0 ? null : 'created',
      })),
      // Older test run (1 day earlier) for 1 entry — disambiguated by timestamp clustering
      {
        history_item_id: 'old_test_0',
        voice_id: DEFAULT_VOICE_ID,
        model_id: null,
        text: pendingEn[0].spokenText,
        date_unix: runStartUnix - 86400,
        state: 'created',
      },
      // Deleted item — must be ignored
      {
        history_item_id: 'deleted_item',
        voice_id: DEFAULT_VOICE_ID,
        model_id: DEFAULT_MODEL_ID,
        text: pendingEn[3].spokenText,
        date_unix: runStartUnix + 9,
        state: 'deleted',
      },
      // Wrong model & wrong voice noise — must be rejected
      {
        history_item_id: 'wrong_model',
        voice_id: DEFAULT_VOICE_ID,
        model_id: 'eleven_multilingual_v2',
        text: pendingEn[1].spokenText,
        date_unix: runStartUnix + 5,
        state: 'created',
      },
      {
        history_item_id: 'wrong_voice',
        voice_id: 'other_voice_id',
        model_id: DEFAULT_MODEL_ID,
        text: pendingEn[2].spokenText,
        date_unix: runStartUnix + 8,
        state: 'created',
      },
    ];

    const cleanMatch = matchHistoryToManifestEntries(pendingEn, historyItems);
    assert.equal(cleanMatch.matched.length, 50);
    assert.equal(cleanMatch.missing.length, 0);
    assert.equal(cleanMatch.ambiguous.length, 0);
    assert.equal(cleanMatch.matched[0].historyItem.history_item_id, 'run47403_0');
    assert.equal(cleanMatch.diagnostics.totalRecords, 54);
    assert.equal(cleanMatch.diagnostics.passedState, 53);
    assert.equal(cleanMatch.diagnostics.passedVoiceId, 52);
    assert.equal(cleanMatch.diagnostics.passedModelCheck, 51);
    assert.equal(cleanMatch.diagnostics.modelMismatchCount, 1);
    assert.ok(cleanMatch.diagnostics.modelAbsentCount > 0);
    assert.equal(cleanMatch.diagnostics.passedExactText, 51);

    // Duplicate item inside the SAME run cluster must be flagged ambiguous (never guessed)
    const withDuplicate = [
      ...historyItems.filter((h) => h.history_item_id !== 'run47403_49'),
      {
        history_item_id: 'run47403_0_dup',
        voice_id: DEFAULT_VOICE_ID,
        model_id: null,
        text: pendingEn[0].spokenText,
        date_unix: runStartUnix + 2,
        state: 'created',
      },
    ];
    const partialMatch = matchHistoryToManifestEntries(pendingEn, withDuplicate);
    assert.equal(partialMatch.matched.length, 48);
    assert.equal(partialMatch.ambiguous.length, 1);
    assert.equal(partialMatch.ambiguous[0].entry.filename, pendingEn[0].filename);
    assert.equal(partialMatch.missing.length, 1);
    assert.equal(partialMatch.missing[0].filename, pendingEn[49].filename);
  });

  it('configures .github/workflows/foxy-audio-recover.yml as manual, read-only, non-hidden, strictly zero-TTS, and failing incomplete dry-runs', () => {
    const workflowPath = resolve(root, '.github/workflows/foxy-audio-recover.yml');
    assert.equal(existsSync(workflowPath), true, 'Missing .github/workflows/foxy-audio-recover.yml');
    const workflow = readFileSync(workflowPath, 'utf8');
    const script = readFileSync(resolve(root, 'scripts/recover-foxy-audio.mjs'), 'utf8');

    assert.match(workflow, /^on:\s*\n\s+workflow_dispatch:/m);
    assert.doesNotMatch(workflow, /^\s+push:/m);
    assert.doesNotMatch(workflow, /^\s+pull_request:/m);
    assert.match(workflow, /permissions:\s*\n\s+contents:\s*read/);
    assert.match(workflow, /ELEVENLABS_API_KEY:\s*\$\{\{\s*secrets\.ELEVENLABS_API_KEY\s*\}\}/);
    assert.match(workflow, /ARTIFACT_STAGE_DIR:\s*foxy-recovered-audio/);
    assert.match(workflow, /uses:\s*actions\/upload-artifact@v4/);
    assert.match(workflow, /name:\s*Foxy-Recovered-Audio/);
    assert.match(workflow, /path:\s*foxy-recovered-audio/);
    assert.match(workflow, /if-no-files-found:\s*error/);
    assert.doesNotMatch(workflow, /git commit|git push/i);

    // Guarantee recovery script never calls paid /text-to-speech endpoints and fails incomplete dry-runs
    assert.doesNotMatch(script, /\/text-to-speech/);
    assert.match(script, /\/history\?/);
    assert.match(script, /\/history\/\$\{encodeURIComponent\(historyItemId\)\}\/audio/);
    assert.match(script, /DRY RUN FAILED/);
  });
});
