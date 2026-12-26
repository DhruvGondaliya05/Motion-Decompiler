import { describe, expect, it } from 'vitest';

const uiSources = import.meta.glob<string>(['./App.tsx', './components/**/*.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

describe('UI honesty wording', () => {
  it('avoids "exact" and "verified/verify" claims in visible React interface files', () => {
    const filePaths = Object.keys(uiSources);
    expect(filePaths.length).toBeGreaterThan(5);
    const offending: string[] = [];

    for (const filePath of filePaths) {
      const content = uiSources[filePath] ?? '';
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
          return;
        }
        if (/\bexact\w*|\bverif\w*/i.test(line)) {
          offending.push(`${filePath}:${idx + 1}: ${trimmed}`);
        }
      });
    }

    expect(offending).toEqual([]);
  });
});
