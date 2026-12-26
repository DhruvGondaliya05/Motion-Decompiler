import { describe, expect, it } from 'vitest';
import {
  THEME_STORAGE_KEY,
  isThemePreference,
  loadThemePreference,
  resolveTheme,
  saveThemePreference,
  type KeyValueStorage,
} from './theme';

function createMemoryStorage(initial: Record<string, string> = {}): KeyValueStorage {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('theme helpers', () => {
  it('resolves explicit preferences and falls back to system preference for auto', () => {
    expect(resolveTheme('auto', true)).toBe('dark');
    expect(resolveTheme('auto', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('validates stored theme values and ignores unknown strings', () => {
    expect(isThemePreference('auto')).toBe(true);
    expect(isThemePreference('light')).toBe(true);
    expect(isThemePreference('dark')).toBe(true);
    expect(isThemePreference('sepia')).toBe(false);
    expect(loadThemePreference(createMemoryStorage({ [THEME_STORAGE_KEY]: 'invalid' }))).toBe(
      'auto',
    );
  });

  it('saves and loads valid theme preferences safely when storage works or throws', () => {
    const storage = createMemoryStorage();
    saveThemePreference(storage, 'dark');
    expect(loadThemePreference(storage)).toBe('dark');

    const brokenStorage: KeyValueStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadThemePreference(brokenStorage)).toBe('auto');
    expect(() => saveThemePreference(brokenStorage, 'light')).not.toThrow();
    expect(loadThemePreference(undefined)).toBe('auto');
  });
});
