"""
Storytopia FastAPI Microservice
Handles PDF parsing, Gemini 3 integration, and AI features
"""

import os
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

load_dotenv()

# Pre-load shared dependencies
from deps import pipeline_service

# Import routers
from routers import (
    upload,
    books,
    chat,
    dictionary,
    audio,
    images,
    translation,
    pipeline,
    runtime,
    auth,
)

# ============================================
# FastAPI App
# ============================================
app = FastAPI(
    title="Storytopia FastAPI Service",
    description="Microservice for PDF parsing, Gemini 3, and AI tasks",
    version="2.0.0",
)

if pipeline_service:
    _runtime_dir = Path(str(pipeline_service.runtime_dir))
else:
    _runtime_dir = None

cors_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://localhost:5173")
origins = [o.strip() for o in cors_origins.split(",") if o.strip()]
allow_credentials = True
if "*" in origins:
    allow_credentials = False
    origins = ["*"]
    print("[CORS] Warning: wildcard origin configured; credentials disabled")

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=allow_credentials,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allow_headers=["Authorization", "Content-Type", "X-Pipeline-Token"],
    expose_headers=["Content-Length"],
)

# Include routers
app.include_router(auth.router)
app.include_router(upload.router)
app.include_router(books.router)
app.include_router(chat.router)
app.include_router(dictionary.router)
app.include_router(audio.router)
app.include_router(images.router)
app.include_router(translation.router)
app.include_router(pipeline.router)
app.include_router(runtime.router)

# ============================================
if __name__ == "__main__":
    import uvicorn

    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", 8000))

    print(f"""
+------------------------------------------------------------+
¦           Storytopia FastAPI Service v2.0                   ¦
¦------------------------------------------------------------¦
¦  ✓ Server running on http://{host}:{port}                   ¦
¦  ✓ Docs available at http://localhost:{port}/docs           ¦
¦  ✓ Gemini 3 + Imagen 3 Integration                         ¦
+------------------------------------------------------------+
    """)

    uvicorn.run(app, host=host, port=port)
