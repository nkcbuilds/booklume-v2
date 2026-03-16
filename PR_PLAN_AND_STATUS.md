# BookLume PR Plan and Status

Last updated: 2026-03-16

## Current Status

- Active PR: `PR 1: Config/env and frontend reliability hardening`
- Branch: `pr1-config-env-reliability`
- PR URL: `https://github.com/nkcbuilds/the-BookLume/pull/1`
- Review note included: `@codex please review this PR...`
- PR state: open
- Current follow-up: addressing code review issues on PR 1

## What We Completed In PR 1

### Frontend config and API foundation

- Added `client/src/lib/config.ts`
- Added `client/src/lib/api.ts`
- Centralized API base URL resolution and auth/header handling
- Removed hardcoded `http://localhost:8000` fallbacks from app hooks
- Ensured fresh auth token lookup per request instead of capturing stale tokens

### Hook migrations

- Updated `client/src/hooks/useBooks.ts`
- Updated `client/src/hooks/useBookStream.ts`
- Updated `client/src/hooks/useBookUpload.ts`
- Updated `client/src/hooks/useTranslation.ts`
- Updated `client/src/hooks/useDefinition.ts`
- Updated `client/src/hooks/useDebate.ts`
- Updated `client/src/hooks/useAudiobook.ts`

### Reliability fixes already completed

- `client/src/components/UploadModal.tsx`
  - Prevent false 100% completion when upload returns `null`
- `client/src/hooks/useBooks.ts`
  - Re-throw delete failures so UI error handling can run
  - Keep optimistic rollback behavior
- `client/src/contexts/SettingsContext.tsx`
  - Guard `JSON.parse` against corrupted localStorage
- `client/src/hooks/useBookStream.ts`
  - Polling now gets fresh auth on each request
- `client/src/hooks/useTranslation.ts`
  - Cancel polling timers on unmount and new requests

### Tooling and config updates

- Added `client/tsconfig.json`
- Added TypeScript dev dependencies in `client/package.json`
- Renamed package to `booklume-client`
- Cleaned `client/vite.config.ts`
- Corrected `client/src/lib/firebase.ts` project comment
- Added `server/fastapi/config.py`
- Rewrote `server/fastapi/.env.example`

### Tests added in PR 1

- `client/src/lib/config.test.ts`
- `client/src/lib/api.test.ts`
- `client/src/contexts/SettingsContext.test.tsx`

### Validation already completed for PR 1

- `npm run test` passed
- `npm run build` passed
- `python -m compileall server/fastapi` passed

## Code Review Follow-up In Progress

These issues emerged in PR review and are being addressed on the same PR branch.

### Frontend follow-up fixes underway

- Make `CozyReader` more tolerant of missing backend capability metadata
- Keep chat available when legacy/derived readiness signals indicate the reader is usable
- Prevent audio controls from incorrectly staying disabled when legacy-ready data exists
- Normalize legacy lifecycle values in `useBookStream.ts`
  - map `fully_enriched` -> `complete`
  - map `ready` -> `complete`
  - map `error` -> `failed`

### Backend compatibility fixes underway

- Normalize lifecycle/status values in status-style endpoints
- Backfill derived `capabilities` when older book records do not have them populated
- Backfill derived `feature_state` where needed for old records
- Preserve older books so the frontend does not regress when metadata is incomplete

### Current caution during review fixes

- `server/fastapi/main.py` needs careful patching because the file formatting/encoding differs from git HEAD
- We should keep the backend changes tightly scoped to compatibility fixes only
- Re-run validation after the review fixes land

## Remaining Work For PR 1

- [ ] Finish review-driven compatibility fixes
- [ ] Run `npm run test`
- [ ] Run `npm run build`
- [ ] Run `python -m compileall server/fastapi`
- [ ] Commit review fixes to `pr1-config-env-reliability`
- [ ] Push updates to PR #1
- [ ] Respond to PR review comments with what changed
- [ ] Merge PR #1 after approval

---

## Multi-PR Roadmap

### PR 2: Backend Security, Validation, and Error Handling

Goal: secure exposed paths and tighten validation without breaking current behavior.

- [ ] Fix CORS configuration to correctly honor `CORS_ORIGINS`
- [ ] Remove unsafe wildcard + credentials combination
- [ ] Require and validate `PIPELINE_PUSH_TOKEN` for internal pipeline routes
- [ ] Protect `/runtime` media access with proper auth strategy
- [ ] Add upload validation and guardrails
- [ ] Improve backend error normalization and sanitization
- [ ] Add backend tests for auth, validation, and error cases

### PR 3: Durable Storage and Translation/Delete Reliability

Goal: make storage and cleanup cloud-safe and multi-instance safe.

- [x] Introduce storage abstraction for runtime and book artifacts
- [x] Remove instance-local assumptions
- [x] Make translation persistence more durable
- [x] Harden recursive delete cleanup
- [x] Add tombstone or consistency protection where needed
- [x] Add integration tests for storage and delete flows

### PR 4: Structural Cleanup and Performance

Goal: improve maintainability and reduce frontend bundle weight.

- [ ] Split `server/fastapi/main.py` into router modules
- [ ] Break down `client/src/components/CozyReader.tsx`
- [ ] Clean stale or legacy directories/files after confirmation
- [ ] Simplify nonstandard alias clutter in `client/vite.config.ts`
- [ ] Add code splitting to reduce the large frontend bundle
- [ ] Add CI for test/build/compile verification

---

## Known Issues Tracked Across Later PRs

- Backend CORS is currently misconfigured
- Pipeline trigger protection can fail open if token is unset
- Runtime media exposure needs access control
- Frontend bundle is still large and needs code splitting later
- `server/fastapi/worker.py` is still an untracked/needs-decision file

## Guardrails

- Do not break existing user flows
- Keep guest auth first-class
- Avoid API contract or Firestore schema changes unless explicitly planned
- Add focused tests with each meaningful fix
