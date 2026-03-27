import React, { useState, useRef, useEffect } from 'react';
import { Send, Sparkles, User, Bot, Loader2, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { generateD2FromPrompt } from '../services/aiGenerator';

interface Message {
  role: 'user' | 'assistant';
  content: string;
}

interface AIChatboxProps {
  currentDsl: string;
  onDslGenerated: (newDsl: string) => void;
}

const AIChatbox: React.FC<AIChatboxProps> = ({ currentDsl, onDslGenerated }) => {
  const [messages, setMessages] = useState<Message[]>([
    { role: 'assistant', content: 'Chào bạn! Tôi có thể giúp bạn tạo hoặc chỉnh sửa sơ đồ D2. Bạn muốn vẽ gì hôm nay?' }
  ]);
  const [input, setInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSend = async () => {
    if (!input.trim() || isGenerating) return;

    const userMsg = input.trim();
    setInput('');
    setMessages(prev => [...prev, { role: 'user', content: userMsg }]);
    setIsGenerating(true);

    try {
      const generatedDsl = await generateD2FromPrompt(userMsg, currentDsl);
      onDslGenerated(generatedDsl);
      setMessages(prev => [...prev, { role: 'assistant', content: 'Tôi đã cập nhật sơ đồ theo yêu cầu của bạn!' }]);
    } catch (error) {
      setMessages(prev => [...prev, { role: 'assistant', content: 'Xin lỗi, tôi gặp lỗi khi tạo sơ đồ. Vui lòng thử lại.' }]);
    } finally {
      setIsGenerating(false);
    }
  };

  const clearChat = () => {
    setMessages([{ role: 'assistant', content: 'Chào bạn! Tôi có thể giúp bạn tạo hoặc chỉnh sửa sơ đồ D2. Bạn muốn vẽ gì hôm nay?' }]);
  };

  return (
    <div className="flex flex-col h-full bg-white border-left border-slate-200 shadow-xl">
      <div className="p-4 border-bottom border-slate-200 bg-slate-50 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-blue-600" />
          <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">AI Architect Assistant</span>
        </div>
        <button 
          onClick={clearChat}
          className="p-1.5 hover:bg-slate-200 rounded-md transition-colors text-slate-400 hover:text-slate-600"
          title="Clear chat"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4 scroll-smooth">
        <AnimatePresence initial={false}>
          {messages.map((msg, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`flex gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}
            >
              <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${msg.role === 'user' ? 'bg-blue-100 text-blue-600' : 'bg-slate-100 text-slate-600'}`}>
                {msg.role === 'user' ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
              </div>
              <div className={`max-w-[85%] p-3 rounded-2xl text-xs leading-relaxed ${
                msg.role === 'user' 
                  ? 'bg-blue-600 text-white rounded-tr-none' 
                  : 'bg-slate-100 text-slate-700 rounded-tl-none border border-slate-200'
              }`}>
                {msg.content}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
        {isGenerating && (
          <div className="flex gap-3">
            <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center animate-pulse">
              <Bot className="w-4 h-4" />
            </div>
            <div className="bg-slate-100 text-slate-400 p-3 rounded-2xl rounded-tl-none border border-slate-200 flex items-center gap-2 italic text-xs">
              <Loader2 className="w-3 h-3 animate-spin" />
              Đang thiết kế sơ đồ...
            </div>
          </div>
        )}
      </div>

      <div className="p-4 border-top border-slate-200 bg-white">
        <div className="relative">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Nhập yêu cầu vẽ sơ đồ (ví dụ: Thêm một database kết nối với github)..."
            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 pr-12 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all resize-none min-h-[80px]"
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || isGenerating}
            className="absolute right-3 bottom-3 p-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-lg shadow-blue-500/20"
          >
            {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </div>
        <p className="text-[10px] text-slate-400 mt-2 text-center">
          AI có thể mắc lỗi. Hãy kiểm tra lại mã D2 được tạo.
        </p>
      </div>
    </div>
  );
};

export default AIChatbox;
