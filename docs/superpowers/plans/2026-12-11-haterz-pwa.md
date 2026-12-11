# Haterz PWA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the single-user, local-only Haterz PWA defined in `docs/spec.md`, and deploy it to `https://haterz.williamtsikata.com` on GitHub Pages behind Cloudflare.

**Architecture:** All rules live in a pure, framework-free core:
- `src/domain`: types, text rules, a strict validator and pure state operations.
- `src/store`: locked, versioned `localStorage` writes.
- `src/session`: queue, timer, speech, playback engine, records and recovery.
- `src/backup`: export, import and encryption.
- `src/boot`: launch guards.

Vitest tests the core directly, with in-memory fakes for `localStorage` and Web Locks. A thin Preact UI in `src/ui` calls the core, and Playwright tests it against `vite preview`, which serves the R34 headers. A hand-written service worker is generated at build time with a versioned shell list.

**Tech Stack:** TypeScript 5 (strict), Vite, Preact (the only runtime dependency), Vitest, Playwright (Chromium), Node 26 / npm. GitHub Actions deploys to Pages, and Cloudflare adds DNS, proxying, header Transform Rules and the redirect.

**Spec:** `docs/spec.md` (copied from `spec-harness/runs/haterz/final.md`, spec v2, judged 8.5). Rule ids (R1–R42) and acceptance criteria (AC1–AC69) below refer to it. Read the rules a task cites before starting the task.

## Global Constraints

- Runtime dependencies: `preact` only. Dev dependencies: `vite`, `@preact/preset-vite`, `typescript`, `vitest`, `@playwright/test`. Add nothing else without asking.
- Storage: only the `localStorage` keys `haterz:data` and `haterz:checkpoint` (R3, §4).
- Network: no requests except same-origin `GET`s for static files. No third-party scripts, styles, fonts, media, analytics or CDNs (R3, R34).
- User text is rendered only as text nodes. No `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `dangerouslySetInnerHTML`, `document.write`, `eval` or `new Function` anywhere in `src/` (R35, and Trusted Types in R34).
- No inline `<script>`, `<style>` or `style="…"` in HTML. Styles live in `src/ui/styles.css` only.
- Every text field is created through `TextInput` / `TextArea` from `src/ui/fields.tsx`:
  - `autocomplete="off" spellcheck="false" autocorrect="off" autocapitalize="off"`;
  - no `name` attribute;
  - never inside a `<form>` (R37).
- URLs are hash routes containing only static screen names and UUIDs. `document.title` is always `Haterz`. `history.state` holds only screen names and UUIDs (R37).
- Ids come from `crypto.randomUUID()`. Timestamps come from `new Date().toISOString()`. `local_date` is the device-local `YYYY-MM-DD`.
- Error messages are verbatim from the R2 table. The affirmation is verbatim `You are better than everyone you hate.`
- Every rule is enforced in `src/domain`, `src/store` or `src/session`, never only by disabling UI (§6 preamble).
- Supported browsers: the latest two versions of Safari (iOS and macOS), Chrome, Edge and Firefox (A11). Build target `es2022`.
- English only. Make no clinical claims in copy (§2).

## Review Focus

1. **iOS Start tap:** iOS Safari silences speech and Web Audio that start after an `await` in the tap handler. Expect `startSession` to unlock speech and the AudioContext synchronously, before its first `await`. The test is in Task 10.
2. **Double-tap on Save, Start or Confirm:** expect exactly one write and no spurious `STALE_DATA`. Buttons are disabled while their action is pending. The test is in Task 13.
3. **Leaving the play screen mid-session** (back button, edited hash): expect the session to keep running and the app to return to `#/play` while a session is `running` or `paused` in this tab. The test is in Task 14.
4. **Speech left over from an earlier page or session:** expect `speechSynthesis.cancel()` on boot and at Start, before the first `speak()`. The test is in Task 10.
5. **Long unbroken text** (a 500-code-point point with no spaces, or a label of 40 emoji) on a 320 px wide screen: expect it to wrap with no horizontal scroll. The test is in Task 14.

---

## File Structure

```
haterz/
  index.html                      app shell; no inline script/style
  vite.config.ts                  Preact preset, preview headers (R34), sw plugin, vitest config
  playwright.config.ts            webServer = build + preview on :4173, Chromium
  build/sw-plugin.ts              emits dist/sw.js from src/sw/sw.template.js with VERSION + SHELL
  scripts/make-icons.mjs          writes public/icon-192.png, icon-512.png, apple-touch-icon.png (zlib PNG encoder)
  scripts/make-ambient.mjs        synthesises a seamless 20 s drone WAV, converts it with afconvert to public/ambient.m4a
  public/                         manifest.webmanifest, icons, icon.svg, ambient.m4a, LICENSES.txt, CNAME
  src/main.tsx                    boot: guards, cancel speech, SW registration (TT policy), render App
  src/domain/types.ts             §4 types, constants, emptyState()
  src/domain/text.ts              normText, cpLen, key
  src/domain/errors.ts            AppError, messageFor (R2 table)
  src/domain/emoji.ts             EMOJI (64)
  src/domain/time.ts              nowIso, localDate
  src/domain/schema.ts            validateState (strict, R32 step 3), SchemaError, NewerVersionError
  src/domain/ops.ts               pure state operations (R8–R16, R39, §5)
  src/store/store.ts              Store: locked versioned writes, budget, delete/replace (R4, R5, R33, R38)
  src/store/kv.ts                 KV and Locks interfaces + browser adapters
  src/session/queue.ts            eligibility, snapshot, cycle/shuffle (R17, R19, R21)
  src/session/timer.ts            SessionTimer (R23, R24 tick gap)
  src/session/speech.ts           voice choice, timings, Speaker with watchdog (R22, R41)
  src/session/engine.ts           SessionEngine playback/state machine (R20–R26, R41)
  src/session/checkpoint.ts       read/write/remove Checkpoint
  src/session/records.ts          draftRecord, insertRecord, evictToFit, finalizeSession (R27, R29, R38)
  src/session/recovery.ts         recoverCheckpoint, recoverIfFree (R28)
  src/session/runner.ts           startSession: locks, recovery, checkpoint cadence, ports (R16, R18, F4)
  src/session/ports.ts            browser wake lock, ambient (Web Audio), media session
  src/stats.ts                    computeStats (R30)
  src/backup/crypto.ts            R42 envelope
  src/backup/export.ts            R31
  src/backup/import.ts            R32 file reading + parsing
  src/boot/guards.ts              checkGuards (R40), storageBannerNeeded (R6), swScriptURL (R34 TT policy)
  src/ui/…                        App, router, fields, Confirm, useAction, screens, styles.css
  src/sw/sw.template.js           service worker source (R36)
  tests/unit/**                   Vitest
  tests/unit/fakes.ts             MemoryKV, MemoryLocks, FakeSynth, fixed Ctx
  tests/e2e/**                    Playwright
  .github/workflows/pages.yml     CI test + deploy
```

---

### Task 1: Scaffold, static-rule guard, smoke e2e

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `playwright.config.ts`, `index.html`, `.gitignore`, `src/main.tsx`, `src/ui/App.tsx` (placeholder `<h1>Haterz</h1>`), `src/ui/styles.css`
- Test: `tests/unit/static-rules.test.ts`, `tests/e2e/smoke.spec.ts`

**Interfaces:**
- Produces:
  - npm scripts `dev`, `build` (`tsc --noEmit && vite build`), `preview` (`vite preview --port 4173 --strictPort`), `test` (`vitest run`), `e2e` (`playwright test`), `assets`.
  - `PREVIEW_HEADERS: Record<string,string>`, exported from `vite.config.ts`: the four R34 headers verbatim.

- [ ] **Step 1: Write the failing tests**

```ts
// static-rules.test.ts: scans every file under src/ and index.html
test('no HTML-injection sinks in src', () => expect(grep(/innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML|document\.write|\beval\(|new Function/)).toEqual([]))
test('no <form> or name= on inputs in src', () => expect(grep(/<form\b|\bname=/)).toEqual([]))
test('index.html has no inline script, style element or style attribute', ...)
test('no localStorage key other than haterz:data / haterz:checkpoint', ...) // grep string literals starting 'haterz:' → only those two, plus lock names 'haterz:state' and 'haterz:session'
// smoke.spec.ts
test('app loads under R34 headers with no CSP violations', async ({ page }) => {
  const resp = await page.goto('/'); expect(resp!.headers()['content-security-policy']).toBe(CSP)
  await expect(page).toHaveTitle('Haterz'); expect(cspViolations).toEqual([]) // collected via console 'Refused to' messages
})
```

