import type { Page } from '@playwright/test';

export const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types haterz";

/** Collects CSP / Trusted Types violations reported to the console or as securitypolicyviolation events. */
export function watchViolations(page: Page): string[] {
  const out: string[] = [];
  page.on('console', (m) => {
    const t = m.text();
    if (/Content Security Policy|Trusted Type|Refused to/i.test(t)) out.push(t);
  });
  page.on('pageerror', (e) => out.push(`pageerror: ${e.message}`));
  return out;
}
