# BookLume

**AI-powered reading & storytelling for your books.**

BookLume transforms ordinary PDFs into an interactive reading experience with spoiler-aware AI conversations, contextual explanations, translation, generated illustrations, and audiobook playback.

Upload a book, add it to your personal library, and start reading while BookLume progressively builds the AI-enhanced experience around it.

---

## What is BookLume?

Traditional PDF readers display documents.

BookLume tries to understand the book you're reading.

After uploading a PDF, BookLume processes the book into structured reading artifacts that power an interactive reader called **CozyReader**.

The system is designed so that you don't have to wait for the entire AI pipeline to finish before reading. The book becomes readable as soon as ingestion completes, while features such as AI context, illustrations, and audiobook narration become available progressively.

---

## Features

### 📚 Personal Library

Upload and manage your books from a personal library.

Each book tracks its processing state and shows when reading, AI chat, illustrations, and audio become available.

### 📖 CozyReader

A focused two-page reading experience built around the processed book rather than simply embedding the original PDF.

CozyReader supports:

* two-page spreads
* reading progress
* generated illustrations
* AI chat
* contextual explanations
* translation
* audiobook playback

### 💬 Spoiler-Aware AI Chat

Ask questions about characters, events, themes, or confusing parts of the story while you read.

BookLume limits the AI's story context to what the reader has reached so far, reducing the chance of exposing events from later in the book.

### 🔍 Context-Aware Explanations

Select text while reading and ask BookLume to explain it in the context of the story.

Useful for:

* unfamiliar words
* difficult sentences
* references
* character context
* passages that need clarification

### 🌍 Translation

Translate a processed book into another language.

Translations are generated asynchronously and stored per book and language so the translated pages can be reused instead of regenerated every time.

### 🎨 AI-Generated Illustrations

BookLume identifies selected scenes during book processing and can generate illustrations connected to those scenes.

Generated artwork is attached to the relevant pages and displayed directly inside the reading experience.

### 🎧 Progressive Audiobooks

BookLume can generate audiobook narration from the processed book.

Instead of waiting for the entire audiobook to finish, the pipeline can create an initial playable segment first and continue generating the rest in the background.

### 👤 Guest-First Authentication

Reading doesn't require creating an account immediately.

BookLume uses Firebase Anonymous Authentication so users can begin with a guest session and later upgrade to Google or email/password authentication while preserving the same user identity.

---

## How It Works

```mermaid
flowchart LR
    A[Upload PDF] --> B[Ingest PDF]
    B --> C[Reader Ready]
    C --> D[Reader Index]
    D --> E[AI Chat & Context]
    D --> F[Image Generation]
    D --> G[Audio Starter]
    G --> H[Audio Backfill]

    C --> I[CozyReader]
    E --> I
    F --> I
    G --> I
    H --> I
```

Book processing currently follows five main stages:

1. **PDF ingestion** — extracts and stores readable page content.
2. **Reader indexing** — derives chapters, scenes, characters, glossary context, chat context, image plans, and audio plans.
3. **Image generation** — creates illustrations for selected scenes.
4. **Audio starter** — creates an initial playable audiobook segment.
5. **Audio backfill** — generates the remaining audiobook narration.

Reading becomes available before every enrichment stage is complete.

---

## Architecture

```mermaid
flowchart LR
    CLIENT[React + Vite Client]

    AUTH[Firebase Authentication]
    API[FastAPI Backend]
    DB[(Cloud Firestore)]
    STORAGE[Firebase Storage / Local Storage]
    PIPELINE[Canonical Processing Pipeline]
    AI[Google GenAI / Vertex AI]

    CLIENT --> AUTH
    CLIENT -->|Firebase ID Token + API Requests| API

    API --> DB
    API --> STORAGE
    API --> PIPELINE

    PIPELINE --> AI
    PIPELINE --> DB
    PIPELINE --> STORAGE
```

The repository contains two main application layers:

```text
booklume-v2/
├── client/                  # React + Vite frontend
│   ├── src/
│   │   ├── components/
│   │   ├── contexts/
│   │   ├── hooks/
│   │   └── lib/
│   └── package.json
│
├── server/
│   └── fastapi/             # FastAPI backend + processing pipeline
│       ├── agents/
│       ├── routers/
│       ├── services/
│       ├── main.py
│       └── requirements.txt
│
├── PROJECT_OVERVIEW.md      # Detailed internal architecture overview
├── PR_PLAN_AND_STATUS.md
└── flow-diagram.html
```

