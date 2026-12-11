# Haterz: spec v2

## 1. Summary

Haterz is a single-user Progressive Web App (PWA). The owner keeps a private list of people they dislike, writes short points about why, and runs timed "meditation" sessions. A session repeats the affirmation "You are better than everyone you hate." and reads the points of the chosen person, group or everyone, both aloud (on-device text-to-speech) and on screen, cycling until the timer ends. All data lives in the browser's `localStorage` on the owner's device. There is no account and no backend, and the only network traffic is loading the app's own static files. The app never identifies or contacts the people listed and stores no identifying details about them.

## 2. Goals and non-goals

**Goals**
- G1. Record people (label only) and up to 50 points each; edit, archive, restore and delete them.
- G2. Group people and run sessions for one person, one group, or everyone.
- G3. Timed sessions of 1 to 60 minutes with spoken and on-screen playback, pause/resume, and interruption handling.
- G4. Session history with simple stats and streaks.
- G5. Work offline once installed; keep all data on the device; export/import a backup file (optionally encrypted); wipe everything.

**Non-goals (v1)**
- Accounts, cloud sync, multi-device, or any server that receives user data.
- Sharing, publishing, social features, notifications to or lookup of listed people.
- Identifying fields for listed people (full name, photo, phone, handles, address, location).
- Content scanning, moderation, crisis resources or reporting (owner declined, Q3).
- AI-generated content, user-recorded voice, custom affirmation text, adjustable speech rate or gap length.
- Point reordering (points play in the order written).
- App-level PIN, biometric lock or encryption at rest (see Assumption A7).
- Payments, ads, analytics, crash reporting, telemetry.
- Native apps, watch, widgets; languages other than English.
- Clinical or mental-health claims.

## 3. Actors and permissions

| Action | Owner (person operating the browser profile) | Static host / deployer | Listed people |
|---|---|---|---|
| Create/edit/archive/restore/delete persons, points, groups | yes | no | no |
| Start/pause/resume/end sessions | yes | no | no |
| View history and stats; clear history | yes | no | no |
| Export / import / delete everything | yes | no | no |
| Read any user data | yes (via the device) | no: never receives it (R3); see §9 on deploy trust | no |
| Serve app shell files | n/a | yes, over HTTPS only (R36) | n/a |

There is no authentication: anyone who can use the unlocked device and browser profile is the Owner. Device lock is the only access control (A7).

## 4. Domain model

Storage: `localStorage` of the app's origin. Two keys only, with names fixed for all app versions (the version lives in `schema_version`):
- `haterz:data`: one JSON document, the `State` below.
- `haterz:checkpoint`: the `Checkpoint` of the session in progress, absent otherwise.

Conventions:
- Ids are UUID v4 from `crypto.randomUUID()`. Timestamps are ISO 8601 UTC with milliseconds (`YYYY-MM-DDTHH:mm:ss.sssZ`).
- All user text is NFC-normalised and trimmed before validation and storage. Lengths count Unicode code points.
- Uniqueness key for labels and names: `key(s) = s.toUpperCase().toLowerCase().normalize("NFC")`, with no locale argument, applied to the stored text ("Straße" and "STRASSE" share a key).
- Order never uses the clock: `seq` values come from `State.next_seq`, assigned under the R4 lock.
- Invariants for every entity: `created_at ≤ updated_at`; every id array has distinct values.

**State**
| Field | Type | Constraints |
|---|---|---|
| schema_version | integer | = 1 |
| state_id | uuid | new value whenever the State is created from an absent key (first write, or first write after R33) and on import (R32) |
| rev | integer | ≥ 1; +1 on every successful write of `haterz:data` (R4) |
| next_seq | integer | ≥ 1; greater than every Point.seq and SessionRecord.seq |
| persons | Person[] | ≤ 100 |
| points | Point[] | ≤ 50 per person |
| groups | Group[] | ≤ 20 |
| sessions | SessionRecord[] | ≤ 1000 |
| settings | Settings | |

The serialized State is also limited by the storage budget (R38). An absent `haterz:data` key reads as an empty State with `state_id = null`, `rev = 0`, `next_seq = 1`.

**Person**
| Field | Type | Constraints |
|---|---|---|
| id | uuid | unique |
| label | string | 1–40 code points; `key(label)` unique across persons |
| emoji | string \| null | null or one value from the built-in picker list of 64 emoji |
| colour | enum | `red`, `orange`, `amber`, `green`, `teal`, `blue`, `purple`, `grey`; default `grey` |
| status | enum | `active`, `archived` |
| archived_at | timestamp \| null | non-null iff status = `archived` |
| created_at, updated_at | timestamp | |

**Point**
| Field | Type | Constraints |
|---|---|---|
| id | uuid | unique |
| person_id | uuid | references Person.id; deleted with its person |
| text | string | 1–500 code points |
| seq | integer | unique among points; < `next_seq`; play order is `seq` ascending |
| created_at, updated_at | timestamp | display only |

**Group**
| Field | Type | Constraints |
|---|---|---|
| id | uuid | unique |
| name | string | 1–40 code points; `key(name)` unique across groups |
| person_ids | uuid[] | 0–100 distinct ids, each references an existing Person (active or archived) |
| created_at, updated_at | timestamp | |

A person may belong to any number of groups (many-to-many through `Group.person_ids`).

**SessionRecord** (written only when a session ends, R27)
| Field | Type | Constraints |
|---|---|---|
| id | uuid | = the session id; unique; inserted only if absent (R27) |
| seq | integer | unique among records; < `next_seq`; history order and eviction order |
| started_at | timestamp | display only |
| local_date | string `YYYY-MM-DD` | device-local calendar date at start |
| target_type | enum | `person`, `group`, `everyone` |
| group_id | uuid \| null | null unless target_type = `group`; for `group`, references an existing Group or null if the group was deleted |
| person_ids | uuid[] | ≥ 1 distinct ids, each references an existing Person; exactly 1 when target_type = `person` |
| planned_seconds | integer | 60–3600, multiple of 60 |
| elapsed_seconds | integer | 10 ≤ elapsed_seconds ≤ planned_seconds |
| outcome | enum | `completed` iff elapsed_seconds = planned_seconds, else `ended_early` |

**Settings**
| Field | Type | Default |
|---|---|---|
| ambient_sound | boolean | false |
| last_duration_seconds | integer, 60–3600, multiple of 60 | 300 |
| storage_banner_dismissed | boolean | false |

**Checkpoint** (key `haterz:checkpoint`)
Fields: `session_id`, `started_at`, `local_date`, `target_type`, `group_id`, `person_ids`, `planned_seconds` (as SessionRecord), `elapsed_ms` (integer ≥ 0), `status` (`running` \| `paused`), `updated_at`.

## 5. States and transitions

Any transition not listed is rejected with `INVALID_STATE` and changes nothing.

**Person**
- (none) → active (Owner creates; guard: R8, R9)
- active → archived (Owner archives; sets archived_at)
- archived → active (Owner restores; clears archived_at)
- active → deleted (Owner deletes and confirms; cascade R11)
- archived → deleted (Owner deletes and confirms; cascade R11)

