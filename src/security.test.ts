import { describe, expect, it } from 'vitest';
import { PRODUCTION_CSP_DIRECTIVES, buildCspHeader } from './security';

describe('security CSP policy', () => {
  it('blocks external origins, unsafe scripts, unsafe styles, and objects', () => {
    const header = buildCspHeader();
    expect(header).toContain("default-src 'self'");
    expect(header).toContain("connect-src 'self' blob:");
    expect(header).toContain("script-src 'self'");
    expect(header).toContain("style-src 'self'");
    expect(header).toContain("object-src 'none'");
    expect(header).toContain("base-uri 'self'");
    expect(header).toContain("form-action 'none'");
    expect(header).not.toContain('unsafe-inline');
    expect(header).not.toContain('unsafe-eval');
    expect(header).not.toContain('*');
    expect(header).not.toMatch(/https?:/i);
  });

  it('has unique directive names with at least one source each', () => {
    const names = PRODUCTION_CSP_DIRECTIVES.map(([name]) => name);
    expect(new Set(names).size).toBe(names.length);
    for (const [, sources] of PRODUCTION_CSP_DIRECTIVES) {
      expect(sources.length).toBeGreaterThan(0);
    }
  });
});
