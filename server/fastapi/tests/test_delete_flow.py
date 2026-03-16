import unittest
from unittest.mock import MagicMock, patch
import os
from fastapi import HTTPException


class TestDeleteFlow(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        cls._original_env = {
            "GCP_PROJECT_ID": os.environ.get("GCP_PROJECT_ID"),
            "FIREBASE_STORAGE_BUCKET": os.environ.get("FIREBASE_STORAGE_BUCKET"),
            "PIPELINE_PUSH_TOKEN": os.environ.get("PIPELINE_PUSH_TOKEN"),
        }
        os.environ["GCP_PROJECT_ID"] = "test-project"
        os.environ["FIREBASE_STORAGE_BUCKET"] = "local"
        os.environ["PIPELINE_PUSH_TOKEN"] = "test-token"

        global delete_book
        from main import delete_book

    @classmethod
    def tearDownClass(cls):
        for key, value in cls._original_env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value

    @patch("main.db")
    @patch("services.storage.storage_service.delete_book_dir")
    async def test_delete_book(self, mock_delete_dir, mock_db):
        # Setup mocks
        mock_book_ref = MagicMock()
        mock_book_doc = MagicMock()
        mock_book_doc.exists = True
        mock_book_doc.to_dict.return_value = {"user_id": "user1"}
        mock_book_ref.get.return_value = mock_book_doc

        mock_db.collection.return_value.document.return_value = mock_book_ref

        mock_batch = MagicMock()
        mock_db.batch.return_value = mock_batch

        # Call delete_book
        token = {"uid": "user1"}
        response = await delete_book("book123", token)

        # Verify
        self.assertEqual(response, {"status": "success", "message": "Book deleted"})
        mock_batch.delete.assert_any_call(mock_book_ref)
        self.assertTrue(mock_batch.commit.called)
        mock_delete_dir.assert_called_once_with("book123")

    @patch("main.db")
    @patch("services.storage.storage_service.delete_book_dir")
    async def test_delete_book_not_found(self, mock_delete_dir, mock_db):
        mock_book_ref = MagicMock()
        mock_book_doc = MagicMock()
        mock_book_doc.exists = False
        mock_book_ref.get.return_value = mock_book_doc
        mock_db.collection.return_value.document.return_value = mock_book_ref

        mock_batch = MagicMock()
        mock_db.batch.return_value = mock_batch

        token = {"uid": "user1"}
        with self.assertRaises(HTTPException) as context:
            await delete_book("book123", token)

        self.assertEqual(context.exception.status_code, 404)
        mock_batch.delete.assert_not_called()
        mock_delete_dir.assert_not_called()

    @patch("main.db")
    @patch("services.storage.storage_service.delete_book_dir")
    async def test_delete_book_forbidden(self, mock_delete_dir, mock_db):
        mock_book_ref = MagicMock()
        mock_book_doc = MagicMock()
        mock_book_doc.exists = True
        mock_book_doc.to_dict.return_value = {"user_id": "different_user"}
        mock_book_ref.get.return_value = mock_book_doc
        mock_db.collection.return_value.document.return_value = mock_book_ref

        mock_batch = MagicMock()
        mock_db.batch.return_value = mock_batch

        token = {"uid": "user1"}
        with self.assertRaises(HTTPException) as context:
            await delete_book("book123", token)

        self.assertEqual(context.exception.status_code, 403)
        mock_batch.delete.assert_not_called()
        mock_delete_dir.assert_not_called()

    @patch("main.db", new=None)
    @patch("services.storage.storage_service.delete_book_dir")
    async def test_delete_book_db_unavailable(self, mock_delete_dir):
        token = {"uid": "user1"}
        with self.assertRaises(HTTPException) as context:
            await delete_book("book123", token)

        self.assertEqual(context.exception.status_code, 503)
        mock_delete_dir.assert_not_called()


if __name__ == "__main__":
    unittest.main()