Groups and points have no lifecycle beyond create, edit, delete (subject to R10).

**Session** (in memory, mirrored to the Checkpoint)
- setup → running (Owner taps Start; guard: R16 duration valid, R17 target eligible, R18 session lock acquired)
- running → paused (Owner taps Pause; or page becomes hidden; or speech interrupted; or tick gap > 2 s; R24)
- paused → running (Owner taps Resume; guard: page visible)
- running → completed (elapsed ≥ planned duration, at a tick or when Owner taps End; R23)
- running → ended_early (Owner taps End with elapsed < planned)
- paused → ended_early (Owner taps End)
- running | paused → completed | ended_early (page closed or crashed; applied later by recovery, R28)

`completed` and `ended_early` are terminal; R27 decides whether a SessionRecord is written.

## 6. Rules

Every rule is enforced in the app's data layer, not only by hiding or disabling UI controls; acceptance tests may call the data layer directly.

**General and storage**
- **R1** Any user input that fails a format, length or range rule without its own error code is rejected with `VALIDATION_FAILED`, naming each failing field. Text is NFC-normalised and trimmed before validation (§4 conventions).
- **R2** Every rejected action leaves `haterz:data` unchanged, keeps any open form or dialog open with the Owner's input, and shows an inline message with attribute `data-error="<CODE>"` and this text:

  | Code | Message |
  |---|---|
  | `VALIDATION_FAILED` | "Check the highlighted field." (each failing field highlighted) |
  | `DUPLICATE_LABEL` | "You already have someone with this label." |
  | `DUPLICATE_NAME` | "You already have a group with this name." |
  | `LIMIT_REACHED` | "Limit reached: 100 people." / "Limit reached: 50 points." / "Limit reached: 20 groups." |
  | `INVALID_STATE` | "Restore this person first." for archived-person edits (R10); otherwise "This action isn't available now." |
  | `STALE_DATA` | "This changed in another tab. Your edit was not saved; check and try again." |
  | `STORAGE_FULL` | "Storage is full. Clear history or delete people, then try again." |
  | `NO_POINTS` | "Add at least one point first." |
  | `SESSION_ACTIVE` | "A session is running. End it first." |
  | `IMPORT_INVALID` | "Can't import: {reason}." with reason from R32 or R42 |

- **R3** The app reads and writes user data only in the two `localStorage` keys of §4. It issues no network requests other than same-origin `GET`s for static app files; no request URL, header or body contains user data.
- **R4** Every write of `haterz:data` runs inside `navigator.locks.request("haterz:state")`, re-reads the stored State, applies its change to that State and writes it whole with `rev + 1`. A write onto an absent key creates a new `state_id`.
  - *Owner edits* carry a base pair (`state_id`, `rev`): the in-memory values when the form or confirmation dialog opened, or at the tap for one-tap actions (archive, restore, group member toggle). If the stored pair differs from the base, the write aborts with `STALE_DATA`.
  - *System writes* (R6 dismissal, R16 last duration, R27/R28 session records) never return `STALE_DATA`.
  - Checkpoint writes (R28) touch only `haterz:checkpoint`, take no `haterz:state` lock and do not change `rev`.
- **R5** A write fails when it would exceed the R38 budget or `localStorage.setItem` throws. A failed write stores nothing and restores the in-memory State from storage. Then:
  - Owner edit or import: `STORAGE_FULL`.
  - R6 dismissal: the banner is hidden for this page load only.
  - R16 last duration: ignored; the session starts.
  - R27 record at session end: the Checkpoint is kept, and the summary screen shows `STORAGE_FULL` with "This session was not saved to history."
  - R28 recovery record: the Checkpoint is removed, and a banner shows "A previous session could not be saved to history."
  - Checkpoint write: the session continues, and the banner "Progress can't be saved" is shown once per session.
- **R6** On every launch the app calls `navigator.storage.persist()`. If it resolves `false` (or is unsupported) and `settings.storage_banner_dismissed` is false, a banner reads "Your browser may delete this data. Install the app and export a backup." Dismissing sets `storage_banner_dismissed = true`.
- **R7** On a `storage` event for `haterz:data`, and on `pageshow` with `persisted = true`, the tab runs R40 and then reloads its State from storage within 1 s. Open forms and dialogs keep their input and their R4 base. A running session is unaffected (R19).
- **R38** `JSON.stringify(State).length` must be ≤ 2,400,000 UTF-16 code units, checked before `setItem`. An Owner edit or import that would exceed it fails (R5, R32). If a session-record write (R27/R28) would exceed it, SessionRecords are first removed in ascending `seq` until the State fits. If the State cannot fit even with no other records, nothing is removed and the write fails (R5).
- **R40** On launch, on `pageshow` with `persisted = true` and on every `storage` event for `haterz:data`, the app checks the following in order. The first match replaces the whole UI with its screen, and the app writes nothing except through that screen's own action.
  1. Reading `window.localStorage` or calling `getItem` throws: "Storage is unavailable in this browser mode." (no actions).
  2. `navigator.locks` is undefined: "Browser not supported." (no actions).
  3. The stored value parses as JSON and its `schema_version` is greater than 1: "A newer version of Haterz is open. Reload to update." Its only action is Reload.
  4. The stored value fails `JSON.parse` or the R32 step 3 validation: "Stored data is unreadable." Its actions are Export raw data, which downloads the stored string unchanged as `backup-raw-YYYY-MM-DD.txt`, and Delete everything (R33).

**Persons**
- **R8** A person has only the fields in §4. A label whose `key()` equals that of another person (excluding the person being edited) is rejected with `DUPLICATE_LABEL`. An emoji outside the picker list or a colour outside the enum is rejected with `VALIDATION_FAILED`.
- **R9** Creating a person when 100 persons exist (active and archived combined) is rejected with `LIMIT_REACHED`.
- **R10** For an archived person, adding, editing or deleting a point and editing label, emoji or colour are rejected with `INVALID_STATE`. Adding it to or removing it from a group is allowed. Archived persons are excluded from every session target and shown dimmed in group member lists.
- **R11** Deleting a person requires a confirmation dialog and does the following in one write: removes the person and all its points, removes its id from every `Group.person_ids` and every `SessionRecord.person_ids`, and deletes every SessionRecord whose `person_ids` becomes empty. Cancelling changes nothing.

**Points**
- **R12** Point text is 1–500 code points. Adding a 51st point to a person is rejected with `LIMIT_REACHED`. A new point gets `seq = next_seq` and `next_seq` is incremented. Editing a point updates `text` and `updated_at` and keeps its `seq`.
- **R13** Deleting a point requires a confirmation dialog and removes it permanently in one write.

**Groups**
- **R14** Group names are 1–40 code points. A name whose `key()` equals another group's (excluding the group being edited) is rejected with `DUPLICATE_NAME`. Creating a 21st group is rejected with `LIMIT_REACHED`. Adding a person already in the group leaves `person_ids` unchanged.
- **R15** Deleting a group requires a confirmation dialog, leaves its persons and their points untouched, and sets `group_id = null` on every SessionRecord that referenced it; history shows such records as "Deleted group".