- [ ] **Step 2: Run the tests and confirm they fail**, with `npm test && npm run e2e`. The scaffold is missing, so both fail.
- [ ] **Step 3: Scaffold.**
  - Install with `npm i preact` and `npm i -D vite @preact/preset-vite typescript vitest @playwright/test`, then `npx playwright install chromium`.
  - `tsconfig`: `strict`, `jsx: react-jsx`, `jsxImportSource: preact`, lib `ES2022, DOM, DOM.Iterable`.
  - Vitest: `include: ['tests/unit/**/*.test.ts']`, `environment: 'node'`.
  - Vite: `build.target 'es2022'`, `build.modulePreload.polyfill false`, `preview.headers = PREVIEW_HEADERS`.
  - Playwright: `webServer: { command: 'npm run build && npm run preview', port: 4173 }`, `baseURL http://localhost:4173`.
  - `.gitignore`: `node_modules dist test-results playwright-report`.
- [ ] **Step 4: Run both suites and confirm they pass.**
- [ ] **Step 5: Commit** with `git add -A && git commit -m "chore: scaffold Vite + Preact + tests with CSP preview headers"`.

---

### Task 2: Domain core: types, text, errors, emoji, time

**Files:**
- Create: `src/domain/types.ts`, `src/domain/text.ts`, `src/domain/errors.ts`, `src/domain/emoji.ts`, `src/domain/time.ts`
- Test: `tests/unit/domain/text.test.ts`, `tests/unit/domain/errors.test.ts`, `tests/unit/helpers.ts`

**Interfaces:**
- Produces (`types.ts`):
  - Types for `Person`, `Point`, `Group`, `SessionRecord`, `Settings`, `State` and `Checkpoint`, with fields and enums exactly as in §4. `State.state_id: string | null`.
  - `COLOURS` (readonly tuple of the 8, in §4 order) and `type Colour`; `TargetType`; `Outcome`.
  - `DATA_KEY = 'haterz:data'`, `CHECKPOINT_KEY = 'haterz:checkpoint'`.
  - `LIMITS = { persons: 100, pointsPerPerson: 50, groups: 20, sessions: 1000, labelMax: 40, nameMax: 40, pointMax: 500, groupMembers: 100, budget: 2_400_000 }`.
  - `DEFAULT_SETTINGS = { ambient_sound: false, last_duration_seconds: 300, storage_banner_dismissed: false }`.
  - `emptyState(): State` → `{schema_version: 1, state_id: null, rev: 0, next_seq: 1, persons: [], points: [], groups: [], sessions: [], settings: {...DEFAULT_SETTINGS}}`.
- Produces (`text.ts`): `normText(s) = s.normalize('NFC').trim()`, `cpLen(s) = [...s].length`, `key(s) = s.toUpperCase().toLowerCase().normalize('NFC')`.
- Produces (`errors.ts`):
  - `type ErrorCode`: the 10 R2 codes.
  - `class AppError extends Error { code: ErrorCode; fields: string[]; limit?: 'people'|'points'|'groups'; archived?: boolean; reason?: string }`, with constructor `(code, opts?)`.
  - `messageFor(e: AppError): string`.
- Produces (`emoji.ts`): `EMOJI: readonly string[]`, 64 distinct single-grapheme emoji of the implementer's choice.
- Produces (`time.ts`): `nowIso(): string`, `localDate(d = new Date()): string`, which gives the device-local `YYYY-MM-DD`.
- Produces (`tests/unit/helpers.ts`): `expectAppError(fn: () => unknown, code: ErrorCode, extra?: Partial<AppError>)`, plus an async variant `expectAppErrorAsync`.

- [ ] **Step 1: Write the failing tests**

```ts
expect(key('Straße')).toBe(key('STRASSE')); expect(key('Kevin')).toBe(key('kevin'))
expect(normText('  Renée ')).toBe('Renée'); expect(cpLen('😀'.repeat(40))).toBe(40)
expect(messageFor(new AppError('LIMIT_REACHED', { limit: 'points' }))).toBe('Limit reached: 50 points.')
expect(messageFor(new AppError('INVALID_STATE', { archived: true }))).toBe('Restore this person first.')
expect(messageFor(new AppError('INVALID_STATE'))).toBe("This action isn't available now.")
expect(messageFor(new AppError('IMPORT_INVALID', { reason: 'File is larger than 10 MB' }))).toBe("Can't import: File is larger than 10 MB.")
// one assertion per remaining R2 row, verbatim
expect(EMOJI.length).toBe(64); expect(new Set(EMOJI).size).toBe(64)
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/domain` and confirm the tests fail because the modules are missing.
- [ ] **Step 3: Implement the five modules** to the interfaces above.
- [ ] **Step 4: Run the tests again and confirm they pass.**
- [ ] **Step 5: Commit** with message `feat(domain): types, text keys, error messages`.

---

### Task 3: Strict state validator (R32 step 3, R40 step 4)