### Frontend

The frontend is a React single-page application built with Vite and TypeScript.

Feature-specific hooks act as the boundary between the UI and backend, including hooks for:

* book management
* uploads
* book streaming
* reader AI
* definitions
* translation
* audiobooks
* page layout

The active reader flow uses polling against the canonical FastAPI endpoints to progressively retrieve processing state and book content.

### Backend

FastAPI owns:

* Firebase token verification
* book ownership checks
* uploads
* lifecycle state
* Firestore access
* storage
* AI reader features
* translation
* image generation
* audiobook generation
* background processing

### Data Layer

BookLume uses **Cloud Firestore** as its primary database.

Each book maintains its own structured content graph containing data such as:

* pages
* chapters
* characters
* scenes
* story states
* dialogue segments
* glossary contexts
* chat indexes
* image assets
* audio segments
* translations

Runtime assets can be stored in Firebase Storage or local storage during development.

---

## Tech Stack

### Frontend

* React 18
* TypeScript
* Vite
* Firebase Web SDK
* Radix UI
* Motion
* Lucide
* React Markdown
* Vitest

### Backend

* Python
* FastAPI
* Pydantic
* Firebase Admin SDK
* PyMuPDF
* Uvicorn

### Infrastructure & AI

* Firebase Authentication
* Cloud Firestore
* Firebase / Google Cloud Storage
* Google Cloud Pub/Sub
* Vertex AI
* Google GenAI / Gemini

---

## Getting Started

### Prerequisites

You'll need:

* Node.js and npm
* Python 3 and pip
* a Firebase project
* a Google Cloud project
* Firebase Authentication enabled
* Firestore
* Vertex AI / Google GenAI access

For Firebase Authentication, enable:

* Anonymous
* Google
* Email/Password

Also add your frontend domains to the Firebase Authentication **Authorized domains** list.

---

## 1. Clone the Repository

```bash
git clone https://github.com/nkcbuilds/booklume-v2.git
cd booklume-v2
```

---

## 2. Configure the Frontend

Move into the client:

```bash
cd client
npm install
```

Copy:

```text
client/.env.example
```

to:

```text
client/.env
```

Configure the following variables:

```env
VITE_FIREBASE_API_KEY=your_firebase_web_api_key
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_STORAGE_BUCKET=your-project.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=your_messaging_sender_id
VITE_FIREBASE_APP_ID=your_firebase_app_id

VITE_FASTAPI_URL=http://localhost:8000
```

Start the frontend:

```bash
npm run dev
```

The client runs at:

```text
http://localhost:3000
```

---

## 3. Configure the Backend

From the repository root:

```bash
cd server/fastapi
```

Create a virtual environment:

```bash
python -m venv venv
```

Activate it.

### Windows

```bash
venv\Scripts\activate
```

### macOS / Linux

```bash
source venv/bin/activate
```

Install dependencies:

```bash
pip install -r requirements.txt
```

Copy:

```text
server/fastapi/.env.example
```

to:

```text
server/fastapi/.env
```

A minimal local configuration looks like:

```env
GCP_PROJECT_ID=your-project-id
GOOGLE_APPLICATION_CREDENTIALS=./service-account-key.json

GCP_LOCATION=global

FIREBASE_STORAGE_BUCKET=local

HOST=0.0.0.0
PORT=8000

CORS_ORIGINS=http://localhost:3000,http://localhost:5173

BOOKS_QUERY_SERVER_SORT=false

MAX_UPLOAD_BYTES=52428800

PIPELINE_INLINE_DISPATCH=true
```

Then start FastAPI:

```bash
uvicorn main:app --reload --port 8000
```

The API runs at:

```text
http://localhost:8000
```

Check that the server is running:

```text
GET http://localhost:8000/health
```

---

## Local Development Without Cloud Storage or Pub/Sub

BookLume includes local-development fallbacks to make development easier.

### Local file storage

Set:

```env
FIREBASE_STORAGE_BUCKET=local
```

Uploaded and generated assets will be stored locally under the server runtime data directory.

### In-process pipeline execution

Set:

```env
PIPELINE_INLINE_DISPATCH=true
```

