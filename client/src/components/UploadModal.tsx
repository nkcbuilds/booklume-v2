import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Upload, X, FileText, CheckCircle } from 'lucide-react';
import { useBookUpload, UploadResult } from '../hooks/useBookUpload';

interface UploadModalProps {
  onClose: () => void;
  onComplete: (result: UploadResult) => void;
}

export default function UploadModal({ onClose, onComplete }: UploadModalProps) {
  const [bookName, setBookName] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [processingStep, setProcessingStep] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const completionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { uploadBook, isUploading, error } = useBookUpload();

  // Clear the completion timer on unmount to prevent state updates after unmount.
  useEffect(() => {
    return () => {
      if (completionTimerRef.current !== null) {
        clearTimeout(completionTimerRef.current);
        completionTimerRef.current = null;
      }
    };
  }, []);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && file.name.toLowerCase().endsWith('.pdf')) {
      setSelectedFile(file);
      // Auto-fill book name from filename
      if (!bookName) {
        setBookName(file.name.replace('.pdf', ''));
      }
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.name.toLowerCase().endsWith('.pdf')) {
      setSelectedFile(file);
      if (!bookName) {
        setBookName(file.name.replace('.pdf', ''));
      }
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleProcess = async () => {
    if (!selectedFile) return;

    setIsProcessing(true);
    setProgress(0);
    setProcessingStep(0);

    // Simulate progress while uploading
    const progressInterval = setInterval(() => {
      setProgress(prev => {
        if (prev >= 90) {
          clearInterval(progressInterval);
          return prev;
        }
        // Update processing step based on progress
        if (prev >= 60) setProcessingStep(2);
        else if (prev >= 30) setProcessingStep(1);
        return prev + 2;
      });
    }, 100);

    try {
      const result = await uploadBook(selectedFile, bookName);

      clearInterval(progressInterval);

      if (result) {
        // Upload succeeded — show completion and hand off.
        setProgress(100);
        setProcessingStep(3);
        completionTimerRef.current = setTimeout(() => {
          completionTimerRef.current = null;
          onComplete(result);
        }, 500);
      } else {
        // uploadBook returned null (validation / auth error).
        // The hook already set its own `error` state, so just
        // reset the processing UI so the user can see the error
        // and try again.
        setIsProcessing(false);
        setProgress(0);
        setProcessingStep(0);
      }
    } catch (err) {
      clearInterval(progressInterval);
      setIsProcessing(false);
      setProgress(0);
      setProcessingStep(0);
    }
  };

  const processingSteps = [
    { label: 'Uploading PDF...', threshold: 0 },
    { label: 'Extracting text content', threshold: 30 },
    { label: 'Analyzing story structure', threshold: 60 },
    { label: 'Preparing AI features', threshold: 90 },
  ];

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-8"
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.9, opacity: 0 }}
          transition={{ duration: 0.3 }}
          onClick={(e) => e.stopPropagation()}
          className="bg-white border-4 border-[#18181B] rounded-2xl w-full max-w-2xl shadow-[8px_8px_0px_0px_#18181B] overflow-hidden"
        >
          {/* Modal Header */}
          <div className="bg-[#FDFCF6] border-b-4 border-[#18181B] p-6 flex items-center justify-between">
            <h2 className="text-3xl font-black text-[#18181B]">
              {isProcessing ? 'Processing Your Book...' : 'Upload New Book'}
            </h2>
            {!isProcessing && (
              <button
                onClick={onClose}
                className="p-2 hover:bg-white rounded-lg transition-colors"
              >
                <X className="w-6 h-6 text-[#18181B]" strokeWidth={3} />
              </button>
            )}
          </div>

          {/* Modal Content */}
          <div className="p-8">
            {!isProcessing ? (
              <>
                {/* Error Display */}
                {error && (
                  <div className="mb-6 p-4 bg-red-50 border-2 border-red-200 rounded-xl text-red-700 font-semibold">
                    {error}
                  </div>
                )}

                {/* Upload Drop Zone */}
                <div className="mb-6">
                  <label className="block text-sm font-bold text-[#52525B] mb-3 uppercase tracking-wide">
                    Upload PDF
                  </label>
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    onDrop={handleDrop}
                    onDragOver={handleDragOver}
                    className={`border-4 border-dashed rounded-xl p-12 transition-colors cursor-pointer ${selectedFile
                      ? 'border-green-500 bg-green-50'
                      : 'border-[#18181B] bg-[#FDFCF6] hover:bg-[#FDE047]/10'
                      }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf"
                      onChange={handleFileSelect}
                      className="hidden"
                    />
                    <div className="flex flex-col items-center gap-4">
                      {selectedFile ? (
                        <>
                          <div className="w-20 h-20 bg-green-500 border-4 border-[#18181B] rounded-2xl flex items-center justify-center">
                            <FileText className="w-10 h-10 text-white" strokeWidth={3} />
                          </div>
                          <div className="text-center">
                            <p className="text-lg font-black text-[#18181B] mb-1">
                              {selectedFile.name}
                            </p>
                            <p className="text-sm font-semibold text-[#71717A]">
                              {(selectedFile.size / 1024 / 1024).toFixed(2)} MB • Click to change
                            </p>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="w-20 h-20 bg-[#FDE047] border-4 border-[#18181B] rounded-2xl flex items-center justify-center">
                            <Upload className="w-10 h-10 text-[#18181B]" strokeWidth={3} />
                          </div>
                          <div className="text-center">
                            <p className="text-lg font-black text-[#18181B] mb-1">
                              Drop your PDF here
                            </p>
                            <p className="text-sm font-semibold text-[#71717A]">
                              or click to browse files
                            </p>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Book Name Input */}
                <div className="mb-8">
                  <label className="block text-sm font-bold text-[#52525B] mb-3 uppercase tracking-wide">
                    Name your book
                  </label>
                  <input
                    type="text"
                    value={bookName}
                    onChange={(e) => setBookName(e.target.value)}
                    placeholder="Enter book title..."
                    className="w-full px-6 py-4 text-lg font-semibold border-4 border-[#18181B] rounded-xl focus:outline-none focus:ring-4 focus:ring-[#FDE047] transition-all bg-white"
                  />
                </div>

                {/* Action Button */}
                <button
                  onClick={handleProcess}
                  disabled={!selectedFile || isUploading}
                  className={`w-full border-4 border-[#18181B] rounded-xl py-5 px-8 text-2xl font-black transition-all duration-200 ${selectedFile
                    ? 'bg-[#FDE047] text-[#18181B] hover:translate-x-1 hover:translate-y-1 shadow-[6px_6px_0px_0px_#18181B] hover:shadow-[8px_8px_0px_0px_#18181B]'
                    : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                    }`}
                >
                  {isUploading ? 'Uploading...' : 'Process Book'}
                </button>
              </>
            ) : (
              /* Loading State */
              <div className="py-8">
                <div className="mb-8 text-center">
                  <p className="text-xl font-black text-[#18181B] mb-2">
                    Analyzing your book with AI...
                  </p>
                  <p className="text-lg font-semibold text-[#71717A]">
                    {progress}%
                  </p>
                </div>

                {/* Progress Bar */}
                <div className="relative">
                  <div className="w-full h-16 bg-[#E5E1D8] border-4 border-[#18181B] rounded-xl overflow-hidden shadow-[4px_4px_0px_0px_#18181B]">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${progress}%` }}
                      transition={{ duration: 0.3 }}
                      className="h-full bg-[#FDE047] border-r-4 border-[#18181B] flex items-center justify-center"
                    >
                      {progress > 10 && (
                        <span className="text-lg font-black text-[#18181B]">
                          {progress}%
                        </span>
                      )}
                    </motion.div>
                  </div>
                </div>

                {/* Processing Steps */}
                <div className="mt-8 space-y-3">
                  {processingSteps.map((step, index) => (
                    <div
                      key={index}
                      className={`flex items-center gap-3 text-sm font-bold ${processingStep >= index ? 'text-[#18181B]' : 'text-[#A1A1AA]'
                        }`}
                    >
                      <div
                        className={`w-3 h-3 rounded-full border-2 border-[#18181B] ${processingStep >= index ? 'bg-[#FDE047]' : 'bg-white'
                          }`}
                      />
                      {step.label}
                      {processingStep === index && progress < 100 && (
                        <span className="animate-pulse">...</span>
                      )}
                      {processingStep > index && (
                        <CheckCircle className="w-4 h-4 text-green-500 ml-auto" />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