**Files:**
- Create: `src/domain/schema.ts`
- Test: `tests/unit/domain/schema.test.ts`, `tests/unit/fixtures.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces:
  - `class SchemaError extends Error { path: string }`, with message `` `${path} is invalid` ``.
  - `class NewerVersionError extends Error {}`.
  - `validateState(raw: unknown): State`. It returns a new State built only from known fields, with all text `normText`-ed.
  - In `fixtures.ts`: `validState(): State`, a small valid State with 2 persons, 3 points, 1 group and 2 records, which other tests reuse.
- Checking order, so that "first failing path" is deterministic:
  1. The top level must be a plain object, else path `(root)`.
  2. `schema_version > 1` throws `NewerVersionError`; any other value ≠ 1 fails on `schema_version`.
  3. For each object, unknown keys come first, in `Object.keys` order. This includes `__proto__`, `constructor` and `prototype` as own keys.
  4. Then known fields, in §4 table order. Arrays are checked in index order.
  5. Cross-entity checks run last. They report the path of the later offender, for example `persons[1].label` for a duplicate key, or `points[50]` for a person's 51st point.
- Settings: missing fields take defaults; unknown fields are invalid.
- Stored and imported data both require `state_id` as a UUID v4 and `rev ≥ 1`.
- Checks: every §4 constraint and invariant (including `created_at ≤ updated_at`, distinct ids, the `outcome` iff rule, `person` ⇒ exactly 1 id with `group_id` null, `everyone` ⇒ `group_id` null, and seq values unique and `< next_seq`), plus R8–R14, R29 (≤ 1000 records) and reference resolution.
- UUID v4 regex: `/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/`. Timestamp regex: `/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/`.

- [ ] **Step 1: Write the failing tests**

```ts
test('accepts validState and returns fresh objects', () => { const out = validateState(JSON.parse(JSON.stringify(validState()))); expect(out).toEqual(validState()) })
test('__proto__ key rejected, no pollution (AC52)', () => { expectSchemaPath(withKey('persons[0]', '__proto__', {x:1}), 'persons[0].__proto__'); expect(({} as any).x).toBeUndefined() })
test('unknown key nickname (AC52)', ...)            // path persons[0].nickname
test('labels "Kevin" and "kevin " (AC52)', ...)      // path persons[1].label
test('record elapsed_seconds 5 (AC52)', ...)         // path sessions[0].elapsed_seconds
test('person record with 2 person_ids (AC52)', ...)  // path sessions[0].person_ids
test('colour pink / emoji not in list (AC9)', ...)   // persons[0].colour / persons[0].emoji
test('schema_version 2 → NewerVersionError', ...)
test('missing settings fields take defaults; extra settings key invalid', ...)
test('top-level [] → (root)', ...)
```

- [ ] **Step 2: Run** the tests and confirm they fail.
- [ ] **Step 3: Implement `validateState`** with small per-entity checkers. Each builds its output object field by field, which means `Object.create(null)` is never needed.
- [ ] **Step 4: Run** the tests and confirm they pass.
- [ ] **Step 5: Commit** with message `feat(domain): strict state validator`.

---

### Task 4: Pure state operations (R8–R16, R39, §5)

**Files:**
- Create: `src/domain/ops.ts`
- Test: `tests/unit/domain/ops.test.ts`

**Interfaces:**
- Consumes: Tasks 2 and 3 (`validState` fixture).
- Produces:
  - `interface Ctx { now: string; uuid: () => string }`.
  - `interface PersonInput { label: string; emoji: string | null; colour: Colour }`.
  - Functions that return `State`, or `{ state, id }` where noted. Inputs are never mutated.
    - `createPerson(s, ctx, input) → {state, id}`; `editPerson(s, ctx, id, input)`; `archivePerson(s, ctx, id)`; `restorePerson(s, ctx, id)`; `deletePerson(s, ctx, id)`
    - `addPoint(s, ctx, personId, text) → {state, id}`; `editPoint(s, ctx, pointId, text)`; `deletePoint(s, ctx, pointId)`
    - `createGroup(s, ctx, name) → {state, id}`; `renameGroup(s, ctx, id, name)`; `deleteGroup(s, ctx, id)`; `addMember(s, ctx, groupId, personId)`; `removeMember(s, ctx, groupId, personId)`
    - `clearHistory(s)`; `setAmbient(s, on: boolean)`; `setLastDuration(s, seconds)`; `dismissStorageBanner(s)`
  - `parseDuration(minutes: string | number): number`. It returns seconds. Valid inputs are the presets `[1, 3, 5, 10, 20]` or an integer 1–60; anything else throws `VALIDATION_FAILED` with fields `['duration']` (R16).
- Errors:
  - A missing entity id throws `INVALID_STATE` (generic).
  - An archived-person edit throws `INVALID_STATE` with `archived: true` (R10).
  - Field names in `VALIDATION_FAILED` are `label`, `emoji`, `colour`, `text`, `name`, `duration`.
  - `rev` and `state_id` are left untouched; Store owns them.

- [ ] **Step 1: Write the failing tests** (one `test` per line below, with these exact values)

```ts
// AC1: label '   ' and 'x'.repeat(41) → VALIDATION_FAILED ['label']; 'x'.repeat(40) ok
// AC8: 'kevin ' vs Kevin → DUPLICATE_LABEL; 'STRASSE' vs 'Straße' → DUPLICATE_LABEL; editPerson(Kevin → 'KEVIN') ok
// AC65: 'Renée' vs stored 'Renée' → DUPLICATE_LABEL; created labels stored NFC
// AC9: colour 'pink' → VALIDATION_FAILED ['colour']; emoji '🦄x' → ['emoji']
// AC10: 60 active + 40 archived → createPerson LIMIT_REACHED limit 'people'
// AC11: archived P: addPoint/editPoint/deletePoint/editPerson → INVALID_STATE archived:true, state unchanged; addMember/removeMember succeed
// AC12: deletePerson(P): P + 3 points gone; G.person_ids lacks P; S1 (only P) deleted; S2 person_ids [Q]
// AC14: 51st point → LIMIT_REACHED 'points'; 501-cp text → VALIDATION_FAILED ['text']
// R12: addPoint seq === old next_seq and next_seq + 1; editPoint keeps seq, updates updated_at
// AC16: deletePoint(a) → a absent from points; a later snapshotQueue (Task 7) excludes it
// AC17: 'work' vs 'Work' → DUPLICATE_NAME; 21st group → LIMIT_REACHED 'groups'; addMember twice → stored once
// AC18: deleteGroup(G) sets group_id null on S; persons and points intact
// AC47: archive sets archived_at; restore clears it; restore of active → INVALID_STATE
// AC58/R39: clearHistory empties sessions, keeps persons, points, groups, next_seq
// R16 (AC19): parseDuration('0'), '61', '2.5' → VALIDATION_FAILED ['duration']; parseDuration(20) → 1200
```

- [ ] **Step 2: Run** the tests and confirm they fail.
- [ ] **Step 3: Implement `ops.ts`.** Each op validates, then returns a structurally new State. `updated_at` and `archived_at` take `ctx.now`.
- [ ] **Step 4: Run** the tests and confirm they pass.
- [ ] **Step 5: Commit** with message `feat(domain): state operations with R8–R16 guards`.

---

### Task 5: Store with locks, versioning and budget (R4, R5, R33, R38)

**Files:**
- Create: `src/store/kv.ts`, `src/store/store.ts`
- Test: `tests/unit/store/store.test.ts`, `tests/unit/fakes.ts`

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces (`kv.ts`):
  - `interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }`.
  - `interface Locks { request<T>(name: string, opts: { ifAvailable?: boolean }, cb: (lock: object | null) => T | Promise<T>): Promise<T> }`.
  - `browserKV()` and `browserLocks()`, wrapping `window.localStorage` and `navigator.locks`.
- Produces (`store.ts`):
  - `interface Base { state_id: string | null; rev: number }`.
  - `class StorageFailure extends Error {}`.
  - `class UnreadableStateError extends Error {}`, thrown when stored data fails `JSON.parse` or `validateState`, or is from a newer version. The UI responds by running guards.
  - `serializedLength(s: State): number`, equal to `JSON.stringify(s).length`.
  - `readStoredState(kv): State`. An absent key gives `emptyState()`.
  - `class Store`:
    - `constructor(kv: KV, locks: Locks, uuid = () => crypto.randomUUID())`.
    - `get state(): State`, `base(): Base`, `subscribe(fn): () => void`, `reload(): void`.
    - `edit<T>(base: Base, change: (s: State) => State | { state: State; result: T }): Promise<T | undefined>`. This is the Owner edit: base check → `STALE_DATA`; budget or `setItem` failure → `STORAGE_FULL`.
    - `system(change: (s: State) => State | null, opts?: { evictFor?: string }): Promise<boolean>`. `false` means `change` returned null. On a budget or `setItem` failure it throws `StorageFailure`. `evictFor` names the record id to keep when evicting for R38.
    - `replaceAll(base: Base, next: State): Promise<void>`. This is the import write. It takes `haterz:session` with `ifAvailable` (rejecting with `SESSION_ACTIVE` if unavailable) and then `haterz:state`; checks the base; sets a new `state_id`; sets `rev = stored.rev + 1`; and enforces the budget.
    - `deleteEverything(): Promise<void>`, per R33: session lock with `ifAvailable` (`SESSION_ACTIVE` if unavailable), then the state lock, then removes both keys; in-memory state becomes `emptyState()`.
  - `evictToFit(s: State, keepId: string): State | null`, which removes records by ascending `seq`, excluding `keepId`, until `serializedLength ≤ 2_400_000`. It returns null if the State can't fit.
- Write algorithm (shared by `edit`, `system` and `replaceAll`):
  1. Inside `locks.request('haterz:state', {}, …)`, call `readStoredState`.
  2. Owner writes only: compare `(state_id, rev)` with the base.
  3. Apply the change.
  4. Set `rev = stored.rev + 1`; if `stored.state_id === null`, set `state_id = uuid()`.
  5. Check the budget, then call `setItem`.
  6. On any failure, set `this.state = readStoredState(kv)` and notify, then throw.
- Produces (`tests/unit/fakes.ts`):
  - `MemoryKV`, with `failOn(key | null)` to make `setItem` throw `QuotaExceededError` for that key, and `emitTo(listener)` to simulate `storage` events.
  - `MemoryLocks`, implementing Web Locks semantics: exclusive, FIFO, and `ifAvailable` → `cb(null)` when held. Two `Store`s sharing one `MemoryKV` and one `MemoryLocks` act as two tabs.
  - `fixedCtx(now?)`.
  - `stateOfLength(n): State`, a valid State whose `serializedLength` is exactly `n` (it pads the last point's text).

- [ ] **Step 1: Write the failing tests**

```ts
test('first write on absent key: new state_id, rev 1')
test('AC4: B base (S,7); A edits p → rev 8; B.edit(base) → STALE_DATA; stored p has A text')
test('AC49: B frozen at (S1,3); A deleteEverything + 3 writes → (S2,3); B edit → STALE_DATA; no deleted content stored')
test('AC50: A.system(record) after B rename → record written, rename kept, no error')
test('AC5: kv.failOn(DATA_KEY) → STORAGE_FULL; store.state equals stored state; stored unchanged')
test('AC54: stateOfLength(2_399_900) + addPoint 500 cp → STORAGE_FULL')
test('AC43 data: deleteEverything removes both keys; state = emptyState()')
test('AC42 data: deleteEverything while other store holds haterz:session → SESSION_ACTIVE')
test('AC41: replaceAll(file with state_id X rev 99) on rev 12 → state_id ≠ X, rev 13, content equal')
test('evictToFit removes lowest seq first, never keepId; returns null when impossible')
```

- [ ] **Step 2: Run** the tests and confirm they fail.
- [ ] **Step 3: Implement `kv.ts`, `store.ts` and `fakes.ts`.**
- [ ] **Step 4: Run** the tests and confirm they pass.
- [ ] **Step 5: Commit** with message `feat(store): locked versioned writes, budget, delete/replace`.

---

### Task 6: Checkpoint, records and recovery (R27–R29, R38, R5)

**Files:**
- Create: `src/session/checkpoint.ts`, `src/session/records.ts`, `src/session/recovery.ts`
- Test: `tests/unit/session/records.test.ts`, `tests/unit/session/recovery.test.ts`

**Interfaces:**
- Consumes: Task 5 (`Store`, `KV`, `Locks`, `StorageFailure`, `evictToFit`).
- Produces (`checkpoint.ts`):
  - `readCheckpoint(kv): Checkpoint | null`. Unparseable or invalid data counts as null and is removed.
  - `writeCheckpoint(kv, cp): boolean`, which returns false if `setItem` throws.
  - `removeCheckpoint(kv): void`.
- Produces (`records.ts`):
  - `interface RecordDraft { id; started_at; local_date; target_type; group_id; person_ids; planned_seconds; elapsed_ms: number }`.
  - `draftRecord(s: State, d: RecordDraft): Omit<SessionRecord, 'seq'> | null`, per R27:
    - `elapsed_seconds = min(planned, floor(ms / 1000))`;
    - returns null if `< 10`, if no `person_ids` still exist, or if a record with that id exists;
    - filters `person_ids` to existing persons and sets `group_id` to null if the group is gone;
    - `outcome` is `completed` iff `elapsed_seconds === planned_seconds`.
  - `insertRecord(s, rec): State`: `seq = next_seq`, `next_seq + 1`, and per R29 removes the lowest `seq` first if there are already 1000 records.
  - `finalizeSession(store, kv, d, mode: 'live' | 'recovery'): Promise<'recorded' | 'skipped' | 'failed'>`. It calls `store.system(s => { const r = draftRecord(s, d); return r && insertRecord(s, r) }, { evictFor: d.id })`.
    - On `recorded` or `skipped`, it removes the Checkpoint.
    - On `StorageFailure`, it returns `failed` and keeps the Checkpoint in `live` mode or removes it in `recovery` mode (R5).
- Produces (`recovery.ts`):
  - `recoverCheckpoint(store, kv): Promise<'none' | 'recorded' | 'skipped' | 'failed'>`. The caller must hold `haterz:session`. It maps the Checkpoint to a RecordDraft and calls `finalizeSession(…, 'recovery')`.
  - `recoverIfFree(store, kv, locks): Promise<'busy' | 'none' | 'recorded' | 'skipped' | 'failed'>`. It requests `haterz:session` with `ifAvailable`; if granted it recovers and releases the lock, otherwise it returns `busy`.

- [ ] **Step 1: Write the failing tests**

```ts
test('AC32: ended at 9 s → skipped, no record; 125.7 s → ended_early 125; only person deleted mid-session → skipped')
test('AC26/R27: elapsed_ms 60000 planned 60 → completed 60')
test('AC33: checkpoint elapsed_ms 45000 → record ended_early 45, checkpoint removed')
test('AC34: other store holds haterz:session → recoverIfFree returns busy, checkpoint untouched, no record')
test('AC35: record (completed,300) exists, checkpoint running 297000 → still one record, completed 300, checkpoint removed')
test('AC36: 1000 records → insert removes lowest seq, count 1000')
test('AC55: state 100 units under budget with 50 records → oldest removed until new record fits; new record stored')
test('AC56: stateOfLength(2_399_990) no records → live finalize "failed", checkpoint kept; recovery finalize "failed", checkpoint removed')
```

- [ ] **Step 2: Run** the tests and confirm they fail.
- [ ] **Step 3: Implement the three modules.**
- [ ] **Step 4: Run** the tests and confirm they pass.
- [ ] **Step 5: Commit** with message `feat(session): records, checkpoint, recovery`.

---

### Task 7: Queue, shuffle and stats (R17, R19, R21, R30)

**Files:**
- Create: `src/session/queue.ts`, `src/stats.ts`
- Test: `tests/unit/session/queue.test.ts`, `tests/unit/stats.test.ts`

**Interfaces:**
- Produces (`queue.ts`):
  - `type Target = { type: 'person'; personId: string } | { type: 'group'; groupId: string } | { type: 'everyone' }`.
  - `interface QueueItem { personId: string; label: string; text: string }`.
  - `interface Queue { target_type: TargetType; group_id: string | null; person_ids: string[]; items: QueueItem[] }`.
  - `AFFIRMATION = 'You are better than everyone you hate.'`
  - `isEligible(s, t): boolean`.
  - `snapshotQueue(s, t): Queue`. It throws `NO_POINTS` if the target is ineligible, and `INVALID_STATE` if the target is missing. Items come from eligible points (active persons only) sorted by ascending `seq`, with text and labels copied. `person_ids` are the distinct persons contributing items, in item order.
  - `buildCycle(q, randInt: (n: number) => number): string[]`:
    - `person` target: item texts in order.
    - Otherwise, a Fisher–Yates shuffle over a copy: `for (i = n-1; i >= 1; i--) { j = randInt(i+1); swap(i, j) }`, then each item is mapped to `` `${label}: ${text}` ``.
  - `cryptoRandInt(n): number`, using rejection sampling over `crypto.getRandomValues(new Uint32Array(1))`.
- Produces (`stats.ts`): `computeStats(s, today: string): { total: number; minutes: number; perPerson: Record<string, number>; currentStreak: number; longestStreak: number }` (R30). Also `historyOrder(s): SessionRecord[]`, sorted by `seq` descending.

- [ ] **Step 1: Write the failing tests**

```ts
test('AC20: person 0 points, group whose active member has 0 points, all-archived group → isEligible false; snapshot → NO_POINTS')
test('AC24: P(3)+Q(2) group; randInt stub sequence → cycle equals hand-computed Fisher–Yates order; each "{label}: {text}" once')
test('AC22: snapshot then editPoint in state → queue text unchanged')
test('AC15/AC68: person cycle = a, b(edited), c by seq even with created_at out of order')
test('AC37: today 2026-12-11; 12-08 59s, 12-09 30s, 12-11 60s → total 3, minutes 2, current 1, longest 2')
test('AC38: 12-09, 12-10 only → current 2')
test('AC67: [P], [P,Q], [Q] → P 2, Q 2')
test('AC68: historyOrder puts higher seq first despite earlier started_at')
```

- [ ] **Step 2: Run** the tests and confirm they fail.
- [ ] **Step 3: Implement both modules.** Streak dates step day by day on `YYYY-MM-DD` strings using UTC date arithmetic on the date parts, so DST changes don't affect them.
- [ ] **Step 4: Run** the tests and confirm they pass.
- [ ] **Step 5: Commit** with message `feat(session): queue, shuffle, stats`.

---

### Task 8: Timer and speech (R22, R23, R24 tick gap, R41)

**Files:**
- Create: `src/session/timer.ts`, `src/session/speech.ts`
- Test: `tests/unit/session/timer.test.ts`, `tests/unit/session/speech.test.ts`; add `FakeSynth` to `tests/unit/fakes.ts`

**Interfaces:**
- Produces (`timer.ts`): `class SessionTimer`:
  - `constructor(plannedSeconds: number, elapsedMs = 0)`.
  - `get elapsedMs()`.
  - `run(now)`, which sets `lastTick = now`, and `stop()`.
  - `tick(now): 'ok' | 'gap' | 'done'`. A delta of more than 2000 ms adds nothing and returns `gap`; `done` means `elapsedMs ≥ plannedSeconds * 1000`.
  - `measureAt(now): number`, the elapsed time including the partial interval since the last tick, ignored if it is more than 2000 ms.
  - `remainingLabel(): string`, the `mm:ss` of `ceil(planned − elapsed/1000)`.
- Produces (`speech.ts`):
  - `interface SynthLike { speak(u); cancel(); getVoices(): VoiceLike[]; addEventListener('voiceschanged', fn) }`.
  - `interface VoiceLike { localService: boolean; lang: string; default: boolean; name: string }`.
  - `pickVoice(voices)`: take the `default` voice if it qualifies, otherwise the first voice with `localService === true` and `lang.startsWith('en')`, otherwise null.
  - `loadVoices(synth, waitMs = 2000): Promise<VoiceLike[]>`. It returns immediately if voices are already loaded; otherwise it waits for `voiceschanged` up to `waitMs`.
  - `displaySeconds(text) = max(3, ceil(cpLen / 15))`; `endTimeoutSeconds(text) = max(10, ceil(cpLen / 5))`.
  - `type SayResult = 'ended' | 'stalled' | 'failed' | 'interrupted' | 'cancelled'`.
  - `class Speaker { constructor(synth, voice, makeUtterance: (text) => UtteranceLike); say(text): Promise<SayResult>; cancel(): void }`, with rate, pitch and volume 1.0.
    - Watchdog: no `start` within 3 s → cancel and resolve `stalled`; no `end` or `error` within `endTimeoutSeconds` of `start` → cancel and resolve `stalled`.
    - Errors with `interrupted` or `audio-busy` → `interrupted`; any other error → `failed`.
    - Any error or `end` while the Speaker's own `cancel()` is in progress → `cancelled`.

- [ ] **Step 1: Write the failing tests**

```ts
test('AC26: run(0); ticks every 250 to 59200 → remainingLabel "00:01"; tick(60000) → done')
test('AC29: tick at 1000 then 31000 → "gap", elapsed stays 1000')
test('AC69: last tick 59900, measureAt(60100) → 60100')
test('AC66: [local en-GB, local en-US default] → en-US; remote-only → null; empty then voiceschanged at 1500 → resolves with voices; none by 2000 → []; preloaded → no wait')
test('AC25/AC64: displaySeconds of 100 cp = 7; of AFFIRMATION = 3; endTimeoutSeconds 300 cp = 60, 500 cp = 100')
test('AC62: start but no end → stalled at 60 s after start; no start → stalled at 3 s; cancel() called each time')
test('AC63: error synthesis-failed → failed; interrupted → interrupted; error after own cancel → cancelled')
```

- [ ] **Step 2: Run** the tests and confirm they fail.
- [ ] **Step 3: Implement both modules.**
- [ ] **Step 4: Run** the tests and confirm they pass.
- [ ] **Step 5: Commit** with message `feat(session): timer and speech with watchdog`.

---

### Task 9: Session engine (R20–R26, R41)

**Files:**
- Create: `src/session/engine.ts`
- Test: `tests/unit/session/engine.test.ts`

**Interfaces:**
- Consumes: Tasks 7 and 8.
- Produces:
  - `interface EnginePorts { speaker: Speaker | null; wakeLock: { acquire(): void; release(): void }; ambient: { play(): void; pause(): void; fadeOut(ms: number): void }; onChange(): void; onEnd(outcome: Outcome, elapsedMs: number): void }`.
  - `class SessionEngine`:
    - `constructor(o: { plannedSeconds: number; queue: Queue; randInt: (n: number) => number; ports: EnginePorts; ambient: boolean })`.
    - Read-only `status: 'running' | 'paused' | 'completed' | 'ended_early'`, `currentText: string | null`, `textOnly: boolean`, `banner: 'text-only' | null`, `elapsedMs`, `remainingLabel()`.
    - `start(now)`, `tick(now)`, `pause(now)`, `resume(now)`, `end(now)`.
  - `start` with `speaker === null` begins in text-only mode with banner `text-only` (R22).
- Scheduling: all playback deadlines are measured in **session elapsed ms**, never wall time. A pause therefore freezes gaps and display times.
  - `upcoming` is refilled with `[AFFIRMATION, ...buildCycle()]` whenever it is empty.
  - The present phase:
    - Voice mode: `speaker.say(text)`.
    - Text-only mode: `showUntil = elapsed + displaySeconds * 1000`.
  - The gap phase: `gapUntil = elapsed + 8000`. A result from a superseded `say` is ignored, using a token.
  - Speaker results:
    - `stalled`: count it; the second stall switches to text-only from the next item.
    - `failed`: switch to text-only from the next item.
    - `interrupted`: pause.
    - `ended` or `stalled`: begin the gap.
  - Ticks:
    - `tick` returning `gap`: pause.
    - `done`: complete. Cancel speech, `ambient.fadeOut(2000)`, `wakeLock.release()`, then `onEnd('completed', elapsed)`.
  - `pause`: stop the timer, cancel speech, `ambient.pause()`, `wakeLock.release()`. If the pause came mid-present, mark the item to restart.
  - `resume`: run the timer, `wakeLock.acquire()`, `ambient.play()`. A marked item restarts in full, including its full display time in text-only mode. A gap continues with its remaining time.
  - `end(now)`: if `measureAt(now) ≥ planned`, complete; otherwise `ended_early`, which cancels speech, pauses ambient, releases the wake lock and calls `onEnd`.
  - `ambient.play()` is called only when the `ambient` option is true.
  - `onChange` fires on every status change and every item change.

- [ ] **Step 1: Write the failing tests.** They use a `FakeSpeaker` whose `say` returns a controllable promise, and drive `tick(now)` in steps of 250 ms.

```ts
test('AC23: points a,b → spoken A,a,b,A,a,b…; each next say starts 8000±250 ms after previous ends; currentText stays during gap')
test('single-point target alternates A and the point')
test('AC26: 1-min session; tick(60000) mid-utterance → speaker.cancel, status completed, onEnd(completed, 60000), ambient.fadeOut(2000)')
test('AC27: pause on hidden → cancel called, elapsed frozen, stays paused until resume')
test('AC28: pause mid-item → resume re-says same text; pause 3000 into gap → next say 5000±250 after resume')
test('AC64: text-only, 100-cp item, pause 4 s in → after resume shown 7000 ms before gap; affirmation shown 3000 ms')
test('AC30: acquire on start and resume, release on pause and end; none between visible and resume')
test('AC31: ambient true → play on start/resume, pause on pause; false → never play')
test('R41: second stall → textOnly true from next item, banner text-only, no further say; failed → same')
test('AC69: end at measureAt 60100 with planned 60 → completed')
test('speaker null → text-only from start with banner')
```

- [ ] **Step 2: Run** the tests and confirm they fail.
- [ ] **Step 3: Implement `SessionEngine`.**
- [ ] **Step 4: Run** the tests and confirm they pass.
- [ ] **Step 5: Commit** with message `feat(session): playback engine`.

---

### Task 10: Session runner and browser ports (R16, R18, R25, R26, R28, R37 media session, F4)

**Files:**
- Create: `src/session/runner.ts`, `src/session/ports.ts`
- Test: `tests/unit/session/runner.test.ts`

**Interfaces:**
- Consumes: Tasks 4–9.
- Produces (`ports.ts`):
  - `browserWakeLock()`: requests `navigator.wakeLock.request('screen')` and swallows missing APIs and errors.
  - `createAmbient(url = '/ambient.m4a')`:
    - returns `{ unlock(): void; play(); pause(); fadeOut(ms) }`;
    - an AudioContext is created lazily in `unlock`, which also calls `resume()` synchronously;
    - the buffer is fetched and decoded on first `play`;
    - looping buffer source → GainNode at 0.3; `fadeOut` uses `linearRampToValueAtTime(0, t + ms / 1000)`.
  - `setMediaSession(nav)`: sets `navigator.mediaSession.metadata = new MediaMetadata({ title: 'Haterz' })` when available.
- Produces (`runner.ts`):
  - `interface RunnerEnv { kv: KV; locks: Locks; store: Store; synth: SynthLike | null; ports: { wakeLock; ambient; mediaSession: () => void }; now: () => number; nowIso: () => string; localDate: () => string; uuid: () => string; randInt: (n: number) => number; setInterval; clearInterval }`.
  - `interface ActiveSession { id: string; engine: SessionEngine; subscribe(fn: () => void): () => void; checkpointBanner: boolean; done: Promise<'recorded' | 'skipped' | 'failed'> }`.
  - `startSession(env, target: Target, minutes: string | number): Promise<ActiveSession>`. Steps, in this exact order:
    1. **Synchronously:** `parseDuration` (`VALIDATION_FAILED`) and `isEligible` (`NO_POINTS`); then `env.synth?.cancel()`, `env.ports.ambient.unlock()`, and speak a zero-length utterance to unlock speech.
    2. Request `haterz:session` with `ifAvailable`; if it isn't granted, throw `SESSION_ACTIVE`. The lock callback awaits the session's end promise, so the lock is held until the session ends (R18).
    3. Call `recoverCheckpoint`.
    4. Call `store.system(s => setLastDuration(s, seconds))`, ignoring `StorageFailure` (R5).
    5. Call `snapshotQueue`.
    6. Load voices via `loadVoices` + `pickVoice`. With no voice, `speaker` is null.
    7. Write the Checkpoint. A write failure sets `checkpointBanner = true` once per session.
    8. Call `setMediaSession`; create the engine with `ambient: store.state.settings.ambient_sound`; then `engine.start(now)`.
    9. Tick every 250 ms. Write the Checkpoint every 5000 ms and on every `onChange` while the session is `running` or `paused`.
    10. On `onEnd`, stop the intervals, call `finalizeSession(…, 'live')`, then release the lock.

- [ ] **Step 1: Write the failing tests.** They use fakes plus a fake interval clock.

```ts
test('AC21: session in runner A → startSession in B (same MemoryLocks) → SESSION_ACTIVE')
test('Review Focus 1/4: ambient.unlock, synth.cancel and the unlock speak are called before locks.request (call-order spy)')
test('AC51: orphan checkpoint elapsed 45000 from crashed tab → B starts → record ended_early 45 for old id; checkpoint holds B id')
test('AC57: kv.failOn(CHECKPOINT_KEY) → session runs 30 s; checkpointBanner true, set once')
test('AC57: setItem fails for DATA_KEY at start → session still starts')
test('checkpoint written every 5000 ms and on pause; status mirrored')
test('end → record written, checkpoint removed, lock released (a new startSession succeeds)')
test('mediaSession set with title Haterz only')
test('AC19: preset 20 saved → store.state.settings.last_duration_seconds 1200')
```

- [ ] **Step 2: Run** the tests and confirm they fail.
- [ ] **Step 3: Implement `ports.ts` and `runner.ts`.**
- [ ] **Step 4: Run** the tests and confirm they pass.
- [ ] **Step 5: Commit** with message `feat(session): runner with locks, checkpoints, ports`.

---

### Task 11: Backup export, import and encryption (R31, R32, R42)

**Files:**
- Create: `src/backup/crypto.ts`, `src/backup/export.ts`, `src/backup/import.ts`
- Test: `tests/unit/backup/backup.test.ts`

**Interfaces:**
- Produces (`crypto.ts`):
  - `ENVELOPE_FORMAT = 'haterz-enc-v1'`, `ITERATIONS = 600000`.
  - `type Envelope = { format; iterations; salt; iv; ciphertext }`.
  - `encrypt(plaintext, passphrase): Promise<Envelope>`. Salt is 16 random bytes and IV is 12; the key is PBKDF2-SHA-256 over the NFC passphrase as UTF-8, feeding AES-GCM-256; all bytes are base64.
  - `checkEnvelope(o: Record<string, unknown>): Envelope`. It throws `IMPORT_INVALID` if the keys are not exactly the five, or if `iterations !== 600000`, before any key derivation.
  - `decrypt(env, passphrase): Promise<string>`. Any failure throws `IMPORT_INVALID` with reason `Wrong passphrase or damaged file`.
- Produces (`export.ts`): `exportBackup(s: State, passphrase: string, repeat: string, localDate: string): Promise<{ filename: string; blob: Blob; encrypted: boolean }>`.
  - The filename is `backup-${localDate}.json`.
  - A blank passphrase gives plaintext `JSON.stringify(state)`.
  - Otherwise the passphrase must be 8–128 code points and equal `repeat`, else `VALIDATION_FAILED` with `['passphrase']`; the file is then the envelope JSON.
- Produces (`import.ts`):
  - `type ImportStep = { kind: 'needs-passphrase'; envelope: Envelope } | { kind: 'ready'; state: State }`.
  - `readBackupFile(file: Blob): Promise<ImportStep>`:
    - `size > 10_485_760` → reason `File is larger than 10 MB`, without reading the file;
    - `TextDecoder('utf-8', { fatal: true })`, which strips one BOM;
    - a non-object top level → `(root) is invalid`;
    - an object with `format === 'haterz-enc-v1'` → `checkEnvelope`.
  - `unlockBackup(env, passphrase): Promise<State>`.
  - `parseBackupText(text): State`. It maps `NewerVersionError` → `Backup is from a newer version` and `SchemaError` → `` `${path} is invalid` ``.
  - The UI then calls `store.replaceAll(base, state)` after confirmation (Task 5).

- [ ] **Step 1: Write the failing tests**

```ts
test('AC39: blank passphrase → backup-2026-12-11.json; parsed equals state; encrypted false; no fetch (globalThis.fetch spy)')
test('AC40: 11 MB blob (size getter, text/arrayBuffer spies throw) → IMPORT_INVALID, never read; invalid UTF-8 bytes; "[]"; schema_version 2 → "Backup is from a newer version"')
test('BOM-prefixed valid file → ready')
test('AC52 via file: __proto__ → reason "persons[0].__proto__ is invalid"')
test('AC53: export "correct horse" twice → exactly 5 keys, iterations 600000; unlock with it → equals state; "wrong horse" → "Wrong passphrase or damaged file"; iterations 10000000 → IMPORT_INVALID and crypto.subtle.deriveKey never called; 7-cp passphrase → VALIDATION_FAILED; mismatch → VALIDATION_FAILED')
```

- [ ] **Step 2: Run** the tests and confirm they fail.
- [ ] **Step 3: Implement the three modules**, using `crypto.subtle`, which Node and browsers both provide.
- [ ] **Step 4: Run** the tests and confirm they pass.
- [ ] **Step 5: Commit** with message `feat(backup): export, encrypted envelope, strict import`.

---

### Task 12: Boot guards, persistence banner, live reload hooks (R6, R7, R40, R34 TT policy)

**Files:**
- Create: `src/boot/guards.ts`
- Modify: `src/main.tsx`
- Test: `tests/unit/boot/guards.test.ts`

**Interfaces:**
- Produces:
  - `type Guard = { kind: 'storage-unavailable' } | { kind: 'unsupported' } | { kind: 'newer' } | { kind: 'unreadable'; raw: string }`.
  - `checkGuards(win: { readonly localStorage: Storage; navigator: { locks?: unknown } }): Guard | null`, checking in R40 order. Reading `win.localStorage` or calling `getItem` may throw; either counts as `storage-unavailable`.
  - `storageBannerNeeded(nav, s: State): Promise<boolean>`: `!(await nav.storage?.persist?.()) && !s.settings.storage_banner_dismissed`.
  - `swScriptURL(input: string): string`, which returns the input if it equals `/sw.js` and throws otherwise.
  - `registerServiceWorker(win)`. If `trustedTypes` exists, it creates the policy `haterz` with `createScriptURL: swScriptURL` and registers `policy.createScriptURL('/sw.js')`; otherwise it registers the string.
  - `rawBackupDownload(raw: string, localDate: string): { filename: string; blob: Blob }` → `backup-raw-${localDate}.txt`, containing the raw string unchanged.
- `main.tsx`, in this order:
  1. `checkGuards`; a match renders `GuardScreen` (Task 14) with no store created.
  2. `speechSynthesis?.cancel()` (Review Focus 4).
  3. Create the Store.
  4. `recoverIfFree`, showing the "A previous session could not be saved to history." banner on `failed`.
  5. Check whether the persistence banner is needed.
  6. Register the service worker.
  7. Render `App`.
  - Add `storage` (key `haterz:data`) and `pageshow` (`persisted`) listeners. Each re-runs `checkGuards` and then `store.reload()`, within 1 s (R7). On `pageshow` with `persisted`, also run `recoverIfFree`.

- [ ] **Step 1: Write the failing tests**

```ts
test('AC59: localStorage getter throws → storage-unavailable; locks undefined → unsupported; no setItem called')
test('AC60: raw "{bad" → unreadable with raw "{bad"; rawBackupDownload("{bad","2026-12-11") → backup-raw-2026-12-11.txt containing exactly "{bad"')
test('AC61: stored schema_version 2 → newer')
test('AC6: persist false & not dismissed → true; dismissed → false; persist true → false; persist missing → true')
test('swScriptURL("/sw.js") ok; "/x.js" throws')
```

- [ ] **Step 2: Run** the tests and confirm they fail.
- [ ] **Step 3: Implement `guards.ts` and the `main.tsx` boot order.**
- [ ] **Step 4: Run** the tests and confirm they pass, then run `npm run e2e` and confirm the smoke test still passes.
- [ ] **Step 5: Commit** with message `feat(boot): guards, persistence banner, SW registration via TT policy`.

---

### Task 13: UI part 1: shell, fields, people, points, archive, groups (F2, F3, F6)

**Files:**
- Create: `src/ui/router.ts`, `src/ui/fields.tsx`, `src/ui/Confirm.tsx`, `src/ui/useAction.ts`, `src/ui/AppContext.ts`, `src/ui/screens/People.tsx`, `PersonDetail.tsx`, `Archived.tsx`, `Groups.tsx`, `GroupDetail.tsx`
- Modify: `src/ui/App.tsx`, `src/ui/styles.css`
- Test: `tests/e2e/people.spec.ts`, `tests/e2e/privacy.spec.ts`

**Interfaces:**
- Produces:
  - `router.ts`:
    - `type Route = { screen: 'people' | 'archived' | 'groups' | 'session' | 'play' | 'history' | 'settings' } | { screen: 'person' | 'group'; id: string }`;
    - `parseHash(h): Route`, defaulting to `people`;
    - `href(r): string`, producing `#/person/<uuid>` and the like;
    - `useRoute(): [Route, (r: Route) => void]`.
  - `fields.tsx`:
    - `TextInput(props: { value; onInput; label; maxLength?; inputMode? })` and `TextArea(...)`, which always render the four R37 attributes and never a `name`;
    - `ErrorText({ error: AppError | null })`, which renders `<p role="alert" data-error={code}>{messageFor(e)}</p>`.
  - `Confirm({ title, body, confirmLabel, onConfirm, onCancel })`, an in-app modal; never `window.confirm`.
  - `useAction()`: returns `{ run(fn: () => Promise<unknown>): Promise<void>; pending: boolean; error: AppError | null }`. `run` ignores calls while `pending` (Review Focus 2) and keeps form state on error (R2).
  - `useBase()` captures `store.base()` once, when a form or dialog mounts (R4). One-tap actions call `store.base()` at the tap.
  - `AppContext` provides `{ store, session: ActiveSession | null, setSession, banners }`.
  - Person chip: the emoji (if any) plus the label, with colour class `c-<colour>`.
  - Lists: active persons on People and archived persons on Archived, both in label order, and group members with archived ones dimmed.
  - Emoji picker: buttons over `EMOJI`.
  - Delete person, point and group all use `Confirm` (R11, R13, R15).

