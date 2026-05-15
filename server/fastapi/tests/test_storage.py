import unittest
from pathlib import Path

# Ensure settings loads gracefully even if env vars are missing for test
import os

_original_env = {
    "GCP_PROJECT_ID": os.environ.get("GCP_PROJECT_ID"),
    "FIREBASE_STORAGE_BUCKET": os.environ.get("FIREBASE_STORAGE_BUCKET"),
    "PIPELINE_PUSH_TOKEN": os.environ.get("PIPELINE_PUSH_TOKEN"),
}

os.environ["GCP_PROJECT_ID"] = "test-project"
os.environ["FIREBASE_STORAGE_BUCKET"] = "local"
os.environ["PIPELINE_PUSH_TOKEN"] = "test-token"

from services.storage import StorageService


class TestStorageService(unittest.TestCase):
    @classmethod
    def tearDownClass(cls):
        for key, value in _original_env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value

    def setUp(self):
        self.storage = StorageService()
        self.storage.use_local = True  # Force local for tests
        self.book_id = "test_book_123"
        self.test_content = b"test content"
        self.relative_path = "source.pdf"

    def tearDown(self):
        # Clean up test artifacts
        self.storage.delete_book_dir(self.book_id)

    def test_save_and_read_local(self):
        # Save file
        saved_path = self.storage.save_file(
            self.book_id, self.relative_path, self.test_content
        )
        self.assertTrue(
            saved_path.replace("\\", "/").endswith(
                f"books/{self.book_id}/{self.relative_path}"
            )
        )

        # Read file
        content = self.storage.read_file(self.book_id, self.relative_path)
        self.assertEqual(content, self.test_content)

    def test_delete_book_dir_local(self):
        self.storage.save_file(self.book_id, self.relative_path, self.test_content)
        self.storage.save_file(self.book_id, "audio/test.mp3", self.test_content)

        self.assertIsNotNone(self.storage.read_file(self.book_id, self.relative_path))

        self.storage.delete_book_dir(self.book_id)

        self.assertIsNone(self.storage.read_file(self.book_id, self.relative_path))
        self.assertIsNone(self.storage.read_file(self.book_id, "audio/test.mp3"))

    def test_delete_prefix_local(self):
        self.storage.save_file(self.book_id, "audio/test.mp3", self.test_content)
        self.storage.save_file(self.book_id, "images/test.jpg", self.test_content)

        self.storage.delete_prefix(self.book_id, "audio/")

        self.assertIsNone(self.storage.read_file(self.book_id, "audio/test.mp3"))
        self.assertIsNotNone(self.storage.read_file(self.book_id, "images/test.jpg"))


if __name__ == "__main__":
    unittest.main()
