import { useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { MessageCircle, X, Sparkles, Send } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface CozyReaderChatProps {
  brightness: 'day' | 'night';
  debateModeOpen: boolean;
  setDebateModeOpen: (open: boolean) => void;
  chatReady: boolean;
  debateMessages: any[];
  isDebateLoading: boolean;
  streamingText: string;
  activeBadge: string | null;
  inputMessage: string;
  setInputMessage: (message: string) => void;
  handleSendMessage: () => void;
}

export function CozyReaderChat({
  brightness,
  debateModeOpen,
  setDebateModeOpen,
  chatReady,
  debateMessages,
  isDebateLoading,
  streamingText,
  activeBadge,
  inputMessage,
  setInputMessage,
  handleSendMessage,
}: CozyReaderChatProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [debateMessages, isDebateLoading, debateModeOpen, streamingText]);

  return (
    <>
      {!debateModeOpen && (
        <motion.button
          initial={{ x: 100, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ delay: 0.5 }}
          onClick={() => setDebateModeOpen(true)}
          className={`fixed right-0 top-1/2 -translate-y-1/2 py-6 px-4 rounded-l-xl border-4 border-r-0 border-[#18181B] shadow-[-6px_6px_0px_0px_#000000] hover:shadow-[-8px_8px_0px_0px_#000000] hover:translate-x-[-2px] transition-all duration-200 z-50 flex flex-col items-center gap-2 bg-[#FDE047] text-[#18181B]`}
        >
          <MessageCircle className="w-6 h-6" strokeWidth={3} />
          <div
            className="text-xs font-black uppercase tracking-wider"
            style={{ writingMode: 'vertical-rl', textOrientation: 'mixed' }}
          >
            {chatReady ? 'Debate' : 'Chat Soon'}
          </div>
        </motion.button>
      )}

      <AnimatePresence>
        {debateModeOpen && (
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className={`fixed right-0 top-0 bottom-0 w-[480px] ${brightness === 'day' ? 'bg-white' : 'bg-[#2A2520]'} border-l-4 border-[#18181B] shadow-[-8px_0px_0px_0px_#18181B] z-50 flex flex-col`}
          >
            <div className={`px-6 py-5 border-b-4 border-[#18181B] bg-[#FDE047]`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-[#18181B] flex items-center justify-center">
                    <Sparkles className="w-5 h-5 text-[#FDE047]" strokeWidth={3} />
                  </div>
                  <div>
                    <h3 className="text-xl font-black text-[#18181B]">DEBATE MODE</h3>
                    <p className="text-xs font-bold text-[#52525B]">Ask questions about the story</p>
                  </div>
                </div>
                <button
                  onClick={() => setDebateModeOpen(false)}
                  aria-label="Close debate"
                  title="Close debate"
                  type="button"
                  className="w-10 h-10 rounded-lg border-3 border-[#18181B] bg-white hover:bg-[#F5F2E9] transition-colors flex items-center justify-center shadow-[3px_3px_0px_0px_#18181B] hover:shadow-[4px_4px_0px_0px_#18181B] hover:translate-x-[-1px] hover:translate-y-[-1px]"
                >
                  <X className="w-5 h-5 text-[#18181B]" strokeWidth={3} />
                </button>
              </div>
            </div>

            <div className={`flex-1 overflow-y-auto p-6 space-y-4 ${brightness === 'day' ? 'bg-[#FAF8F3]' : 'bg-[#1A140E]'}`}>
              {debateMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center gap-4 text-center px-8">
                  <div className={`w-20 h-20 rounded-2xl border-4 border-[#18181B] flex items-center justify-center bg-[#FDE047] shadow-[6px_6px_0px_0px_#18181B]`}>
                    <MessageCircle className="w-10 h-10 text-[#18181B]" strokeWidth={2.5} />
                  </div>
                  <div>
                    <p className={`text-lg font-black mb-2 ${brightness === 'day' ? 'text-[#18181B]' : 'text-[#E7E5E4]'}`}>
                      Start a Conversation
                    </p>
                    <p className={`text-sm font-semibold ${brightness === 'day' ? 'text-[#71717A]' : 'text-[#A8A29E]'}`}>
                      {chatReady ? 'Ask questions about characters, themes, plot points, or anything else in the story!' : 'Story chat unlocks after the reader index finishes building.'}
                    </p>
                  </div>
                  {chatReady && (
                    <div className={`mt-4 p-4 rounded-xl border-3 border-[#18181B] ${brightness === 'day' ? 'bg-[#E9D5FF]' : 'bg-[#3A342E]'} shadow-[4px_4px_0px_0px_#18181B]`}>
                      <p className={`text-xs font-bold mb-2 ${brightness === 'day' ? 'text-[#18181B]' : 'text-[#E7E5E4]'}`}>
                        ✨ TRY ASKING:
                      </p>
                      <ul className={`text-xs font-semibold space-y-1 ${brightness === 'day' ? 'text-[#52525B]' : 'text-[#D6D3D1]'}`}>
                        <li>• Who is the main character?</li>
                        <li>• Summarize the plot of the first chapter</li>
                        <li>• What are the themes of this story?</li>
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {debateMessages.map((message, index) => (
                    <motion.div
                      key={message.id || message.messageId || `${message.type}-${message.text.substring(0, 20)}-${index}`}
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.3 }}
                      className={`flex ${message.type === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[85%] p-4 rounded-xl border-4 border-[#18181B] shadow-[4px_4px_0px_0px_#18181B] ${message.type === 'user'
                          ? 'bg-[#FDE047] text-[#18181B]'
                          : brightness === 'day'
                            ? 'bg-white text-[#3F3F46]'
                            : 'bg-[#3A342E] text-[#E7E5E4]'
                          }`}
                      >
                        <div className="flex items-start gap-3 w-full min-w-0">
                          {message.type === 'ai' && (
                            <div className="w-8 h-8 rounded-lg bg-[#18181B] flex items-center justify-center flex-shrink-0 mt-0.5">
                              <Sparkles className="w-4 h-4 text-[#FDE047]" strokeWidth={3} />
                            </div>
                          )}
                          <div className="text-sm font-medium leading-relaxed w-full min-w-0 break-words" style={{ fontFamily: 'Georgia, serif' }}>
                            {message.type === 'ai' && message.badge && (
                              <div className="mb-2 inline-flex items-center rounded-full bg-[#E9D5FF] px-2 py-1 text-[10px] font-black uppercase tracking-wide text-[#18181B]">
                                {message.badge}
                              </div>
                            )}
                            <ReactMarkdown
                              remarkPlugins={[remarkGfm]}
                              components={{
                                p: ({ node, ...props }) => <p className="mb-2 last:mb-0" {...props} />,
                                a: ({ node, ...props }) => <a className="underline hover:opacity-80 font-bold" target="_blank" rel="noopener noreferrer" {...props} />,
                                ul: ({ node, ...props }) => <ul className="list-disc pl-4 mb-2 space-y-1" {...props} />,
                                ol: ({ node, ...props }) => <ol className="list-decimal pl-4 mb-2 space-y-1" {...props} />,
                                li: ({ node, ...props }) => <li className="pl-1" {...props} />,
                                h1: ({ node, ...props }) => <h1 className="text-base font-bold mb-2 mt-4" {...props} />,
                                h2: ({ node, ...props }) => <h2 className="text-sm font-bold mb-2 mt-3" {...props} />,
                                h3: ({ node, ...props }) => <h3 className="text-sm font-bold mb-1 mt-2" {...props} />,
                                blockquote: ({ node, ...props }) => <blockquote className="border-l-4 border-current pl-3 italic my-2 opacity-80" {...props} />,
                                code: ({ node, className, children, ...props }) => {
                                  return (
                                    <code className={`${message.type === 'user' ? 'bg-black/5' : (brightness === 'day' ? 'bg-gray-100' : 'bg-black/20')} px-1.5 py-0.5 rounded text-xs font-mono`} {...props}>
                                      {children}
                                    </code>
                                  );
                                },
                                pre: ({ children }) => (
                                  <pre className={`${message.type === 'user' ? 'bg-black/5' : (brightness === 'day' ? 'bg-gray-100' : 'bg-black/20')} p-3 rounded-lg overflow-x-auto my-2`}>
                                    {children}
                                  </pre>
                                ),
                              }}
                            >
                              {message.text}
                            </ReactMarkdown>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  ))}
                  {(isDebateLoading || streamingText) && (
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="flex justify-start"
                    >
                      <div
                        className={`max-w-[85%] p-4 rounded-xl border-4 border-[#18181B] shadow-[4px_4px_0px_0px_#18181B] ${brightness === 'day' ? 'bg-white text-[#3F3F46]' : 'bg-[#3A342E] text-[#E7E5E4]'}`}
                      >
                        <div className="flex items-start gap-3 w-full min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-[#18181B] flex items-center justify-center flex-shrink-0 mt-0.5">
                            <Sparkles className={`w-4 h-4 text-[#FDE047] ${!streamingText ? 'animate-pulse' : ''}`} strokeWidth={3} />
                          </div>
                          {activeBadge && (
                            <div className="mt-1 inline-flex h-fit items-center rounded-full bg-[#E9D5FF] px-2 py-1 text-[10px] font-black uppercase tracking-wide text-[#18181B]">
                              {activeBadge}
                            </div>
                          )}
                          {streamingText ? (
                            <div className="text-sm font-medium leading-relaxed w-full min-w-0 break-words" style={{ fontFamily: 'Georgia, serif' }}>
                              <ReactMarkdown
                                remarkPlugins={[remarkGfm]}
                                components={{
                                  p: ({ node, ...props }) => <p className="mb-2 last:mb-0" {...props} />,
                                  a: ({ node, ...props }) => <a className="underline hover:opacity-80 font-bold" target="_blank" rel="noopener noreferrer" {...props} />,
                                  ul: ({ node, ...props }) => <ul className="list-disc pl-4 mb-2 space-y-1" {...props} />,
                                  ol: ({ node, ...props }) => <ol className="list-decimal pl-4 mb-2 space-y-1" {...props} />,
                                  li: ({ node, ...props }) => <li className="pl-1" {...props} />,
                                  h1: ({ node, ...props }) => <h1 className="text-base font-bold mb-2 mt-4" {...props} />,
                                  h2: ({ node, ...props }) => <h2 className="text-sm font-bold mb-2 mt-3" {...props} />,
                                  h3: ({ node, ...props }) => <h3 className="text-sm font-bold mb-1 mt-2" {...props} />,
                                  blockquote: ({ node, ...props }) => <blockquote className="border-l-4 border-current pl-3 italic my-2 opacity-80" {...props} />,
                                  code: ({ node, className, children, ...props }) => {
                                    return (
                                      <code className={`${brightness === 'day' ? 'bg-gray-100' : 'bg-black/20'} px-1.5 py-0.5 rounded text-xs font-mono`} {...props}>
                                        {children}
                                      </code>
                                    );
                                  },
                                  pre: ({ children }) => (
                                    <pre className={`${brightness === 'day' ? 'bg-gray-100' : 'bg-black/20'} p-3 rounded-lg overflow-x-auto my-2`}>
                                      {children}
                                    </pre>
                                  ),
                                }}
                              >
                                {streamingText}
                              </ReactMarkdown>
                              <span className="inline-block w-2 h-4 bg-current animate-pulse ml-0.5" />
                            </div>
                          ) : (
                            <div className="flex gap-1 px-1">
                              <div className={`w-2 h-2 rounded-full animate-bounce ${brightness === 'day' ? 'bg-[#3F3F46]' : 'bg-[#E7E5E4]'}`} style={{ animationDelay: '0s' }} />
                              <div className={`w-2 h-2 rounded-full animate-bounce ${brightness === 'day' ? 'bg-[#3F3F46]' : 'bg-[#E7E5E4]'}`} style={{ animationDelay: '0.15s' }} />
                              <div className={`w-2 h-2 rounded-full animate-bounce ${brightness === 'day' ? 'bg-[#3F3F46]' : 'bg-[#E7E5E4]'}`} style={{ animationDelay: '0.3s' }} />
                            </div>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  )}
                  <div ref={messagesEndRef} />
                </>
              )}
            </div>

            <div className={`p-4 border-t-4 border-[#18181B] ${brightness === 'day' ? 'bg-white' : 'bg-[#2A2520]'}`}>
              <div className="flex gap-3">
                <input
                  type="text"
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  onKeyPress={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  placeholder={chatReady ? 'Ask a question about the story...' : 'Chat is still indexing the story...'}
                  className={`flex-1 px-4 py-3 rounded-lg border-4 border-[#18181B] font-medium text-sm transition-all focus:outline-none focus:shadow-[4px_4px_0px_0px_#18181B] ${brightness === 'day'
                    ? 'bg-[#FAF8F3] text-[#18181B] placeholder-[#A1A1AA]'
                    : 'bg-[#1A140E] text-[#E7E5E4] placeholder-[#78716C]'
                    }`}
                  disabled={!chatReady}
                />
                <button
                  onClick={handleSendMessage}
                  disabled={!inputMessage.trim() || !chatReady}
                  aria-label="Send message"
                  title="Send message"
                  type="button"
                  className={`px-5 py-3 rounded-lg border-4 border-[#18181B] font-black shadow-[4px_4px_0px_0px_#000000] hover:shadow-[6px_6px_0px_0px_#000000] hover:translate-x-[-2px] hover:translate-y-[-2px] transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:translate-x-0 disabled:hover:translate-y-0 disabled:hover:shadow-[4px_4px_0px_0px_#000000] bg-[#FDE047] text-[#18181B]`}
                >
                  <Send className="w-5 h-5" strokeWidth={3} />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