**Session setup**
- **R16** Duration is a preset of 1, 3, 5, 10 or 20 minutes, or a custom whole number of minutes from 1 to 60; anything else is `VALIDATION_FAILED`. `planned_seconds = minutes × 60`. The chosen value is saved to `settings.last_duration_seconds` and preselected next time.
- **R17** Eligible points are the points of active persons. A target is eligible when it has ≥ 1 eligible point: a person (active, ≥ 1 point), a group (≥ 1 active member with ≥ 1 point), or everyone (≥ 1 active person with ≥ 1 point). Ineligible targets are shown disabled; starting one is rejected with `NO_POINTS`.
- **R18** At most one session runs per browser profile. Start acquires `navigator.locks.request("haterz:session", {ifAvailable: true})` and holds it until the session ends; if the lock is not granted, start is rejected with `SESSION_ACTIVE`. After acquiring it and before writing its own Checkpoint, Start runs R28 recovery on any existing Checkpoint.
- **R19** At start the app copies the eligible points' text and person labels into the session queue and records `person_ids` as the persons contributing points. Edits, archives or deletions made after start do not change the queue.

**Playback**
- **R20** Playback order is: the affirmation "You are better than everyone you hate.", then one cycle of items, then the affirmation, then another cycle, repeating until the session ends. After each affirmation and each item finishes, there is a silent gap of 8 s. The current item's text stays on screen from the start of its speech (or display) until the next item starts, including the gap.
- **R21** For a `person` target, each cycle is that person's points in ascending `seq`. For `group` and `everyone` targets, each cycle contains every queued point exactly once in a fresh uniform shuffle (Fisher–Yates using `crypto.getRandomValues`), and each item is presented as "{label}: {text}".
- **R22** Speech uses the Web Speech API with rate 1.0, pitch 1.0 and volume 1.0. The voice is the first voice whose `localService === true` and whose `lang` starts with `en`, taking the voice flagged `default` first if it qualifies. If `getVoices()` is empty at start, the app waits up to 2 s for `voiceschanged`; otherwise it does not wait. If no such voice exists, the session runs in text-only mode with the banner "Voice unavailable: text only". In text-only mode, each item and each affirmation is shown for `max(3, ceil(code points ÷ 15))` seconds, followed by the 8 s gap. Voices with `localService === false` are never used.
- **R41** After `speak()`, an utterance is cancelled and treated as finished (the gap follows) if it fires no `start` within 3 s, or no `end` or `error` within `max(10, ceil(code points ÷ 5))` s of `start`. The rest of the session switches to text-only mode (R22 banner and timing, starting with the next item) when either of these happens: an `error` fires whose code is not `interrupted` or `audio-busy` (R24) and that does not come from the app's own cancel, or a second stall occurs in the same session.
- **R23** The timer accumulates elapsed time only while `running`, from `performance.now()` deltas sampled every 250 ms. When elapsed ≥ `planned_seconds` at a tick, or when the Owner taps End and elapsed measured at the tap is ≥ `planned_seconds`, the session becomes `completed`. At that point speech is cancelled immediately (mid-item if needed) and ambient sound fades out over 2 s. Remaining time is shown as `mm:ss` of `ceil(planned_seconds − elapsed)` seconds.
- **R24** The session moves to `paused`, cancelling speech, when any of these happens:
  - the Owner taps Pause;
  - `document.visibilityState` becomes `hidden`;
  - an utterance fires `error` with `interrupted` or `audio-busy` that the app's own cancel did not cause;
  - a timer tick arrives > 2 s after the previous one (only time up to the previous tick counts).

  Resume requires an Owner tap while the page is visible. On resume, an item interrupted mid-speech or mid-display restarts from its beginning, with its full display time in text-only mode. If the pause came during a gap, the next item starts after the gap's remaining time.
- **R25** The app requests a Screen Wake Lock (`navigator.wakeLock.request("screen")`) on every transition to `running` (start and resume) and releases it on pause and end. If the API is missing or the request fails, the session runs without it and no error is shown.
- **R26** If `settings.ambient_sound` is true, the bundled ambient loop (same-origin, cached by the service worker) plays at volume 0.3 only while `running`. The loop is original or CC0, and its source and licence are listed in `/LICENSES.txt`, which ships with the app. Emoji are rendered with the system font; no emoji image set is bundled.

**History and stats**
- **R27** When a session reaches `completed` or `ended_early`, the app computes `elapsed_seconds = min(planned_seconds, floor(elapsed_ms ÷ 1000))`. It writes a SessionRecord if `elapsed_seconds ≥ 10`, at least one of its `person_ids` still exists, and no record with that id exists. Before writing, `person_ids` is filtered to existing persons, `group_id` is set to null if the group no longer exists, and the record gets `seq = next_seq`. After a successful write, or when no record is due, the Checkpoint is removed. If the write fails, R5 applies. At the end of a live session the session lock is then released in every case.
- **R28** Only the holder of `haterz:session` writes the Checkpoint. While a session is `running` or `paused`, the Checkpoint is written every 5 s and on every state change. Recovery runs in three places:
  - on launch and on `pageshow` with `persisted = true`, if `navigator.locks.request("haterz:session", {ifAvailable: true})` is granted;
  - at Start, after R18 acquires the lock.

  Recovery acts only if a Checkpoint exists. The outcome is `completed` if `elapsed_ms ≥ planned_seconds × 1000`, otherwise `ended_early`. R27 then applies, so an existing record with that id is left unchanged. Recovery on launch or `pageshow` releases the lock afterwards; recovery at Start keeps it for the new session. If the lock is held by another tab, the Checkpoint is left alone.
- **R29** When `sessions` already holds 1000 records, writing a new record first removes the record with the lowest `seq`.
- **R30** History lists records by `seq` descending. Stats are computed from `sessions`:
  - total sessions = count of records;
  - total minutes = `floor(sum(elapsed_seconds) ÷ 60)`;
  - sessions per person = the number of records whose `person_ids` contains the person;
  - a streak day is a `local_date` with ≥ 1 record;
  - current streak = consecutive streak days ending today, or ending yesterday if today has none, else 0;
  - longest streak = the longest run of consecutive streak days.
- **R39** "Clear history" requires a confirmation dialog and removes all SessionRecords in one write (an Owner edit). Persons, points, groups and `next_seq` are unchanged. Cancelling changes nothing.

**Data management**
- **R31** Export downloads `backup-YYYY-MM-DD.json` (device-local date), built locally as a Blob with no network request. It contains the full State and no Checkpoint. The Owner may enter a passphrase of 8–128 code points, typed twice; a mismatch or a length outside that range gives `VALIDATION_FAILED`. With a passphrase, the file is the R42 envelope. With the passphrase left blank, the file is plaintext and the screen states "This file is not encrypted."
- **R42** An encrypted backup is the JSON object `{"format":"haterz-enc-v1","iterations":600000,"salt":S,"iv":I,"ciphertext":C}` with exactly these keys:
  - S is 16 random bytes and I is 12 random bytes, both new for every export, base64-encoded;
  - C is base64 of AES-GCM-256 applied to the UTF-8 plaintext export;
  - the key is PBKDF2-SHA-256 of the NFC passphrase in UTF-8, with salt S and 600,000 iterations.

  On import, a top-level object with `format = "haterz-enc-v1"` prompts for the passphrase. Other keys, or `iterations` ≠ 600000, give `IMPORT_INVALID` before any key derivation. A decryption failure gives `IMPORT_INVALID` with reason "Wrong passphrase or damaged file". The plaintext then goes through R32 from step 2. The passphrase is never stored.