- [ ] **Step 1: Write the failing e2e tests**

```ts
test('AC2: add "Kevin" twice → [data-error=DUPLICATE_LABEL] "You already have someone with this label."; input still "Kevin"; stored rev unchanged')
test('AC4: page B opens edit of point p; page A edits p; B still shows its typed text after list refresh; B saves → STALE_DATA, form open; storage has A text')
test('AC7: page B on people list; page A adds "X" → B lists "X" within 1000 ms')
test('AC11 UI: archived person shows "Restore this person first." when a forced add is attempted via store hook; membership toggles work')
test('AC12/AC13: delete person → confirm dialog; cancel changes nothing; confirm removes person and points')
test('AC45: label <img src=x onerror=alert(1)> via form → shown literally in lists; no dialog; no CSP violation')
test('AC48 (part): every input/textarea has the four attributes, no name, no form ancestor; location.href/history.state/document.title never contain "Kevin"')
test('Review Focus 2: double-click Save on add person → one person stored, no data-error')
```

- [ ] **Step 2: Run** `npm run e2e` and confirm the new specs fail.
- [ ] **Step 3: Implement** the router, fields, Confirm, useAction, AppContext and the five screens.
- [ ] **Step 4: Run** `npm test && npm run e2e` and confirm everything passes.
- [ ] **Step 5: Commit** with message `feat(ui): people, points, archive, groups`.

