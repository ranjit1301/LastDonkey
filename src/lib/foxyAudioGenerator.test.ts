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

  it('configures .github/workflows/foxy-audio.yml as manual-only with default dry_run and artifact preservation', () => {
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
    assert.match(workflow, /if:\s*always\(\)/);
    assert.match(workflow, /if:\s*\$\{\{\s*always\(\)\s*&&\s*!inputs\.dry_run\s*\}\}/);
    assert.match(workflow, /uses:\s*actions\/upload-artifact@v4/);
    assert.match(workflow, /name:\s*Foxy-Tutorial-Audio/);
    assert.doesNotMatch(workflow, /git commit|git push/i);
  });
});