- **R32** Import is rejected with `SESSION_ACTIVE` while `haterz:session` is held. Otherwise it proceeds as follows; any failure gives `IMPORT_INVALID` and changes nothing.
  1. If `File.size` > 10,485,760 bytes, the file is rejected before it is read; reason "File is larger than 10 MB".
  2. The bytes are decoded as UTF-8 with `fatal: true`, allowing one leading BOM. The top level must be a JSON object. An R42 envelope is decrypted first.
  3. The file is validated against a strict schema:
     - every object has exactly the §4 fields, except that missing Settings fields take their defaults;
     - any other key (including `__proto__`, `constructor` and `prototype`) is invalid;
     - ids are UUID v4 strings and timestamps match the §4 format;
     - text is normalised per §4 before validation, so `key()` uniqueness is checked on normalised text;
     - every §4 constraint and invariant, R8–R14 and R29 holds, and every reference resolves.
  4. Reasons: "Backup is from a newer version" if `schema_version` > 1; otherwise "{JSON path} is invalid" for the first failing path (for example `persons[3].label`).
  5. The new State is built by copying known fields into fresh objects, never by storing the parsed object. The file's `state_id` and `rev` are ignored: the import gets a new `state_id` and `rev = current rev + 1`. It must fit R38.
  6. After a confirmation dialog "Replace all current data?", the State is written in one write (an Owner edit). Cancelling changes nothing.
- **R33** "Delete everything" is enabled only after the Owner types `DELETE` exactly (case-sensitive). It acquires `haterz:session` with `ifAvailable`, then `haterz:state`, and removes `haterz:data` and `haterz:checkpoint`, returning the app to its first-launch empty state. If `haterz:session` is held, it is rejected with `SESSION_ACTIVE`.

