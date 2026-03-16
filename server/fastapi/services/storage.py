import os
import shutil
from pathlib import Path
from typing import Optional
from firebase_admin import storage as firebase_storage

from config import settings


class StorageService:
    def __init__(self):
        self.bucket_name = str(settings.firebase_storage_bucket or "")
        self.use_local = self.bucket_name.lower() in ("local", "none", "")
        self.runtime_dir = Path(__file__).resolve().parents[2] / "runtime_data"
        self._bucket = None

    def _get_bucket(self):
        if not self._bucket and not self.use_local:
            try:
                self._bucket = firebase_storage.bucket()
            except Exception as e:
                import logging

                logging.exception(
                    f"Failed to initialize Firebase storage bucket, falling back to local: {e}"
                )
                self.use_local = True
        return self._bucket

    def get_url(self, book_id: str, relative_path: str) -> str:
        """Get the URL for a runtime asset."""
        return f"/runtime/books/{book_id}/{relative_path.lstrip('/')}"

    def save_file(
        self,
        book_id: str,
        relative_path: str,
        content: bytes,
        content_type: str = "application/octet-stream",
    ) -> str:
        """Save a file to storage and return a reference path."""
        bucket = self._get_bucket()
        if not self.use_local and bucket:
            blob_path = f"books/{book_id}/{relative_path.lstrip('/')}"
            blob = bucket.blob(blob_path)
            blob.upload_from_string(content, content_type=content_type)
            return blob_path
        else:
            file_path = self.runtime_dir / "books" / book_id / relative_path.lstrip("/")
            file_path.parent.mkdir(parents=True, exist_ok=True)
            file_path.write_bytes(content)
            return str(file_path)

    def read_file(self, book_id: str, relative_path: str) -> Optional[bytes]:
        """Read a file from storage."""
        bucket = self._get_bucket()
        if not self.use_local and bucket:
            blob_path = f"books/{book_id}/{relative_path.lstrip('/')}"
            blob = bucket.blob(blob_path)
            if not blob.exists():
                return None
            return blob.download_as_bytes()
        else:
            file_path = self.runtime_dir / "books" / book_id / relative_path.lstrip("/")
            if not file_path.exists():
                return None
            return file_path.read_bytes()

    def get_file_stream(self, book_id: str, relative_path: str) -> Optional[bytes]:
        return self.read_file(book_id, relative_path)

    def delete_book_dir(self, book_id: str) -> None:
        """Delete all assets for a book."""
        self.delete_prefix(book_id, "")

        # Always try to clean up local just in case
        book_dir = self.runtime_dir / "books" / book_id
        if book_dir.exists():
            shutil.rmtree(book_dir, ignore_errors=True)

    def delete_prefix(self, book_id: str, prefix_path: str) -> None:
        """Delete all assets for a book matching a prefix."""
        bucket = self._get_bucket()
        if not self.use_local and bucket:
            prefix = f"books/{book_id}/{prefix_path}"
            blobs = bucket.list_blobs(prefix=prefix)
            for blob in blobs:
                blob.delete()
        else:
            target_dir = self.runtime_dir / "books" / book_id / prefix_path
            if target_dir.exists():
                if target_dir.is_dir():
                    shutil.rmtree(target_dir, ignore_errors=True)
                else:
                    target_dir.unlink(missing_ok=True)


storage_service = StorageService()
