import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const BASE_PATH = '/Motion-Decompiler/';
const DIST_DIR = resolve(process.cwd(), 'dist');
const INDEX_PATH = resolve(DIST_DIR, 'index.html');
const FAVICON_PATH = resolve(DIST_DIR, 'favicon.svg');

function fail(message) {
  console.error(`dist check failed: ${message}`);
  process.exit(1);
}

function decodeHtmlEntities(value) {
  return value
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>');
}

if (!existsSync(INDEX_PATH)) {
  fail('dist/index.html does not exist.');
}

if (!existsSync(FAVICON_PATH)) {
  fail('dist/favicon.svg does not exist.');
}

const html = readFileSync(INDEX_PATH, 'utf8');

const cspMatch = html.match(
  /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"\s*\/?>/i,
);
if (!cspMatch) {
  fail('Missing Content-Security-Policy meta tag in dist/index.html.');
}

const csp = decodeHtmlEntities(cspMatch[1]);
const requiredDirectives = [
  "default-src 'self'",
  "connect-src 'self' blob:",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
];

for (const directive of requiredDirectives) {
  if (!csp.split(';').map((part) => part.trim()).includes(directive)) {
    fail(`CSP is missing required directive: ${directive}`);
  }
}

for (const forbidden of ['unsafe-inline', 'unsafe-eval', '*', 'http:', 'https:']) {
  if (csp.toLowerCase().includes(forbidden)) {
    fail(`CSP contains forbidden token: ${forbidden}`);
  }
}

if (!html.includes(`${BASE_PATH}assets/`)) {
  fail(`Built assets do not use expected base path ${BASE_PATH}assets/.`);
}

if (!html.includes(`${BASE_PATH}favicon.svg`)) {
  fail(`Favicon link does not use expected base path ${BASE_PATH}favicon.svg.`);
}

if (/<(script|link|img)[^>]+(src|href)="https?:\/\//i.test(html)) {
  fail('dist/index.html references an external URL.');
}

if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) {
  fail('dist/index.html contains an inline <script> tag.');
}

console.log('dist check passed: strict CSP, subpath assets, favicon, and zero external URLs.');
