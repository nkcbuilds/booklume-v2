import os
import shutil
from pathlib import Path
from typing import Optional
from firebase_admin import storage as firebase_storage
from google.api_core import exceptions as gcloud_exceptions

from config import settings


class StorageService:
    def __init__(self):
        self.bucket_name = str(settings.firebase_storage_bucket or "")
        self.use_local = self.bucket_name.lower() in ("local", "none", "")
        self.runtime_dir = Path(__file__).resolve().parents[2] / "runtime_data"
        self._bucket = None

    def _fallback_to_local(self, reason: str) -> None:
        import logging

        if not self.use_local:
            logging.warning(
                "Falling back to local runtime storage at %s: %s",
                self.runtime_dir,
                reason,
            )
        self.use_local = True
        self._bucket = None

    def _get_bucket(self):
        if not self._bucket and not self.use_local:
            try:
                self._bucket = firebase_storage.bucket()
            except Exception as e:
                self._fallback_to_local(
                    f"failed to initialize Firebase storage bucket: {e}"
                )
        return self._bucket

    def _safe_path(self, book_id: str, relative_path: str) -> Path:
        base_dir = (self.runtime_dir / "books" / book_id).resolve()
        target = (base_dir / relative_path.lstrip("/")).resolve()
        if not target.is_relative_to(base_dir):
            raise ValueError(f"Invalid path: {relative_path}")
        return target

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
            try:
                blob = bucket.blob(blob_path)
                blob.upload_from_string(content, content_type=content_type)
                return blob_path
            except (
                gcloud_exceptions.NotFound,
                gcloud_exceptions.Forbidden,
                gcloud_exceptions.GoogleAPIError,
            ) as e:
                self._fallback_to_local(f"cloud upload failed for bucket {self.bucket_name}: {e}")
        else:
            pass

        file_path = self._safe_path(book_id, relative_path)
        file_path.parent.mkdir(parents=True, exist_ok=True)
        file_path.write_bytes(content)
        return str(file_path)

    def read_file(self, book_id: str, relative_path: str) -> Optional[bytes]:
        """Read a file from storage."""
        bucket = self._get_bucket()
        if not self.use_local and bucket:
            try:
                blob_path = f"books/{book_id}/{relative_path.lstrip('/')}"
                blob = bucket.blob(blob_path)
                if not blob.exists():
                    return None
                return blob.download_as_bytes()
            except (
                gcloud_exceptions.NotFound,
                gcloud_exceptions.Forbidden,
                gcloud_exceptions.GoogleAPIError,
            ) as e:
                self._fallback_to_local(f"cloud read failed for bucket {self.bucket_name}: {e}")
        else:
            pass

        file_path = self._safe_path(book_id, relative_path)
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
            try:
                prefix = f"books/{book_id}/{prefix_path}"
                blobs = bucket.list_blobs(prefix=prefix)
                for blob in blobs:
                    blob.delete()
                return
            except (
                gcloud_exceptions.NotFound,
                gcloud_exceptions.Forbidden,
                gcloud_exceptions.GoogleAPIError,
            ) as e:
                self._fallback_to_local(
                    f"cloud delete failed for bucket {self.bucket_name}: {e}"
                )
        else:
            pass

        target_dir = self._safe_path(book_id, prefix_path)
        if target_dir.exists():
            if target_dir.is_dir():
                shutil.rmtree(target_dir, ignore_errors=True)
            else:
                target_dir.unlink(missing_ok=True)


storage_service = StorageService()
