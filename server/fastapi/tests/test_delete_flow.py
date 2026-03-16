import unittest
from unittest.mock import MagicMock, patch
import os

os.environ["GCP_PROJECT_ID"] = "test-project"
os.environ["FIREBASE_STORAGE_BUCKET"] = "local"
os.environ["PIPELINE_PUSH_TOKEN"] = "test-token"

from main import delete_book

class TestDeleteFlow(unittest.IsolatedAsyncioTestCase):
    @patch('main.db')
    @patch('services.storage.storage_service.delete_book_dir')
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

if __name__ == '__main__':
    unittest.main()