---

### Task 14: UI part 2: session, play, summary, history, settings, guard screens

**Files:**
- Create: `src/ui/screens/SessionSetup.tsx`, `Play.tsx`, `Summary.tsx`, `History.tsx`, `Settings.tsx`, `GuardScreen.tsx`, `src/ui/Banners.tsx`
- Modify: `src/ui/App.tsx`, `src/ui/router.ts`
- Test: `tests/e2e/session.spec.ts`, `tests/e2e/data.spec.ts`, `tests/e2e/layout.spec.ts`

**Interfaces:**
- Consumes: Tasks 6, 7, 10, 11, 12 and 13.
- Behaviour pinned here:
  - **SessionSetup**:
    - target list: active persons, groups, and Everyone, with ineligible targets disabled (R17);
    - preset buttons for 1/3/5/10/20 minutes;
    - a custom `TextInput` with `inputMode="numeric"`, preselected from `last_duration_seconds / 60`;
    - Start calls `startSession` **directly in the click handler** (Review Focus 1).
  - **Play**:
    - shows `currentText`, the `remainingLabel()`, Pause/Resume/End, and the text-only and "Progress can't be saved" banners;
    - Resume is enabled only when `document.visibilityState === 'visible'`;
    - a `visibilitychange` to hidden calls `engine.pause`.
  - **Router guard:** while this tab's session is `running` or `paused`, any other route renders Play and the hash is reset to `#/play` (Review Focus 3).
  - **Summary:** shows the elapsed `mm:ss`, the current streak, and on `failed` the `STORAGE_FULL` text plus "This session was not saved to history."
  - **History:**
    - records in `historyOrder`;
    - each record's target is the person label, the group name, "Deleted group" or "Everyone";
    - elapsed `mm:ss` and outcome for each record;
    - a stats panel from `computeStats(state, localDate())`;
    - Clear history behind `Confirm` (R39).
  - **Settings:**
    - the ambient toggle (an Owner edit through `setAmbient`; the change applies from the next Start);
    - Export, with the passphrase typed twice and the text "This file is not encrypted." when it's blank, downloading through an object URL;
    - Import through a file input, then a passphrase prompt if needed, then `Confirm` "Replace all current data?";
    - Delete everything, enabled only when the input equals `DELETE` exactly.
  - **GuardScreen:** shows each R40 message verbatim, with Reload for `newer`, and Export raw data plus Delete everything for `unreadable`.
  - **Banners:** the R6 storage banner (whose dismissal is a system write), "A previous session could not be saved to history.", and "Voice unavailable: text only".
  - CSS: `overflow-wrap: anywhere` on all user text (Review Focus 5).

