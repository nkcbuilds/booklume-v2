# BookLume Project Overview

## What the project is

BookLume is a web app that turns uploaded PDFs into an AI-enhanced reading experience. A user can start as a guest, upload a book, see it appear in a personal library, open it in the `CozyReader`, and use features like spoiler-bounded chat, context-aware word explanations, translation, generated illustrations, and staged audiobook playback.

The repo is split into two application layers:

- `client/`: React + Vite single-page app
- `server/fastapi/`: FastAPI backend for auth validation, storage, Firestore data, and canonical book processing

## Product view: what the app does now

### Guest-first authentication

The app treats anonymous Firebase sessions as a first-class mode. Users can start reading and uploading immediately, then later upgrade to Google or email/password auth while keeping the same underlying user identity.

Primary files:

- `client/src/contexts/AuthContext.tsx`
- `client/src/lib/firebase.ts`
- `server/fastapi/routers/auth.py`

### Library and upload flow

The library view lists the current user's books, shows readiness badges for reading/chat/images/audio, supports deletion, and opens a PDF upload modal. Upload validates the file, extracts metadata, stores the source PDF, creates the Firestore book document, and queues background processing.

Primary files:

- `client/src/components/LibraryView.tsx`
- `client/src/components/UploadModal.tsx`
- `client/src/hooks/useBooks.ts`
- `client/src/hooks/useBookUpload.ts`
- `server/fastapi/routers/upload.py`
- `server/fastapi/routers/books.py`

### CozyReader

`CozyReader` is the main reading surface. It loads canonical page artifacts from the backend, lays them out into two-page spreads, renders inline illustrations when available, and coordinates chat, translation, and audio side panels.

Primary files:

- `client/src/components/CozyReader.tsx`
- `client/src/components/cozy-reader/CozyReaderToolbar.tsx`
- `client/src/components/cozy-reader/CozyReaderNavigation.tsx`
- `client/src/components/cozy-reader/CozyReaderChat.tsx`
- `client/src/components/cozy-reader/CozyReaderAudioPlayer.tsx`
- `client/src/hooks/useBookStream.ts`
- `client/src/hooks/usePageFlow.ts`

### Reader AI features

BookLume currently exposes two reader-assistance paths:

- smart chat through `/api/books/{book_id}/chat`
- selection explanation through `/api/books/{book_id}/selection/explain`

Both are tied to reading position. The backend gathers only visible story context up to the reader's current page and answers without exposing later content.

Primary files:

- `client/src/hooks/useDebate.ts`
- `client/src/hooks/useDefinition.ts`
- `server/fastapi/routers/chat.py`
- `server/fastapi/routers/dictionary.py`
- `server/fastapi/services/reader_ai.py`

### Translation

Translation is asynchronous and persisted under each book by target language. The backend stores translation status and translated pages in Firestore, while the client polls for completion and swaps translated text into the reader.

Primary files:

- `client/src/hooks/useTranslation.ts`
- `server/fastapi/routers/translation.py`
- `server/fastapi/agents/translator.py`

### Images and audiobook

The pipeline can generate a small set of images for selected scenes and attach them to pages. It can also generate a starter audiobook segment quickly and later backfill the rest of the audio plan, so playback can begin before the full book is narrated.

Primary files:

- `client/src/hooks/useAudiobook.ts`
- `server/fastapi/routers/images.py`
- `server/fastapi/routers/audio.py`
- `server/fastapi/services/canonical_pipeline.py`

## Frontend architecture

### App shell and view model

The frontend is a single React SPA. `client/src/App.tsx` uses local view state rather than a routing library, with views for:

- landing
- auth choice / login / register
- profile / account settings / app preferences
- library
- cozy reader

Two providers wrap the app:

- `AuthProvider`: bootstraps guest auth, manages upgrades, exposes tokens and auth state
- `SettingsProvider`: persists UI preferences to `localStorage`

### Hooks as the backend boundary

The feature hooks in `client/src/hooks/` are the main integration layer between UI and backend:

- `useBooks`
- `useBookUpload`
- `useBookStream`
- `useDebate`
- `useDefinition`
- `useTranslation`
- `useAudiobook`
- `usePageFlow`

`client/src/lib/api.ts` is the shared HTTP layer. It fetches a fresh Firebase ID token on every request, centralizes error normalization, and provides JSON, form, delete, and raw fetch helpers.

### Current reader data flow

The current reader path is polling-based:

1. `CozyReader` calls `useBookStream.startStream(bookId)`.
2. `useBookStream` polls `/api/books/{id}/status` and `/api/books/{id}/pages`.
3. Lifecycle and page payloads are normalized into frontend types.
4. `usePageFlow` converts pages into left/right reader spreads.
5. Reader UI enables or disables chat, images, and audio based on backend capability metadata.

That matters because older SSE-style backend code still exists, but the active client path now uses canonical polling.

## Backend architecture

### App composition

The FastAPI app is assembled in `server/fastapi/main.py` and includes routers for:

- auth
- upload
- books
- chat
- dictionary
- audio
- images
- translation
- pipeline
- runtime

Shared dependencies and helpers live in `server/fastapi/deps.py`, including:

- Firebase Admin initialization
- Firestore and Storage access
- bearer-token verification
- book ownership enforcement
- lifecycle normalization
- derived capability and feature-state backfills
- internal pipeline token verification

### Main API surfaces

The key public endpoints are:

- `GET /health`
- `GET /api/me`
- `POST /api/books/upload`
- `POST /upload-book`
- `GET /api/books`
- `GET /api/books/{book_id}`
- `GET /api/books/{book_id}/status`
- `GET /api/books/{book_id}/pages`
- `GET /api/books/{book_id}/pipeline`
- `POST /api/books/{book_id}/chat`
- `POST /api/books/{book_id}/selection/explain`
- `POST /api/books/{book_id}/translate`
- `GET /api/books/{book_id}/translations/{lang}/status`
- `GET /api/books/{book_id}/translations/{lang}/pages`
- `GET /api/books/{book_id}/images`
- `GET /api/books/{book_id}/audio/manifest`
- `POST /api/books/{book_id}/audio/generate`
- `GET /runtime/books/{book_id}/{file_path}`

Internal pipeline endpoints:

- `POST /internal/pipeline/jobs/{job_id}/run`
- `POST /internal/pipeline/pubsub`

### Core response models

`server/fastapi/models.py` defines the main response contracts. The most important ones for understanding runtime behavior are:

- `BookStatusResponse`
- `AudioManifestResponse`
- `BookPipelineResponse`
- `TranslationStatusResponse`
- `SmartChatResponse`

These models capture lifecycle, progress, readiness, feature availability, active jobs, translation state, audio metadata, and chat output.

## Data model and storage design

### Top-level `books` document

Each upload gets a Firestore document in `books/{book_id}`. That document is the main runtime snapshot for the book and stores:

- ownership
  - `user_id`
  - `owner_auth_type`
- metadata
  - `title`
  - `author`
  - `page_count`
  - `created_at`
- processing/runtime state
  - `artifact_version`
  - `status`
  - `lifecycle_status`
  - `reader_ready`
  - `visible_page_count`
  - `processing_stage`
  - `processing_stages`
  - `phases`
  - `capabilities`
  - `feature_state`
  - `active_jobs`
  - `last_error`
- storage/runtime references
  - `pdf_storage_path`
- enrichment metadata
  - `voice_cast`
  - `visual_style_bible`
  - `image_plan_scene_ids`
  - `image_plan`
  - `audio_plan`
  - `audio_plan_total`
- audio runtime fields
  - `audio_engine`
  - `audio_version`
  - `audio_language`
  - `audio_generation_started`
  - `audio_reset_required`

### Book subcollections

The backend derives a content graph under each book:

- `pages`
- `chapters`
- `characters`
- `scenes`
- `story_states`
- `dialogue_segments`
- `glossary_contexts`
- `chat_index`
- `image_assets`
- `audio_segments`
- `translations/{lang}/pages`