This allows background processing jobs to run locally without configuring Google Cloud Pub/Sub.

Production environments can instead use Pub/Sub-backed distributed pipeline execution.

---

## Environment Variables

### Client

| Variable                            | Description                    |
| ----------------------------------- | ------------------------------ |
| `VITE_FIREBASE_API_KEY`             | Firebase web API key           |
| `VITE_FIREBASE_AUTH_DOMAIN`         | Firebase authentication domain |
| `VITE_FIREBASE_PROJECT_ID`          | Firebase project ID            |
| `VITE_FIREBASE_STORAGE_BUCKET`      | Firebase storage bucket        |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Firebase messaging sender ID   |
| `VITE_FIREBASE_APP_ID`              | Firebase application ID        |
| `VITE_FASTAPI_URL`                  | FastAPI backend URL            |

### Server

| Variable                         | Description                                        |
| -------------------------------- | -------------------------------------------------- |
| `GCP_PROJECT_ID`                 | Google Cloud project used by the backend           |
| `GOOGLE_APPLICATION_CREDENTIALS` | Firebase Admin / Google Cloud credentials          |
| `GCP_LOCATION`                   | Vertex AI region                                   |
| `FIREBASE_STORAGE_BUCKET`        | Cloud Storage bucket or `local`                    |
| `HOST`                           | FastAPI listen address                             |
| `PORT`                           | FastAPI port                                       |
| `CORS_ORIGINS`                   | Frontend origins allowed to access the API         |
| `BOOKS_QUERY_SERVER_SORT`        | Enable Firestore server-side library sorting       |
| `MAX_UPLOAD_BYTES`               | Maximum uploaded PDF size                          |
| `PIPELINE_PUBSUB_TOPIC`          | Pub/Sub topic used for distributed jobs            |
| `PIPELINE_PUSH_TOKEN`            | Secret used to authenticate pipeline push requests |
| `PIPELINE_JOB_LEASE_SECONDS`     | Maximum pipeline job lease duration                |
| `PIPELINE_INLINE_DISPATCH`       | Run processing jobs inside the API process         |

---

## API

The FastAPI backend exposes the core BookLume API.

### Health & User

```text
GET  /health
GET  /api/me
```

### Books

```text
POST /api/books/upload
GET  /api/books
GET  /api/books/{book_id}
GET  /api/books/{book_id}/status
GET  /api/books/{book_id}/pages
GET  /api/books/{book_id}/pipeline
```

### Reader AI

```text
POST /api/books/{book_id}/chat
POST /api/books/{book_id}/selection/explain
```

### Translation

```text
POST /api/books/{book_id}/translate
GET  /api/books/{book_id}/translations/{lang}/status
GET  /api/books/{book_id}/translations/{lang}/pages
```

### Images

```text
GET /api/books/{book_id}/images
```

### Audiobooks

```text
POST /api/books/{book_id}/audio/generate
GET  /api/books/{book_id}/audio/manifest
```

Runtime assets are served through authenticated book-scoped routes.

---

## Development Commands

### Frontend development

```bash
cd client
npm run dev
```

### Frontend tests

```bash
cd client
npm test
```

### Production frontend build

```bash
cd client
npm run build
```

### FastAPI development server

```bash
cd server/fastapi
uvicorn main:app --reload --port 8000
```

---

## Design Principles

BookLume is built around a few core ideas.

### Reading comes first

Users shouldn't have to wait for every AI enrichment job before opening their book.

### AI should respect reading progress

Reader-facing AI receives story context only up to the reader's current position whenever possible.

### Enrichment should be progressive

Reading, chat, illustrations, and audio have independent readiness states.

### The book is more than a PDF

The processing pipeline converts the source document into a structured content graph that can power different reading experiences instead of treating the PDF as a static file.

---

## Current Status

BookLume v2 currently includes the core architecture for:

* PDF upload and processing
* personal libraries
* guest and registered authentication
* CozyReader
* spoiler-aware reader chat
* contextual text explanations
* translation
* AI-generated scene illustrations
* progressive audiobook generation
* capability-aware background processing

The project is continuing to evolve as the reader, processing pipeline, and AI enrichment systems are refined.

---

## Repository

Created and maintained by [NKC Builds](https://github.com/nkcbuilds).

**BookLume — turn a book into an experience.**