- [ ] **Step 1: Write the failing e2e tests.** Headless Chromium has no local voices, so sessions run text-only. Use `page.clock.install()` and `page.clock.runFor()` to advance time.

```ts
test('AC19: custom 0/61/2.5 → VALIDATION_FAILED; preset 20 then reopen setup → 20 preselected')
test('AC20: empty person and all-archived group disabled')
test('F4 text-only: 1-min session on person with a, b → banner "Voice unavailable: text only"; texts cycle; after runFor(60_000) summary shows 01:00; history lists completed')
test('AC21 UI: session in page A; Start in page B → SESSION_ACTIVE message')
test('AC42: during session, Import and Delete everything → SESSION_ACTIVE')
test('AC43: Delete button disabled for "delete", enabled for "DELETE"; after confirm both keys absent, empty state shown')
test('AC58: Clear history confirm empties list; cancel keeps it')
test('AC18: deleted group record shows "Deleted group"')
test('AC60 UI: localStorage haterz:data="{bad" → "Stored data is unreadable."; Export raw data downloads "{bad"')
test('Review Focus 3: during session, navigate to #/people → back on #/play, session still running')
test('Review Focus 5: viewport 320×640, 500-char unbroken point and 40-emoji label → documentElement.scrollWidth ≤ 320 on person, play and history screens')
test('AC48 (rest): during a session mediaSession.metadata.title === "Haterz" and artist/album empty')
```