These subcollections are what power the reader, AI assistance, translation, images, and audio.

### Pipeline jobs

Background work is orchestrated through a separate `pipeline_jobs` collection. Jobs track:

- `job_id`
- `book_id`
- `job_type`
- `status`
- `priority`
- `attempt`
- `payload`
- `artifact_version`
- `parent_job_id`
- lease/timing/error metadata

### Asset storage

`server/fastapi/services/storage.py` abstracts runtime file storage. It can use Firebase Storage or a local `runtime_data/books/{book_id}` directory depending on configuration. Runtime assets are served through the authenticated `/runtime/books/...` route, so access stays book-owner scoped.

## Canonical pipeline and lifecycle

### Stage order

The canonical pipeline in `server/fastapi/services/canonical_pipeline.py` processes books in this order:

1. `ingest_pdf`
2. `reader_index`
3. `image_generation`
4. `audio_starter`
5. `audio_backfill`

### End-to-end flow

1. Upload validates the PDF and creates the initial Firestore book document.
2. The source PDF is stored through the storage abstraction.
3. `ensure_book_processing(book_id)` enqueues an ingest job.
4. `ingest_pdf` extracts page text and makes reading available.
5. `reader_index` derives chapters, scenes, characters, glossary/chat context, image plans, and audio plans.
6. Image jobs generate and store selected scene art.
7. Audio starter creates an initial playable segment.
8. Audio backfill can fill out the remaining narration plan later.

### Lifecycle tracking

Book readiness is represented through several coordinated fields:

- `lifecycle_status`
  - coarse stage like `uploaded`, `ingesting`, `reader_ready`, `enriching`, `complete`, `failed`
- `capabilities`
  - feature-specific readiness for `read`, `chat`, `images`, `audio`
- `feature_state`
  - derived booleans like `reader_ready`, `chat_ready`, `images_ready`, `audio_starter_ready`
- `phases`
  - per-stage progress/timestamps/error state
- `active_jobs`
  - pending/running work projection for the UI

This combined runtime state powers both the library badges and the reader feature toggles.

## AI and model usage

### Platform services

- Client auth: Firebase Web SDK
- Server auth verification: Firebase Admin
- Database: Firestore
- Asset storage: Firebase Storage or local runtime storage through `StorageService`

### AI responsibilities

The backend uses Google GenAI / Gemini-backed agents and services for:

- reader chat
- selection explanations
- dictionary/context explanations
- translation
- image planning and generation
- text-to-speech audio generation

Reader-facing AI is intentionally bounded by visible reading progress inside `ReaderAIService`, which gathers only context up to the reader's current page.

## Important caveats

### Legacy compatibility exists on purpose

`server/fastapi/deps.py` contains compatibility helpers that normalize older lifecycle values and backfill missing capability/feature-state data for legacy book records.

Examples:

- `fully_enriched` -> `complete`
- `ready` -> `complete`
- `error` -> `failed`

### Older endpoint styles still exist

The backend still has some older endpoint families, but the current reader path uses newer canonical endpoints. For example, the reader now uses `/api/books/{book_id}/selection/explain` rather than the older `/api/definition*` family.

### Reading can become ready before every feature does

BookLume does not wait for all enrichments before letting the user read. Reading becomes usable after ingest; chat becomes usable after reader indexing; audio can be usable in starter form before full backfill; images can be partial.

### `PR_PLAN_AND_STATUS.md` is not the source of truth

That file is useful for roadmap and cleanup context, but this overview is based on current source behavior. Planned items should not be treated as shipped unless they are reflected in the code.

## Mental model for the project

The simplest accurate model is:

1. React renders the product experience and delegates feature loading to hooks.
2. FastAPI owns auth verification, lifecycle truth, and API contracts.
3. Firestore stores both the top-level book runtime state and the derived content graph.
4. The canonical pipeline turns a raw PDF into reader pages plus optional AI enrichments.
5. The frontend does not guess readiness; it renders what the backend says is ready.

That is how BookLume works today.
