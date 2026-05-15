# BookLume Server Setup

This repo currently uses one active local backend entrypoint in this checkout:

- `server/fastapi`: the API used by the current BookLume client for upload, processing, reader AI, translation, and ownership checks

## Required External Setup

### Firebase

Your Firebase project must have these sign-in providers enabled:

- Anonymous
- Google
- Email/Password

You also need to add your local and deployed frontend domains to Firebase Authentication authorized domains.

### Firebase Admin Credentials

FastAPI verifies Firebase bearer tokens using the Admin SDK. The credential file is intentionally not tracked in git.

Set `GOOGLE_APPLICATION_CREDENTIALS` to a local service-account JSON path.

### GCP / Vertex AI

FastAPI also expects:

- `GCP_PROJECT_ID`
- `GCP_LOCATION`
- `FIREBASE_STORAGE_BUCKET` or local fallback storage
- `PIPELINE_PUBSUB_TOPIC`
- Optional: `PIPELINE_PUSH_TOKEN`
- Optional local-dev fallback: `PIPELINE_INLINE_DISPATCH=true`

## Environment Files

Checked-in examples now exist for the current services:

- `client/.env.example`
- `server/fastapi/.env.example`

Copy them to `.env` locally and fill in your project-specific values.

## Local Ports

- Client: `http://localhost:3000`
- FastAPI: `http://localhost:8000`
- Worker: compatibility entrypoint only (not started in default local flow)

## Run Locally

### Client

```bash
cd client
npm install
copy .env.example .env
npm run dev
```

### FastAPI API

```bash
cd server/fastapi
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
uvicorn main:app --reload --port 8000
```

## Notes

- The current BookLume client talks directly to the API service for protected book and reader flows.
- This checkout currently uses in-process pipeline dispatch for local development; `server/fastapi/worker.py` now exists only as a compatibility ASGI entrypoint. The worker endpoint (`http://localhost:8001`) is only required for remote/production deployments or advanced testing.
- Library listing defaults to client-side sort to avoid hard-failing on missing Firestore composite indexes in dev. To force server-side sorting, set `BOOKS_QUERY_SERVER_SORT=true` and create the recommended composite index (`books`: `user_id` asc + `created_at` desc).
- `PIPELINE_INLINE_DISPATCH=true` keeps local development usable without Pub/Sub. Production can still use a separate worker/service if that is added back.
- If auth succeeds locally but browser requests fail, check Firebase authorized domains and FastAPI `CORS_ORIGINS` first.
- If token verification fails on the server, check that the service-account credentials belong to the same Firebase project as the client web config.
- If no Cloud Storage bucket exists for the project yet, set `FIREBASE_STORAGE_BUCKET=local` for local development so uploads are stored under `server/runtime_data/`.
