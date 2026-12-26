export type CspDirective = readonly [name: string, sources: readonly string[]];

// Strict Content-Security-Policy injected into production builds so the browser
// blocks network requests to other origins. `blob:` is strictly local in-memory
// data created by this page (needed later for dropped video files and workers).
export const PRODUCTION_CSP_DIRECTIVES: readonly CspDirective[] = [
  ['default-src', ["'self'"]],
  ['connect-src', ["'self'", 'blob:']],
  ['img-src', ["'self'", 'blob:', 'data:']],
  ['media-src', ["'self'", 'blob:']],
  ['worker-src', ["'self'", 'blob:']],
  ['style-src', ["'self'"]],
  ['script-src', ["'self'"]],
  ['font-src', ["'self'"]],
  ['object-src', ["'none'"]],
  ['base-uri', ["'self'"]],
  ['form-action', ["'none'"]],
];

export function buildCspHeader(
  directives: readonly CspDirective[] = PRODUCTION_CSP_DIRECTIVES,
): string {
  return directives.map(([name, sources]) => `${name} ${sources.join(' ')}`).join('; ');
}
