# BookLume Server Setup

This repo currently uses two backend entrypoints:

- `server/fastapi`: the API used by the current BookLume client for upload, processing, reader AI, translation, and ownership checks
- `server/fastapi/worker.py`: the worker service that runs durable pipeline jobs delivered through Pub/Sub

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
- `FIREBASE_STORAGE_BUCKET`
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
- Worker: `http://localhost:8001`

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

### FastAPI Worker

```bash
cd server/fastapi
venv\Scripts\activate
uvicorn worker:app --reload --port 8001
```

## Notes

- The current BookLume client talks directly to the API service for protected book and reader flows.
- The book pipeline is worker-driven via durable Firestore jobs plus Pub/Sub delivery; uploads only enqueue ingest work.
- `PIPELINE_INLINE_DISPATCH=true` keeps local development usable without Pub/Sub, but production should point Pub/Sub push delivery at the worker service.
- If auth succeeds locally but browser requests fail, check Firebase authorized domains and FastAPI `CORS_ORIGINS` first.
- If token verification fails on the server, check that the service-account credentials belong to the same Firebase project as the client web config.
- `FIREBASE_STORAGE_BUCKET` should match the Firebase / Cloud Storage bucket for the same project. Use that as the single source of truth instead of hardcoding a bucket in code.
