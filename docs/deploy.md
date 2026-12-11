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

## Verification log

(filled in after the first production deploy)