**Security**
- **R34** Every HTML response carries exactly these headers:
  - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types haterz`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: no-referrer`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`

  The only Trusted Types policy, `haterz`, defines `createScriptURL` alone: it returns the input if it equals `/sw.js` and throws otherwise. The app loads no third-party scripts, styles, fonts or media.
- **R35** User text (labels, point text, group names, imported values) is rendered only as text nodes (framework escaping or `textContent`), never through `innerHTML`, as a URL, or as an attribute that can execute.
- **R36** The app is served only over HTTPS from its own origin (not a path on a shared origin). HTTP requests are redirected with 301, and responses carry `Strict-Transport-Security: max-age=31536000`. The service worker:
  - caches only the versioned app-shell file list and the ambient loop;
  - serves cached navigations with the original response headers (R34);
  - never reads, caches or transmits `localStorage` data;
  - does not call `skipWaiting()` or `clients.claim()`, so a new version activates only after every app tab is closed.
- **R37** No user text leaves `localStorage` through browser features:
  - every text `input` and `textarea` has `autocomplete="off"`, `spellcheck="false"`, `autocorrect="off"` and `autocapitalize="off"`, has no `name` attribute, and is not inside a `<form>`;
  - URL paths, queries, fragments, `history.state` and `document.title` contain only static screen names and UUIDs;
  - `navigator.mediaSession.metadata` is set to title "Haterz", with no artist, album or artwork.

## 7. Flows

**F1 First launch and install**
1. Owner opens the app URL; the service worker installs and caches the app shell.
2. R40 runs; R28 recovery runs; R6 runs and shows the banner if persistence is not granted.
3. Empty state shows "Add someone" and, where supported, an install prompt.
- Errors: R40 screens (storage unavailable, browser not supported, newer version, unreadable data).

**F2 Add a person and points**
1. Owner taps Add person, enters label, optional emoji and colour, saves (R8, R9, R4).
2. Owner adds points one at a time (R12).
- Errors: `VALIDATION_FAILED`, `DUPLICATE_LABEL`, `LIMIT_REACHED`, `STALE_DATA`, `STORAGE_FULL`.

**F3 Manage groups**
1. Owner creates a group by name (R14), then toggles persons in or out of it (archived persons included, R10).
2. Owner deletes a group after confirmation (R15).
- Errors: `VALIDATION_FAILED`, `DUPLICATE_NAME`, `LIMIT_REACHED`, `STALE_DATA`, `STORAGE_FULL`.

**F4 Run a session**
1. Owner chooses a target: a person, a group, or Everyone (R17).
2. Owner picks a duration (R16) and taps Start. The app then:
   - takes the session lock (R18);
   - recovers any orphaned Checkpoint (R28);
   - saves the last duration (R16; a failure is ignored, R5);
   - snapshots the queue (R19);
   - writes the Checkpoint (R28);
   - requests the wake lock (R25);
   - starts ambient sound (R26).
3. Playback runs per R20–R22 and R41; the timer runs per R23.
4. When the timer reaches zero the session becomes `completed`, the record is written (R27), and the summary screen shows the duration and current streak.
- Errors: `VALIDATION_FAILED` (duration), `NO_POINTS`, `SESSION_ACTIVE`; no voice or failing speech → text-only (R22, R41); storage failures per R5.

**F5 Interruption**
1. The Owner locks the screen or switches app, or a call or other audio interrupts → `paused` (R24).
2. The Owner returns and taps Resume → `running`, or taps End → `ended_early` (or `completed` if elapsed ≥ planned, R23), with the record per R27.

**F6 Archive, restore, delete a person**
1. Archive from the person screen → `archived` (§5); the person disappears from targets and becomes read-only (R10).
2. From the Archived list: Restore → `active`, or Delete → confirmation → cascade (R11).

**F7 History and stats**
1. Owner opens History. Records are listed by R30 order, each showing local date, target (person label, group name or "Deleted group", or "Everyone"), elapsed `mm:ss` and outcome.
2. The stats panel shows R30 values.
3. Clear history → confirmation → all records removed (R39).

**F8 Backup and restore**
1. Export: optional passphrase → download (R31, R42).
2. Import: pick file → size check, decrypt if needed, validate (R32, R42) → confirmation "Replace all current data?" → replace.
- Errors: `VALIDATION_FAILED` (passphrase), `IMPORT_INVALID` with reason, `SESSION_ACTIVE`, `STALE_DATA`, `STORAGE_FULL`.

**F9 Delete everything**
1. Settings → Delete everything → type `DELETE` → confirm (R33) → empty state.
- Error: `SESSION_ACTIVE`.

**F10 Crash recovery**
1. A tab is closed or crashes during a session.
2. On the next launch, bfcache restore, or Start in any tab, R28 writes the record (or skips it if < 10 s or already present) and removes the Checkpoint.

## 8. Edge cases and failure handling

- **Empty**: with no persons, the History and Session screens show an empty state linking to Add person, and Everyone is disabled (R17). A group with no members is allowed and is disabled as a target.
- **Maximum data vs quota**: the per-entity limits allow more text than `localStorage` holds; the R38 budget is the binding limit. Typical data fits: 5,000 points of 150 ASCII characters come to about 1.6 M units. At the budget:
  - user writes fail with `STORAGE_FULL` and point to Clear history (R39);
  - session records evict the oldest records (R38);
  - nothing is ever partially saved, because the whole State is one value.
- **Storage eviction**: browsers may evict non-persistent storage (for example Safari, for sites not added to the Home Screen, after 7 days without use). The R6 banner and export (R31) mitigate this; eviction itself cannot be prevented.
- **Concurrent tabs**: writes are serialised and checked against (`state_id`, `rev`) (R4). Other tabs refresh but keep open forms (R7). Only one session runs at a time (R18). A running session ignores edits (R19), its record write merges into the latest State (R4), and deleted persons are filtered out at write time (R27).
- **Stale tab after Delete everything**: `state_id` changes, so a stale tab's save gets `STALE_DATA` even when `rev` values coincide (R4).
- **Orphaned Checkpoint while other tabs stay open**: it is recovered at the next Start in any tab (R18) or on bfcache restore (R28).
- **Retry / double recovery**: if recovery crashes after writing the record but before removing the Checkpoint, it runs again on the next load. The insert-if-absent rule (R27) leaves the existing record unchanged.
- **Frozen tab without `visibilitychange`**: a tick gap > 2 s pauses the session and excludes the gap (R24), so background time is never counted.
- **Device clock or timezone change**: the timer uses `performance.now()` (R23); play and history order use `seq` (§4); streaks use `local_date` fixed at start (R30).
- **Timer ends mid-utterance**: speech is cut immediately (R23); the record is `completed`.
- **Long point**: a 500-code-point point may take about 35 s to speak. The watchdog allows `max(10, 100)` = 100 s (R41), and the timer may end during it.
- **Stalled or failing speech engine**: handled by the R41 watchdog, which falls back to text-only.
- **Single-item cycle**: a target with exactly one point alternates the affirmation and that point.
- **Voices load late**: R22 waits up to 2 s for `voiceschanged`, then falls back to text-only; it does not switch to voice mid-session.
- **Remote-only voices** (browser voices that send text to a vendor server): never used (R22); text-only mode instead.
- **Wake Lock or Web Locks unsupported**: Wake Lock is optional (R25). Web Locks is required (R40, A11).
- **Newer version in another tab**: older tabs show the R40 newer-version screen and never write. The service worker does not take over open tabs (R36).
- **Corrupt stored state**: the R40 unreadable screen; stored data is never overwritten except by Delete everything.
- **Hostile import** (prototype keys, unknown fields, huge files, invalid UTF-8, extreme KDF iterations): rejected before use (R32, R42).

## 9. Security and privacy

- **Data location**: all user data stays in the origin's `localStorage` (R3). The static host receives only standard request metadata (IP, user agent, requested static path) and no user content.
- **Third-party data minimisation**: only a free-text label, an emoji and a colour per listed person (R8); no structured identifiers.
- **Network egress**: no analytics, error reporting, CDN or remote fonts (R34). Remote TTS voices are excluded (R22), and export is built locally (R31).
- **Browser-feature leakage**: autofill, spell-check services, URLs, titles and media metadata are closed off (R37). OS keyboard learning, screen-reader caches and browser extensions are outside the app's control.
- **Injection**: the CSP with Trusted Types (R34), text-only rendering (R35) and strict import parsing (R32) protect `localStorage` from script injection and prototype pollution.
- **Transport and origin isolation**: HTTPS, HSTS and the own origin mean no other app shares the `localStorage`. Cached pages keep their headers offline (R36).
- **Deploy trust**: anyone who can deploy to the origin can ship code that reads all data, and the service worker installs it. Required controls:
  - 2FA on the Git host and the hosting account;
  - production deploys only from the default branch;
  - dependencies installed with the lockfile enforced (`npm ci`);
  - no third-party CI actions or build plugins hold deploy credentials;
  - preview deployments only on origins other than production, never aliased to it.
- **Device access**: there is no in-app lock or encryption at rest (A7); protection relies on the device lock and the browser profile. Exports can be encrypted (R42). Plaintext exports say so (R31), and the neutral filename does not reveal the content.
- **Retention**: data persists until the Owner deletes it (R11, R13, R15, R33, R39). History is capped by R29 and R38. Deletion removes data from `localStorage` immediately; secure erasure of the browser's disk files is outside the app's control.
- **Audit**: not applicable, since there is one user and no server. No local audit log is kept, because it would retain deleted content.

## 10. Acceptance criteria

| ID | Given | When | Then | Rules |
|---|---|---|---|---|
| AC1 | Add-person form | Owner saves label `"   "`, then a label of 41 code points | Both rejected with `VALIDATION_FAILED` on `label`; a 40-code-point label saves | R1, R2 |
| AC2 | Person "Kevin" exists; State at rev 5 | Owner submits "Kevin" in the add-person form | `data-error="DUPLICATE_LABEL"` with text "You already have someone with this label."; form still open with "Kevin" typed; stored rev 5 | R2 |
| AC3 | Network log recording | Owner runs F1–F10 | Only same-origin `GET`s of static files appear; none contains user text | R3 |
| AC4 | Tabs A and B at rev 7 | B opens the edit form for point p; A edits p (rev 8); B's list reloads; B saves | B's form kept its input through the reload; B gets `STALE_DATA`; the form stays open; stored p has A's text | R4, R7 |
| AC5 | `localStorage.setItem` stubbed to throw `QuotaExceededError` | Owner adds a point | `STORAGE_FULL`; point absent from the UI; stored state unchanged | R5 |
| AC6 | `storage.persist()` resolves false | App launches; Owner dismisses the banner; app relaunches | Banner shown the first time, not after relaunch; with `persist()` true, no banner ever | R6 |
| AC7 | Tab B on the person list; tab C in bfcache | Tab A creates person "X"; C is restored | B lists "X" within 1 s without reload; C lists "X" after `pageshow` | R7 |
| AC8 | Persons "Kevin" and "Straße" exist | Owner creates "kevin "; creates "STRASSE"; renames "Kevin" to "KEVIN" | `DUPLICATE_LABEL`; `DUPLICATE_LABEL`; rename saves | R8 |
| AC9 | Colour `"pink"`; emoji not in the picker list | Data layer receives createPerson with each; separately, a backup file contains each | `VALIDATION_FAILED`; `IMPORT_INVALID` | R8, R32 |
| AC10 | 60 active and 40 archived persons | Owner creates a person | `LIMIT_REACHED` | R9 |
| AC11 | Person P archived with point x; group G | Data layer receives addPoint(P), editPoint(x), deletePoint(x), renamePerson(P); then addMember(G, P), removeMember(G, P) | First four `INVALID_STATE` with "Restore this person first.", nothing stored; both membership changes stored; P absent from all session targets | R10 |
| AC12 | Person P with 3 points, in group G; record S1 (person P), record S2 (everyone, `person_ids` [P, Q]) | Owner deletes P and confirms | P and its 3 points gone; G lacks P; S1 deleted; S2 `person_ids` = [Q]; rev increased by exactly 1 | R11 |
| AC13 | Same as AC12 | Owner cancels the dialog | Nothing changes | R11 |
| AC14 | Person with 50 points | Owner adds a point; separately adds a 501-code-point point to another person | `LIMIT_REACHED`; `VALIDATION_FAILED` | R12 |
| AC15 | Person with points a, b, c | Owner edits b's text, then starts a session | Order is a, b (new text), c | R12, R21 |
| AC16 | Person with points a, b | Owner deletes a and confirms | a gone from storage and from the next session's queue | R13 |
| AC17 | Group "Work" exists; 20 groups exist | Owner creates "work"; creates another group; adds a member twice | `DUPLICATE_NAME`; `LIMIT_REACHED`; member stored once | R14 |
| AC18 | Group G referenced by record S | Owner deletes G and confirms | G's persons and points intact; S `group_id` null; History shows "Deleted group" | R15 |
| AC19 | Session setup | Owner enters custom 0, 61 and 2.5 minutes; then picks preset 20 | First three `VALIDATION_FAILED`; preset gives `planned_seconds` 1200, and the next setup preselects 20 min | R16 |
| AC20 | Person with 0 points; group whose only active member has 0 points; group whose members are all archived | Owner tries to start each | Shown disabled; forced start gives `NO_POINTS` | R17 |
| AC21 | Session running in tab A | Owner starts a session in tab B | `SESSION_ACTIVE` | R18 |
| AC22 | Session running on person P | Tab B edits P's first point | The running session still uses the old text; the next session uses the new text | R19 |
| AC23 | Person with points a, b; TTS available | 5-minute session runs | Utterances are A, a, b, A, a, b … (A = affirmation), with 8 s ± 250 ms of silence after each; each item's text stays on screen through its gap until the next item starts | R20 |
| AC24 | Group of P (3 points) and Q (2 points) | Session runs 5 cycles | Each cycle between affirmations contains each of the 5 points exactly once, each as "{label}: {text}"; with a stubbed RNG the order equals the Fisher–Yates result for that RNG | R21 |
| AC25 | Only voices with `localService === false` | Owner starts a session | Text-only banner; no `speak()` call; a 100-code-point item shows for 7 s, then an 8 s gap | R22 |
| AC26 | 1-minute session, no pauses | Elapsed reaches 59.2 s, then 60 s | Display `00:01` at 59.2 s; at 60 s speech cancelled mid-item, outcome `completed`, record `elapsed_seconds` 60 | R23, R27 |
| AC27 | Session running | Page becomes hidden, then visible | `paused`, speech cancelled, elapsed frozen while hidden; still `paused` after becoming visible until Resume is tapped | R24 |
| AC28 | Session paused mid-item; separately, paused 3 s into an 8 s gap | Owner taps Resume | The interrupted item restarts from its beginning; in the gap case the next item starts 5 s ± 250 ms later | R24 |
| AC29 | Session running | An utterance errors with `interrupted` not caused by the app; separately, a 30 s tick gap is simulated | Both cases move to `paused`; elapsed excludes the 30 s | R24 |
| AC30 | Wake Lock supported; then unsupported | Session runs, page hidden, page visible, Resume tapped, End | Lock held while running; no lock between becoming visible and Resume; re-acquired on Resume; released at End; without support the session runs and no error shows | R25 |
| AC31 | `ambient_sound` true; then false | Session runs, pauses | Loop plays at 0.3 only while `running`; with false, no ambient audio; `/LICENSES.txt` lists the loop's source and licence | R26 |
| AC32 | Sessions | Owner ends one at 9 s; another at 125.7 s; a third whose only person is deleted in tab B mid-session | No record; record `ended_early` with `elapsed_seconds` 125; no record | R27 |
| AC33 | Session running; last Checkpoint at `elapsed_ms` 45000 | Tab closed, app reopened | Record `ended_early` with `elapsed_seconds` 45; Checkpoint removed | R28 |
| AC34 | Checkpoint exists and another tab holds `haterz:session` | App opens in a new tab | Checkpoint untouched, no record written | R28 |
| AC35 | 5-min session completed and record written (`completed`, 300); crash before Checkpoint removal; Checkpoint says `running`, `elapsed_ms` 297000 | App reopens | Exactly one record with that id, still `completed` with `elapsed_seconds` 300; Checkpoint removed | R27, R28 |
| AC36 | 1000 records | A new session is logged | The lowest-`seq` record is removed; count stays 1000 | R29 |
| AC37 | Today 2026-12-11; records on 2026-12-08, 2026-12-09 and 2026-12-11 with elapsed 59 s, 30 s and 60 s | Owner opens stats | Total sessions 3; total minutes 2; current streak 1; longest streak 2 | R30 |
| AC38 | Today 2026-12-11; records on 2026-12-09 and 2026-12-10 only | Owner opens stats | Current streak 2 | R30 |
| AC39 | Data present | Owner exports on 2026-12-11 with a blank passphrase | File `backup-2026-12-11.json` equals the stored State; no Checkpoint; no network request; "This file is not encrypted." shown | R31 |
| AC40 | Import files: 11 MB; invalid UTF-8 bytes; top level `[]`; `schema_version` 2 | Owner imports each | Each `IMPORT_INVALID`; the 11 MB file is never read (no `FileReader`/`text()` call); the version case's reason is "Backup is from a newer version"; state unchanged | R32 |
| AC41 | Valid backup with `state_id` X and `rev` 99; current rev 12 | Owner imports and confirms | State equals the file's content except for a new `state_id` ≠ X and rev 13 | R32 |
| AC42 | Session running | Owner tries Import and Delete everything | Both `SESSION_ACTIVE` | R32, R33 |
| AC43 | Delete-everything dialog | Owner types `delete`, then `DELETE` and confirms | Button disabled for `delete`; after `DELETE`, `haterz:data` and `haterz:checkpoint` are absent and the empty state is shown | R33 |
| AC44 | Deployed app, installed | Fetch `/` online; then go offline and navigate to `/` | Both responses carry exactly the R34 headers; the page loads resources only from its own origin; `navigator.serviceWorker.register("/x.js")` throws a Trusted Types error | R34, R36 |
| AC45 | Label `<img src=x onerror=alert(1)>` entered via the form and via import | Owner views lists, session and history | Text shown literally; no script runs; no CSP violation from app code | R35 |
| AC46 | Deployed app open in two tabs | Request an `http://` URL; inspect the SW cache; deploy a new version and reload one tab | 301 to HTTPS with `Strict-Transport-Security: max-age=31536000`; the cache holds only app-shell files and the ambient loop; the reloaded tab still runs the old version until both tabs are closed | R36 |
| AC47 | Person P active | Owner archives P, restores P, then the data layer receives restore(P) again | archived (archived_at set) → active (archived_at null) → `INVALID_STATE` | §5 |
| AC48 | Person "Kevin" exists | Owner opens Kevin, edits a point, runs a session with ambient sound | Every `input`/`textarea` has the four R37 attributes, no `name` and no `<form>` ancestor; `location.href`, `history.state` and `document.title` never contain "Kevin" or point text; `mediaSession.metadata.title` is "Haterz" | R37 |
| AC49 | Tab B frozen at (`state_id` S1, rev 3) | Tab A runs Delete everything, then makes 3 writes (new `state_id` S2, rev 3); B thaws and saves an edit | B gets `STALE_DATA`; B shows A's data; no deleted content reappears in storage | R4, R33 |
| AC50 | Session running in tab A | Tab B renames a person (rev +1); A's session then ends | A's record is written; B's rename is preserved; no `STALE_DATA` in A | R4, R27 |
| AC51 | Tab C open and idle; tab A crashes at Checkpoint `elapsed_ms` 45000 | Owner starts a session in C | A record `ended_early` with `elapsed_seconds` 45 exists for A's session id; the Checkpoint now holds C's session id | R18, R28 |
| AC52 | Backup with `"__proto__": {"x": 1}` in a Person; one with an extra key `"nickname"`; one with labels "Kevin" and "kevin "; one with a record of `elapsed_seconds` 5; one with a `person` record whose `person_ids` has 2 ids | Owner imports each | Each `IMPORT_INVALID` with a reason naming the first failing JSON path (e.g. `persons[0].__proto__`); `({}).x` stays `undefined` | R32 |
| AC53 | Data present | Owner exports with passphrase "correct horse" (typed twice); imports that file with "correct horse"; then with "wrong horse"; then imports an envelope with `iterations` 10000000; separately enters a 7-code-point passphrase | File has exactly the R42 keys, `iterations` 600000; first import restores the State; second `IMPORT_INVALID` "Wrong passphrase or damaged file"; third `IMPORT_INVALID` with no PBKDF2 call; `VALIDATION_FAILED` | R31, R42 |
| AC54 | Serialized State at 2,399,900 units | Owner adds a 500-code-point point | `STORAGE_FULL` with the R2 message; stored state unchanged | R38, R5 |
| AC55 | Serialized State 100 units under budget, 50 records | A session ends | The lowest-`seq` records are removed until the new record fits; the new record is stored | R38, R27 |
| AC56 | Serialized State at 2,399,990 units with no records | A session ends; the app is relaunched | The summary shows `STORAGE_FULL` and "This session was not saved to history."; the Checkpoint is kept; on relaunch recovery fails, the Checkpoint is removed and the banner "A previous session could not be saved to history" shows | R38, R5, R28 |
| AC57 | `setItem` throws only for `haterz:checkpoint`; separately, only for the R16 settings write | Owner starts a session and lets it run 30 s | Session runs; "Progress can't be saved" shown exactly once; in the second case the session starts normally | R5 |
| AC58 | 12 records, 3 persons | Owner taps Clear history and confirms; separately cancels | `sessions` empty, persons and points unchanged, `next_seq` unchanged; cancel changes nothing | R39 |
| AC59 | `localStorage` getter throws; separately, `navigator.locks` undefined | App launches | "Storage is unavailable in this browser mode." / "Browser not supported."; no `setItem` call | R40 |
| AC60 | `haterz:data` = `{bad` | App loads; Owner tries to add a person | "Stored data is unreadable." shown and no add is possible; the stored string is unchanged; Export raw data downloads exactly `{bad` | R40 |
| AC61 | Tab open on v1; another tab writes State with `schema_version` 2 | The `storage` event fires | The first tab shows "A newer version of Haterz is open. Reload to update." with only Reload; it makes no write | R40 |
| AC62 | TTS stubbed: an utterance of 300 code points fires `start` but never `end`; later another utterance never fires `start` | Session runs | First is cancelled 60 s after `start` and the gap follows; second is cancelled 3 s after `speak()`; after the second stall the "Voice unavailable: text only" banner shows and no more `speak()` calls occur | R41 |
| AC63 | TTS stubbed to fire `error` `synthesis-failed` | Session runs | The rest of the session is text-only, starting with the next item | R41 |
| AC64 | Text-only mode; item of 100 code points (7 s) | Owner pauses 4 s into its display, then resumes | The item shows for a full 7 s from Resume; the affirmation shows for 3 s each time | R22, R24 |
| AC65 | Person "Renée" stored with precomposed é (U+00E9) | Owner creates "Renée" typed with e + U+0301 | `DUPLICATE_LABEL`; every stored label is NFC | R1, R8 |
| AC66 | Voices: local en-GB, then local en-US flagged default; separately `getVoices()` empty with `voiceschanged` at 1.5 s; separately empty with none by 2 s; separately voices already loaded | Owner starts a session | en-US used; voice used after the 1.5 s event; text-only at 2 s; with loaded voices the first `speak()` is called without waiting for `voiceschanged` | R22 |
| AC67 | Records with `person_ids` [P], [P, Q], [Q] | Owner opens stats | Sessions per person: P 2, Q 2 | R30 |
| AC68 | Person with points a, b; device clock then moved back 1 hour | Owner adds point c and runs a session; another session ends | Play order a, b, c; the newest record is listed first despite its earlier `started_at` | R12, R21, R30 |
| AC69 | 1-minute session running, elapsed 59.9 s at last tick | Owner taps End when elapsed measured at the tap is 60.1 s | Outcome `completed`, `elapsed_seconds` 60 | R23 |

