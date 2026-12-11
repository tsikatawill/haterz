import type { Page } from '@playwright/test';

export const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types haterz";

export interface Violations {
  /** All CSP / Trusted Types violations and page errors seen so far, across navigations. */
  list(): Promise<string[]>;
}

/** Records securitypolicyviolation events in every document, plus uncaught page errors. Call before navigating. */
export async function watchViolations(page: Page): Promise<Violations> {
  const seen: string[] = [];
  await page.exposeFunction('__reportViolation', (v: string) => {
    seen.push(v);
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { __reportViolation(v: string): void }).__reportViolation(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  page.on('pageerror', (e) => seen.push(`pageerror: ${e.message}`));
  return { list: async () => [...seen] };
}