- [ ] **Step 2: Run** `npm run e2e` and confirm the new specs fail.
- [ ] **Step 3: Implement the screens, banners and router guard.**
- [ ] **Step 4: Run** `npm test && npm run e2e` and confirm everything passes.
- [ ] **Step 5: Commit** with message `feat(ui): session, history, settings, guard screens`.

---

### Task 15: PWA shell: manifest, icons, ambient loop, service worker (R26, R34, R36, AC3, AC44, AC46)

**Files:**
- Create: `scripts/make-icons.mjs`, `scripts/make-ambient.mjs`, `public/manifest.webmanifest`, `public/icon.svg`, `public/LICENSES.txt`, `build/sw-plugin.ts`, `src/sw/sw.template.js`
- Generated and committed: `public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png`, `public/ambient.m4a`
- Modify: `vite.config.ts`, `index.html`, `src/main.tsx` (sets `document.documentElement.dataset.build = import.meta.env.VITE_BUILD_ID ?? 'dev'`)
- Test: `tests/e2e/pwa.spec.ts`

**Interfaces:**
- Manifest: `name: "Haterz"`, `short_name: "Haterz"`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, plus background and theme colours, and the three icons.
- `make-icons.mjs`: a dark square with a centred red circle, encoded as PNG with `node:zlib` and no dependencies.
- `make-ambient.mjs`: a 20 s mono 22,050 Hz 16-bit WAV of sines at 55, 82.5 and 110 Hz with whole cycles in 20 s, so it loops seamlessly, plus slow amplitude modulation at 0.1 Hz. It is converted with `afconvert -f m4af -d aac` and then the WAV is deleted.
- `LICENSES.txt` lists:
  - `ambient.m4a`, original work generated by `scripts/make-ambient.mjs`, CC0 1.0;
  - Preact, under the MIT licence, with its full text;
  - the icons, original work under CC0.
