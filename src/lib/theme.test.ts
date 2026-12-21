import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import {
  AVAILABLE_THEMES,
  DEFAULT_THEME,
  THEME_META,
  THEME_STORAGE_KEY,
  getThemeColor,
  loadSavedTheme,
  normalizeTheme,
  saveTheme,
  type ThemeStorageLike,
} from './theme';

function createMemoryStorage(initial: Record<string, string> = {}): ThemeStorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe('Last Donkey Theme System (Classic, Midnight & Legacy)', () => {
  it('supports Classic (default), Midnight, and Legacy themes with accurate metadata', () => {
    assert.deepEqual(AVAILABLE_THEMES, ['classic', 'midnight', 'legacy']);
    assert.equal(DEFAULT_THEME, 'classic');
    assert.equal(THEME_META.classic.name, 'Classic');
    assert.equal(THEME_META.midnight.name, 'Midnight');
    assert.equal(THEME_META.legacy.name, 'Legacy');
    assert.equal(getThemeColor('classic'), '#EFE7D8');
    assert.equal(getThemeColor('midnight'), '#11141B');
    assert.equal(getThemeColor('legacy'), '#FAF5ED');
  });

  it('normalizes unknown or corrupt values safely back to classic while accepting legacy and midnight', () => {
    assert.equal(normalizeTheme('midnight'), 'midnight');
    assert.equal(normalizeTheme('legacy'), 'legacy');
    assert.equal(normalizeTheme('classic'), 'classic');
    assert.equal(normalizeTheme('dark'), 'classic');
    assert.equal(normalizeTheme('neon'), 'classic');
    assert.equal(normalizeTheme(null), 'classic');
    assert.equal(normalizeTheme(undefined), 'classic');
    assert.equal(normalizeTheme(42), 'classic');
  });

  it('persists and restores Classic, Midnight, and Legacy locally across restarts without throwing on storage failure', () => {
    const store = createMemoryStorage();
    assert.equal(loadSavedTheme(store), 'classic');

    saveTheme('midnight', store);
    assert.equal(store.getItem(THEME_STORAGE_KEY), 'midnight');
    assert.equal(loadSavedTheme(store), 'midnight');

    saveTheme('legacy', store);
    assert.equal(store.getItem(THEME_STORAGE_KEY), 'legacy');
    assert.equal(loadSavedTheme(store), 'legacy');

    saveTheme('classic', store);
    assert.equal(store.getItem(THEME_STORAGE_KEY), 'classic');
    assert.equal(loadSavedTheme(store), 'classic');

    const failingStore: ThemeStorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    assert.equal(loadSavedTheme(failingStore), 'classic');
    assert.equal(saveTheme('midnight', failingStore), 'midnight');
    assert.equal(saveTheme('legacy', failingStore), 'legacy');
  });

  it('prevents startup theme flash via pre-paint script in index.html and defines authentic Midnight & Legacy CSS tokens', () => {
    const root = process.cwd();
    const indexHtml = readFileSync(resolve(root, 'index.html'), 'utf8');
    const css = readFileSync(resolve(root, 'src/index.css'), 'utf8');

    assert.ok(indexHtml.includes(THEME_STORAGE_KEY));
    assert.ok(indexHtml.includes("savedTheme === 'legacy'"));
    assert.ok(indexHtml.includes('html[data-theme="legacy"]'));
    assert.ok(indexHtml.includes('#FAF5ED'));

    assert.ok(css.includes('@custom-variant dark'));
    assert.ok(css.includes('[data-theme="midnight"]'));
    assert.ok(css.includes('[data-theme="legacy"]'));

    // Verify authentic original tokens recovered from commit c22fe52e11f915d261dd2ec402fc5f91dad25de5
    const legacySection = css.slice(css.indexOf('[data-theme="legacy"]'));
    for (const token of [
      '#faf5ed',
      '#f4ece0',
      '#efe6d8',
      '#d95732',
      '#a83c1e',
      '#365b40',
      '#233e2a',
      '#1e5631',
      '#1b4328',
      '#14331e',
      '#f0a500',
    ]) {
      assert.ok(
        legacySection.includes(token),
        `Expected Legacy CSS section to preserve authentic original token ${token}`
      );
    }
  });

  it('exposes all three themes in ThemeSelectorModal and removes duplicate Themes section from SettingsScreen', () => {
    const root = process.cwd();
    const modalSource = readFileSync(resolve(root, 'src/components/ThemeSelectorModal.tsx'), 'utf8');
    const settingsSource = readFileSync(resolve(root, 'src/screens/SettingsScreen.tsx'), 'utf8');

    assert.ok(modalSource.includes("themeId === 'legacy'"));
    assert.ok(modalSource.includes("themeId === 'midnight'"));
    assert.ok(modalSource.includes('AVAILABLE_THEMES'));
    assert.ok(modalSource.includes('safe-modal-backdrop'));
    assert.ok(!settingsSource.includes('ThemePreviewArtwork'));
    assert.ok(!settingsSource.includes('AVAILABLE_THEMES'));
    assert.ok(!settingsSource.includes('settings-theme-option-'));
    assert.ok(!settingsSource.includes('Theme, audio,'));
    assert.ok(settingsSource.includes('Audio, card controls, timers & device preferences'));
  });
});