## 11. Assumptions and open questions

**Assumptions** (Q = analyst question)
- **A1 (Q1)** Strictly private: no sharing, contacting or identifying listed people.
- **A2 (Q2)** Person = label + optional emoji + colour; no identifying fields.
- **A3 (Q3)** The owner declined any content check or crisis resources; none is built (non-goal).
- **A4 (Q4)** The analyst's guess stands: TTS plus on-screen text, fixed affirmation, 8 s gap, optional ambient sound. Added: only on-device voices (R22), to keep text off the network.
- **A5 (Q5)** Presets and custom range per the guess. **Deviation**: the guess said audio continues with the screen locked. A PWA cannot keep Web Speech running reliably when hidden (iOS stops it), so the app keeps the screen on with Wake Lock (R25) and pauses when hidden (R24). Alternative considered: a pre-rendered audio track that plays in the background. It was rejected because the Web Speech API cannot render to a file.
- **A6 (Q6)** One person, a group, or everyone. Group and everyone targets shuffle per cycle and prefix labels (R21). Groups are many-to-many.
- **A7 (Q7)** `localStorage`, no account. **Deviation**: no encryption at rest and no app PIN.
  - Encrypting `localStorage` would need a passphrase on every launch, and a PIN without encryption only hides plaintext that is readable in devtools.
  - Deferred to a later version: an optional passphrase with an AES-GCM key derived by PBKDF2.
  - Export encryption (R42) is in v1, because it costs one passphrase per export and the export is the only copy that leaves the browser sandbox; this matches the guess's encrypted backup.
