# Deploying Haterz

Production: **https://haterz.williamtsikata.com** — GitHub Pages (repo `tsikatawill/haterz`), behind the Cloudflare proxy, which adds the security headers GitHub Pages cannot send.

## How a deploy happens

Push to `main` → `.github/workflows/pages.yml`:
`npm ci` → `npm test` → `npm run build` (with `VITE_BUILD_ID` = commit SHA) → upload `dist` → `actions/deploy-pages`.
Only first-party `actions/*` are used, each pinned to a full commit SHA. To bump one, resolve the new tag with
`gh api repos/actions/<name>/commits/<tag> --jq .sha` and update the SHA and the trailing comment together.

Open tabs keep running the version they started with; the new service worker takes over only after every Haterz tab is closed (R36).

## One-time setup (done once, in this order)

1. `gh auth refresh -s workflow` (lets `gh` push workflow files).
2. `gh repo create tsikatawill/haterz --public --source . --push` (Pages on the free plan needs a public repo; it holds no user data).
3. `gh api -X POST repos/tsikatawill/haterz/pages -f build_type=workflow`; first run must pass and `https://tsikatawill.github.io/haterz/` respond.
4. Verify the domain against takeover: GitHub → Settings → Pages → Verified domains → add `williamtsikata.com`; add the `_github-pages-challenge-tsikatawill` TXT record in Cloudflare; click Verify.
5. Cloudflare DNS: `CNAME haterz → tsikatawill.github.io`, **DNS only** (grey cloud). Then `gh api -X PUT repos/tsikatawill/haterz/pages -f cname=haterz.williamtsikata.com`.
6. Wait for `gh api repos/tsikatawill/haterz/pages --jq .https_certificate.state` = `approved`, then `gh api -X PUT repos/tsikatawill/haterz/pages -F https_enforced=true`.
7. Cloudflare rules, scoped to hostname `haterz.williamtsikata.com` only (never zone-wide):
   - Configuration Rule: SSL/TLS **Full (strict)**.
   - Response Header Transform Rule (set static):
     - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types haterz`
     - `X-Content-Type-Options: nosniff`
     - `Referrer-Policy: no-referrer`
     - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
     - `Strict-Transport-Security: max-age=31536000`
   - Single Redirect: `http://haterz.williamtsikata.com/*` → `https://haterz.williamtsikata.com/${1}`, 301, preserve query string.
   - Then switch the CNAME to **Proxied** (orange cloud).

## Verify after any infrastructure change

```sh
curl -sI https://haterz.williamtsikata.com/   # each R34 header exactly once + Strict-Transport-Security: max-age=31536000
curl -sI http://haterz.williamtsikata.com/    # 301, Location: https://haterz.williamtsikata.com/
```
Then in a browser: no CSP violations in the console; reload offline after one visit works; Add to Home Screen on iOS.

## Certificate renewal risk (read this if the site shows a 526)

GitHub's Let's Encrypt certificate is issued and renewed over plain DNS to GitHub. While the record is **Proxied**, GitHub cannot renew it, and when it expires Cloudflare (Full strict) returns **526**. Fix: set the CNAME to **DNS only**, wait until `gh api repos/tsikatawill/haterz/pages --jq .https_certificate.state` is `approved` again, then switch back to **Proxied**. While DNS-only, the security headers are missing — keep that window short.

## Deploy-trust controls (spec §9) — owner to confirm

- [ ] 2FA on the GitHub account and the Cloudflare account
- [ ] Pages environment `github-pages` deploys only from `main` (Settings → Environments → github-pages → Deployment branches)
- [x] CI installs with `npm ci` from the committed lockfile
- [x] No third-party actions; first-party actions pinned to SHAs
- [x] No preview deploys on the production origin (the workflow deploys only `main`)

Do not deploy, and avoid opening the app, while the record is DNS only: a service worker installed in that window
caches `/` without the security headers for the whole lifetime of that version.

## Cloudflare objects (zone williamtsikata.com)

- DNS `TXT _github-pages-challenge-tsikatawill` (GitHub domain verification)
- DNS `CNAME haterz → tsikatawill.github.io`, proxied
- Configuration Rules (existing zone ruleset): "Haterz: SSL Full (strict)" — host `haterz.williamtsikata.com`
- Response Header Transform Rules: "Haterz: R34 security headers + HSTS" — same host
- Single Redirects: "Haterz: http to https (301)" — same host, `not ssl`, path and query preserved

## Verification log

2026-12-11, commit a98c155 (first production deploy), checked through Cloudflare's edge (172.67.218.226):
- `GET https://haterz.williamtsikata.com/` → 200, `server: cloudflare`; CSP, X-Content-Type-Options, Referrer-Policy,
  Permissions-Policy and `Strict-Transport-Security: max-age=31536000` each present exactly once, values byte-identical to R34.
- `GET http://haterz.williamtsikata.com/foo?x=1` → 301, `Location: https://haterz.williamtsikata.com/foo?x=1`.
- Chromium: app renders; service worker controls the page after one reload; offline reload renders with the R34 headers;
  `data-build` = the deployed commit SHA.
- GitHub Pages certificate: approved, expires 2027-03-11; HTTPS enforced.
- **Open:** the zone's Bot Fight Mode (JavaScript detections) injects an inline `__CF$cv$params` script into the HTML.
  The CSP blocks it (3 console CSP errors per load, no effect on the app). Turning JS detections off is zone-wide.
- **Open:** iOS Add to Home Screen and spoken first point — check on the owner's iPhone.