- `sw-plugin.ts`, in `writeBundle`:
  - `SHELL` = `'/'` plus every emitted or public file except `sw.js` and `CNAME`, as absolute paths;
  - `VERSION` = the first 12 hex digits of the SHA-256 of the sorted file contents;
  - writes `dist/sw.js` from the template, replacing `__SHELL__` and `__VERSION__`.
- `sw.template.js` (R36):
  - install: `caches.open(VERSION).addAll(SHELL)`;
  - activate: delete caches whose name ≠ `VERSION`;
  - fetch, for same-origin `GET` only: `navigate` → `caches.match('/')`, falling back to `fetch`; anything else → `caches.match(req)`, falling back to `fetch`;
  - never calls `skipWaiting` or `clients.claim`;
  - no other logic.

- [ ] **Step 1: Write the failing e2e tests**

```ts
test('AC44: GET / has exactly the R34 headers; after SW ready, context.setOffline(true) + reload → response has the same headers and page renders; navigator.serviceWorker.register("/x.js") rejects/throws TypeError')
test('AC46 (cache): caches.keys() has one cache; its requests are exactly SHELL (app shell + /ambient.m4a)')
test('AC46 (update): build with VITE_BUILD_ID=1, open 2 pages; rebuild with VITE_BUILD_ID=2; reload one page → dataset.build still "1"; close both, open new → "2"')
test('AC3: record all requests across a run of F1–F10 → all same-origin GETs to static paths; no URL contains point or label text')
test('AC31: GET /LICENSES.txt contains "ambient.m4a" and "CC0"')
test('manifest fetch: start_url "/" and scope "/"')
```

- [ ] **Step 2: Run** `npm run e2e` and confirm the new specs fail.
- [ ] **Step 3: Run `npm run assets`, then implement the manifest, `LICENSES.txt`, the plugin and the SW template.**
- [ ] **Step 4: Run** `npm test && npm run e2e` and confirm everything passes.
- [ ] **Step 5: Commit** with message `feat(pwa): manifest, icons, ambient loop, versioned service worker`.

---

### Task 16: Deploy to GitHub Pages behind Cloudflare (R34, R36, §9 deploy trust)

Steps marked **[ask]** are outward-facing. Confirm each with the owner before running it.

**Files:**
- Create: `.github/workflows/pages.yml`, `public/CNAME` (containing `haterz.williamtsikata.com`), `docs/deploy.md` (the runbook below plus the verification output)

**Interfaces:**
- Workflow `pages.yml`:
  - triggers: `push` to `main` and `workflow_dispatch`;
  - permissions: `contents: read`, `pages: write`, `id-token: write`;
  - job `build`: `actions/checkout`, `actions/setup-node` (node 26, cache npm), `npm ci`, `npm test`, `npm run build` with `VITE_BUILD_ID=${{ github.sha }}`, `actions/upload-pages-artifact` (path `dist`);
  - job `deploy`: `actions/deploy-pages` in environment `github-pages`;
  - only first-party `actions/*` are used, pinned to full commit SHAs resolved with `gh api repos/actions/<name>/git/ref/tags/<tag>` (§9).

- [ ] **Step 1:** The owner runs `! gh auth refresh -s workflow`. Confirm with `gh auth status`, which should list `workflow`.
- [ ] **Step 2 [ask]:** Run `gh repo create tsikatawill/haterz --public --source . --push`. Pages on a free plan needs a public repo. The repo holds no user data.
- [ ] **Step 3:** Run `gh api -X POST repos/tsikatawill/haterz/pages -f build_type=workflow`. Then confirm with `gh run watch` that the first run succeeds and `https://tsikatawill.github.io/` serves the app.
- [ ] **Step 4 [ask]:** Verify the domain to prevent takeover:
  1. The owner adds `williamtsikata.com` under GitHub → Settings → Pages → Verified domains.
  2. Add the TXT record GitHub shows (`_github-pages-challenge-tsikatawill`) through the Cloudflare connector.
  3. The owner clicks Verify.
- [ ] **Step 5 [ask]:** Through the Cloudflare connector, add DNS record `CNAME haterz → tsikatawill.github.io` with **proxied off**. Then run `gh api -X PUT repos/tsikatawill/haterz/pages -f cname=haterz.williamtsikata.com`.
- [ ] **Step 6:** Poll `gh api repos/tsikatawill/haterz/pages --jq .https_certificate.state` until it returns `approved`. Then run `gh api -X PUT repos/tsikatawill/haterz/pages -F https_enforced=true`.
- [ ] **Step 7 [ask]:** Through the Cloudflare connector, apply these rules to hostname `haterz.williamtsikata.com` only, never zone-wide:
  1. Configuration Rule: SSL mode **Full (strict)**.
  2. Response Header Transform Rule, setting static values:
     - the four R34 headers verbatim;
     - `Strict-Transport-Security: max-age=31536000`.
  3. Single Redirect Rule: `http://haterz.williamtsikata.com/*` → `https://haterz.williamtsikata.com/${1}`, status 301, preserving the query.
  4. Then switch the CNAME to **proxied on**.
- [ ] **Step 8: Verify production.** All of these must hold:
  - `curl -sI https://haterz.williamtsikata.com/` shows each R34 header exactly once, with exact values, and HSTS `max-age=31536000`.
  - `curl -sI http://haterz.williamtsikata.com/` returns `301` with `Location: https://…`.
  - The browser app loads with no CSP violations in the console, works offline after a first visit, and Add to Home Screen works on iOS.
  - If HSTS is missing from the 301 response, record that in `docs/deploy.md`. Browsers ignore HSTS over HTTP, so AC46's 301 part is met by the redirect alone.
- [ ] **Step 9:** In `docs/deploy.md`, record the §9 controls the owner confirms:
  - 2FA on GitHub and Cloudflare;
  - the Pages environment deploys only from `main`;
  - `npm ci` in CI;
  - no third-party actions;
  - no preview deploys on the production origin.

  Also record the renewal risk: GitHub's certificate can't renew while the record is proxied. If Cloudflare starts showing 526 errors, switch the record to DNS-only until GitHub reissues the certificate, then turn proxying back on.
- [ ] **Step 10: Commit and push** with `git add -A && git commit -m "ci: GitHub Pages deploy and runbook" && git push`, then confirm the deploy run succeeds.