- **A8 (Q8)** Session log, stats and streaks per the guess. Sessions under 10 s are not logged (R27). History is capped at 1000 records (R29) and further by the storage budget (R38).
- **A9 (Q9)** Archive, restore and delete per the guess. Archived persons are read-only except for group membership (R10).
- **A10 (Q10)** Free, no payments. Limits from the guess: 100 persons, 50 points each, 500 code points per point. Architect's choice: 20 groups, and 40 code points for labels and group names.
- **A11 (Q11)** PWA, English only. Supported browsers: the latest two major versions of Safari (iOS and macOS), Chrome, Edge and Firefox. All provide Web Locks, which is required. Browsers without Trusted Types ignore that CSP directive, and R35 remains the control there.
- **A12 (Q12)** Non-goals per the guess, listed in §2.
- **A13** At timer end, speech is cut immediately rather than finishing the current item, so the session never overruns its duration.
- **A14** The smallest per-origin `localStorage` quota among A11 browsers is taken as 5 MiB at 2 bytes per UTF-16 code unit (2,621,440 units). The R38 budget of 2,400,000 leaves ≥ 200,000 units for the Checkpoint (≤ 5,000 units) and key names. Alternative recorded: lowering the history cap to 365 records (DATA-3). It was rejected because budget-driven eviction keeps more history for typical data.
- **A15** The bundled ambient loop is original or CC0 (R26).

