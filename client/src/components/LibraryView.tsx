import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, BookOpen, Plus, Loader2, Trash2, AlertTriangle, X } from 'lucide-react';
import UploadModal from './UploadModal';
import { useBooks } from '../hooks/useBooks';
import { useAuth } from '../contexts/AuthContext';

interface LibraryViewProps {
  onBack: () => void;
  onOpenBook: (bookId: string, bookTitle: string) => void;
  onViewProfile: () => void;
  onUpgradeAccount: () => void;
}

export default function LibraryView({ onBack, onOpenBook, onViewProfile, onUpgradeAccount }: LibraryViewProps) {
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [bookToDelete, setBookToDelete] = useState<{ id: string; title: string } | null>(null);
  const [isDeletingId, setIsDeletingId] = useState<string | null>(null);

  const { books, isLoading, deleteBook } = useBooks();
  const { user, isAnonymous } = useAuth();
  const initialsSource = user?.displayName || user?.email || 'Guest Reader';
  const initials = initialsSource
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'GR';

  const handleDelete = async () => {
    if (!bookToDelete) return;

    try {
      setIsDeletingId(bookToDelete.id);
      setBookToDelete(null); // Close modal immediately
      await deleteBook(bookToDelete.id);
    } catch (err) {
      console.error('Failed to delete book:', err);
      alert('Failed to delete book');
    } finally {
      setIsDeletingId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#FDFCF6] p-8">
      {/* Header */}
      <motion.div
        initial={{ y: -20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.5 }}
        className="max-w-7xl mx-auto mb-12"
      >
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-4">
            <button
              onClick={onBack}
              className="flex items-center gap-2 px-4 py-2 bg-white border-4 border-[#18181B] rounded-lg font-bold hover:translate-x-1 hover:translate-y-1 shadow-[4px_4px_0px_0px_#18181B] hover:shadow-[6px_6px_0px_0px_#18181B] transition-all duration-200"
            >
              <ArrowLeft className="w-5 h-5" />
              Back to Home
            </button>

            {isAnonymous && books.length > 0 && (
              <button
                onClick={onUpgradeAccount}
                className="px-5 py-2 bg-[#FDE047] border-4 border-[#18181B] rounded-full font-black text-[#18181B] shadow-[4px_4px_0px_0px_#18181B] hover:shadow-[6px_6px_0px_0px_#18181B] hover:translate-x-[-2px] hover:translate-y-[-2px] transition-all duration-200"
              >
                Save My Library
              </button>
            )}
          </div>

          <button
            onClick={onViewProfile}
            className="flex items-center gap-3 px-4 py-2 bg-white border-4 border-[#18181B] rounded-full font-bold shadow-[4px_4px_0px_0px_#18181B] hover:shadow-[6px_6px_0px_0px_#18181B] hover:translate-x-[-2px] hover:translate-y-[-2px] transition-all duration-200"
          >
            <div className="w-10 h-10 bg-[#FDE047] border-3 border-[#18181B] rounded-full flex items-center justify-center text-sm font-black text-[#18181B]">
              {initials}
            </div>
            <span className="pr-2">{isAnonymous ? 'Guest Profile' : 'Profile'}</span>
          </button>
        </div>

        <h1 className="text-6xl font-black text-[#18181B] mb-2">Your Library</h1>
        <p className="text-xl font-bold text-[#52525B]">
          {isAnonymous
            ? 'Your guest library stays on this device until you sign out'
            : 'Choose a book to start reading, or upload a new one'}
        </p>
      </motion.div>

      {/* Books Grid */}
      <motion.div
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.5, delay: 0.2 }}
        className="max-w-7xl mx-auto"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
          {/* Upload New Book Card */}
          <motion.button
            whileHover={{ y: -4 }}
            onClick={() => setShowUploadModal(true)}
            className="bg-white border-4 border-dashed border-[#18181B] rounded-2xl p-8 aspect-[3/4] flex flex-col items-center justify-center gap-4 hover:shadow-[8px_8px_0px_0px_#18181B] transition-all duration-200 shadow-[4px_4px_0px_0px_#18181B]"
          >
            <div className="w-20 h-20 bg-[#FDE047] border-4 border-[#18181B] rounded-full flex items-center justify-center">
              <Plus className="w-10 h-10 text-[#18181B]" strokeWidth={3} />
            </div>
            <div className="text-center">
              <p className="text-2xl font-black text-[#18181B] mb-1">Upload New</p>
              <p className="text-sm font-semibold text-[#71717A]">Add a book to your library</p>
            </div>
          </motion.button>

          {/* Loading State */}
          {isLoading && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="bg-white border-4 border-[#18181B] rounded-2xl p-8 aspect-[3/4] flex flex-col items-center justify-center gap-4 shadow-[4px_4px_0px_0px_#18181B]"
            >
              <Loader2 className="w-12 h-12 animate-spin text-[#71717A]" />
              <p className="text-lg font-bold text-[#71717A]">Loading your library...</p>
            </motion.div>
          )}

          {/* Empty State */}
          {!isLoading && books.length === 0 && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
              className="bg-[#FEF3C7] border-4 border-[#18181B] rounded-2xl p-8 aspect-[3/4] flex flex-col items-center justify-center gap-4 shadow-[4px_4px_0px_0px_#18181B] col-span-1"
            >
              <BookOpen className="w-16 h-16 text-[#18181B]" strokeWidth={2} />
              <div className="text-center">
                <p className="text-xl font-black text-[#18181B] mb-2">No books yet!</p>
                <p className="text-sm font-semibold text-[#71717A]">Upload your first PDF to get started</p>
              </div>
            </motion.div>
          )}

          {/* Existing Books (Real Data) */}
          {!isLoading && books.map((book, index) => {
            const isDeleting = isDeletingId === book.id;
            const lifecycle = book.lifecycle_status || book.status || 'uploaded';
            const openLabel = book.reader_ready ? 'Open now' : lifecycle === 'failed' ? 'Needs attention' : 'Preparing...';
            return (
              <motion.div
                key={book.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: isDeleting ? 0.5 : 1, y: 0, scale: isDeleting ? 0.95 : 1 }}
                transition={{ delay: 0.3 + index * 0.1 }}
                whileHover={{ y: isDeleting ? 0 : -4 }}
                className="relative group h-full"
              >
                {isDeleting && (
                  <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/50 backdrop-blur-sm rounded-2xl border-4 border-transparent">
                    <div className="bg-white p-3 rounded-full shadow-lg border-2 border-[#18181B]">
                      <Loader2 className="w-6 h-6 animate-spin text-[#18181B]" />
                    </div>
                  </div>
                )}
                <button
                  onClick={() => !isDeleting && onOpenBook(book.id, book.title)}
                  disabled={isDeleting}
                  className="w-full h-full bg-white border-4 border-[#18181B] rounded-2xl p-8 aspect-[3/4] flex flex-col items-start justify-between hover:shadow-[8px_8px_0px_0px_#18181B] transition-all duration-200 shadow-[4px_4px_0px_0px_#18181B] text-left disabled:cursor-not-allowed"
                >
                  <div className="w-16 h-16 bg-[#E5E1D8] border-4 border-[#18181B] rounded-xl flex items-center justify-center mb-4 group-hover:bg-[#FDE047] transition-colors">
                    <BookOpen className="w-8 h-8 text-[#18181B]" strokeWidth={2.5} />
                  </div>

                  <div>
                    <h3 className="text-xl font-black text-[#18181B] mb-2 line-clamp-3">
                      {book.title}
                    </h3>
                    {book.author && (
                      <p className="text-sm font-semibold text-[#71717A]">
                        by {book.author}
                      </p>
                    )}
                  </div>

                  <div className="w-full mt-4 pt-4 border-t-2 border-[#E5E1D8]">
                    <div className="flex items-center justify-between text-xs font-bold text-[#A1A1AA]">
                      <span>{book.page_count} pages</span>
                      <span>{openLabel}</span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <span className={`rounded-full border-2 px-2 py-1 text-[10px] font-black uppercase tracking-wide ${book.reader_ready ? 'border-[#22C55E] bg-[#DCFCE7] text-[#166534]' : 'border-[#D4D4D8] bg-[#F4F4F5] text-[#71717A]'}`}>
                        Read
                      </span>
                      <span className={`rounded-full border-2 px-2 py-1 text-[10px] font-black uppercase tracking-wide ${book.capabilities?.chat === 'ready' ? 'border-[#22C55E] bg-[#DCFCE7] text-[#166534]' : 'border-[#D4D4D8] bg-[#F4F4F5] text-[#71717A]'}`}>
                        Chat
                      </span>
                      <span className={`rounded-full border-2 px-2 py-1 text-[10px] font-black uppercase tracking-wide ${(book.capabilities?.images === 'ready' || book.capabilities?.images === 'partial') ? 'border-[#22C55E] bg-[#DCFCE7] text-[#166534]' : 'border-[#D4D4D8] bg-[#F4F4F5] text-[#71717A]'}`}>
                        Images
                      </span>
                      <span className={`rounded-full border-2 px-2 py-1 text-[10px] font-black uppercase tracking-wide ${book.capabilities?.audio && ['starter_ready', 'partial', 'ready'].includes(book.capabilities.audio) ? 'border-[#22C55E] bg-[#DCFCE7] text-[#166534]' : 'border-[#D4D4D8] bg-[#F4F4F5] text-[#71717A]'}`}>
                        Audio
                      </span>
                    </div>
                  </div>
                </button>

                {/* Delete Button (Moved to top-right inside card) */}
                {!isDeleting && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setBookToDelete({ id: book.id, title: book.title });
                    }}
                    className="absolute top-4 right-4 p-2 bg-[#fee2e2] text-red-500 rounded-lg border-2 border-transparent hover:border-red-500 opacity-0 group-hover:opacity-100 transition-all duration-200 z-10 shadow-sm hover:shadow-md"
                    title="Delete Book"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </motion.div>
            )
          })}
        </div>
      </motion.div>

      {/* Upload Modal */}
      {showUploadModal && (
        <UploadModal
          onClose={() => setShowUploadModal(false)}
          onComplete={(result) => {
            setShowUploadModal(false);
            onOpenBook(result.book_id, result.title);
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {bookToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white border-4 border-[#18181B] rounded-2xl p-6 w-full max-w-md shadow-[8px_8px_0px_0px_#18181B] relative"
            >
              <button
                onClick={() => setBookToDelete(null)}
                className="absolute top-4 right-4 text-[#71717A] hover:text-[#18181B] transition-colors"
              >
                <X className="w-6 h-6" />
              </button>

              <div className="flex flex-col items-center text-center gap-4">
                <div className="w-16 h-16 bg-[#fee2e2] rounded-full flex items-center justify-center border-4 border-red-100">
                  <AlertTriangle className="w-8 h-8 text-red-500" />
                </div>

                <div>
                  <h3 className="text-2xl font-black text-[#18181B] mb-2">Delete Book?</h3>
                  <p className="text-[#52525B]">
                    Are you sure you want to delete <span className="font-bold">"{bookToDelete.title}"</span>? This action cannot be undone.
                  </p>
                </div>

                <div className="flex gap-4 w-full mt-4">
                  <button
                    onClick={() => setBookToDelete(null)}
                    className="flex-1 px-4 py-3 bg-[#F4F4F5] text-[#18181B] font-bold rounded-xl hover:bg-[#E4E4E7] transition-colors border-2 border-transparent"
                  >
                    Cancel
                  </button>
                  <button
                    style={{ color: "#d4183d" }}
                    onClick={handleDelete}
                    className="flex-1 px-4 py-3 text-white font-bold rounded-xl hover:bg-red-600 transition-colors border-2 border-transparent shadow-[2px_2px_0px_0px_rgba(0,0,0,0.2)]"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
