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

describe('Last Donkey Theme System (Classic & Midnight)', () => {
  it('supports exactly two themes with Classic as the default', () => {
    assert.deepEqual(AVAILABLE_THEMES, ['classic', 'midnight']);
    assert.equal(DEFAULT_THEME, 'classic');
    assert.equal(THEME_META.classic.name, 'Classic');
    assert.equal(THEME_META.midnight.name, 'Midnight');
    assert.equal(getThemeColor('classic'), '#EFE7D8');
    assert.equal(getThemeColor('midnight'), '#11141B');
  });

  it('normalizes unknown or corrupt values safely back to classic', () => {
    assert.equal(normalizeTheme('midnight'), 'midnight');
    assert.equal(normalizeTheme('classic'), 'classic');
    assert.equal(normalizeTheme('dark'), 'classic');
    assert.equal(normalizeTheme('neon'), 'classic');
    assert.equal(normalizeTheme(null), 'classic');
    assert.equal(normalizeTheme(undefined), 'classic');
    assert.equal(normalizeTheme(42), 'classic');
  });

  it('persists and restores the selected theme locally per user without throwing on storage failure', () => {
    const store = createMemoryStorage();
    assert.equal(loadSavedTheme(store), 'classic');

    saveTheme('midnight', store);
    assert.equal(store.getItem(THEME_STORAGE_KEY), 'midnight');
    assert.equal(loadSavedTheme(store), 'midnight');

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
  });

  it('prevents startup theme flash via pre-paint script in index.html and defines Midnight CSS tokens', () => {
    const root = process.cwd();
    const indexHtml = readFileSync(resolve(root, 'index.html'), 'utf8');
    const css = readFileSync(resolve(root, 'src/index.css'), 'utf8');

    assert.ok(indexHtml.includes(THEME_STORAGE_KEY));
    assert.ok(indexHtml.includes("dataset.theme = 'midnight'") || indexHtml.includes('data-theme'));
    assert.ok(css.includes('@custom-variant dark'));
    assert.ok(css.includes('[data-theme="midnight"]'));
  });
});