**Open questions**: none blocking.

## Review responses (round 1)

| Finding | Decision | Change |
|---|---|---|
| SEC-1 | accepted | R37 added (input attributes, no form/name, opaque URLs/title/history state, static media metadata); §9 names what is outside app control; AC48. The manual autofill check is replaced by the DOM-attribute assertion, which can be automated. |
| SEC-2 | accepted | R32 steps 1, 3 and 5: `File.size` checked before reading, strict schema rejects unknown keys including `__proto__`, State rebuilt from known fields, file `rev`/`state_id` ignored; R40 uses the same validation on load; AC52. |
| SEC-3 | accepted | R31 optional passphrase; R42 envelope (AES-GCM-256, PBKDF2-SHA-256 600,000 iterations, 16-byte salt, 12-byte IV; fixed iteration count so imports cannot force huge KDF work); neutral filename `backup-YYYY-MM-DD.json`; A7 updated; AC53. |
| SEC-4 | accepted | §9 "Deploy trust" states that deploy access equals data access and lists the five controls; §3 column renamed. |
| SEC-5 | accepted | R36: the SW serves cached navigations with the original headers. R34: Trusted Types added. Because `serviceWorker.register` is a TrustedScriptURL sink, `trusted-types 'none'` would break SW registration, so the spec uses a single `haterz` policy that only allows `/sw.js`. R34 also adds `nosniff`, `Referrer-Policy` and `Permissions-Policy`. AC44 covers offline navigation and the TT failure. |
| SEC-6 | accepted | R26: the loop is original or CC0, listed in `/LICENSES.txt`; system-font emoji, no bundled image set; A15; AC31 extended. |
| DATA-1 | accepted | R27 is insert-if-absent for every record write (normal end and recovery), so recovery never overwrites; AC35 now asserts outcome and elapsed are unchanged. |
| DATA-2 | accepted | R18 runs R28 recovery after acquiring the session lock and before writing its own Checkpoint; R28 also runs on `pageshow` persisted; AC51. |
| DATA-3 | accepted (partly) | R38 budget of 2,400,000 UTF-16 units, checked before `setItem`; record writes evict the oldest records to fit; user writes get `STORAGE_FULL` pointing to the new Clear history (R39); A14 states the quota basis. The history cap is not lowered to 365: budget eviction covers the worst case without discarding history for typical data (A14). |
| DATA-4 | accepted | R4 separates Owner edits (base check) from system writes (merge, never `STALE_DATA`); Checkpoint writes take no state lock and do not change `rev`; R5 defines the failure outcome for each write kind; AC50, AC56, AC57. |
| DATA-5 | accepted | R4: the base is captured at form or dialog open (or at the tap); the check compares (`state_id`, `rev`); the change is applied to the freshly read State; an absent key reads as (`null`, 0); R7 reloads on bfcache restore; AC4 rewritten; AC49. |
| DATA-6 | accepted (partly) | R40 step 3 newer-version screen (Reload only, no Delete everything), also triggered by `storage` events; R36: no `skipWaiting`/`clients.claim`; R32 reason "Backup is from a newer version"; key names fixed across versions (`haterz:data`, `haterz:checkpoint`); AC61, AC46. A migration rule is not written: v1 has no earlier version to migrate from, and that rule belongs in the version that introduces a migration. |
| DATA-7 | accepted | `State.next_seq`; `seq` on Point and SessionRecord assigned under the lock; play order, history order and R29 eviction use `seq`; R32 validates uniqueness and `< next_seq`; AC68. |
| DATA-8 | accepted | R23: End at or after the limit gives `completed`; §4 invariants: `outcome` iff elapsed = planned, `person` target has exactly 1 id and null group, `everyone` has null group, distinct ids, `created_at ≤ updated_at`; R32 validates them; AC52, AC69. |
| DATA-9 | accepted | R10: deleting a point of an archived person is `INVALID_STATE`; adding or removing group membership is allowed; AC11 extended. |
| QA-1 | accepted | Same change as DATA-2 (R18, R28, AC51). |
| QA-2 | accepted | Same change as DATA-4/DATA-5. R2 and R7: open forms keep input and base through reloads and after `STALE_DATA`. The absent key is handled by the `state_id` pair (stricter than "base rev > stored rev"). AC4, AC49, AC50. |
| QA-3 | accepted | R5 per-write failure outcomes (settings, Checkpoint, record, recovery); R38 budget replaces the full-dataset AC, which cannot pass because the limits exceed the quota (§8); R40 step 1 replaces "usable read-only" when `localStorage` is unavailable; AC54–AC57, AC59. |
| QA-4 | accepted | R41 watchdog (3 s to `start`, `max(10, ceil(cp ÷ 5))` s to `end`); other errors or a second stall switch to text-only; R22: affirmation uses the text-only formula; R24: text-only items restart their full display time; AC62–AC64. |
| QA-5 | accepted | R32 steps 2–5: unknown fields rejected, Settings defaults, normalise then validate, file `rev` ignored, full SessionRecord and §4 invariants, UUID and timestamp formats, BOM allowed, fatal UTF-8, object top level; the reason names the first failing JSON path; AC40, AC52. |
| QA-6 | accepted | R40 turns the §8 corrupt, unsupported and unavailable screens into a rule; ACs added: AC60 (corrupt), AC59 (no Web Locks, no storage), AC65 (NFC), AC66 (voice choice and wait), AC67 (sessions per person), AC23 extended (text through the gap). |
| QA-7 | accepted | Same change as DATA-9 (R10, AC11). |
| QA-8 | accepted | R25: request on every transition to `running`, release on pause and end; AC30 asserts no lock between visible and Resume. |
| QA-9 | accepted | §4 `key()` = `toUpperCase().toLowerCase().normalize("NFC")`; R8 and R14 exclude the entity being edited; AC8 covers "KEVIN" and "Straße"/"STRASSE". |
| QA-10 | accepted | R2 message table for every code; AC2 asserts the text. |
