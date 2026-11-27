import React, { useEffect, useRef, useState } from 'react';
import { Bot, Send, Sparkles, Trash2, User, X } from 'lucide-react';
import { apiRequest } from '../../services/api';
import type { AiChatMessage, WritingType, WritingTypeCriteria } from '../../shared/types';
import { WRITING_TYPE_LABELS } from '../../shared/validation';

export interface GeminiChatContext {
  writingType?: WritingType;
  assignmentTitle?: string;
  typeCriteria?: WritingTypeCriteria;
  currentDraftSnippet?: string;
}

const STARTER_PROMPTS: Record<'default' | WritingType, string[]> = {
  default: [
    'Yazıma güçlü ve dikkat çekici bir başlık nasıl seçebilirim?',
    'Kâğıt düzeni ve 250 kelime sınırı için nelere dikkat etmeliyim?',
    'Düşünceyi geliştirme yollarından 3 tanesini örnekle açıklar mısın?',
  ],
  siir: [
    "Şiirim için 11'li hece ölçüsü ve çapraz kafiye (abab) örneği verir misin?",
    'Kıta bütünlüğünü bozmadan duygu yoğunluğunu nasıl artırırım?',
    'Şiirime uygun özgün ve imgeli bir başlık nasıl bulabilirim?',
  ],
  hikaye: [
    'Hikâyemde serim, düğüm ve çözüm bölümlerini nasıl dengelerim?',
    'Kahraman ve mekân betimlemelerini daha canlı kılmak için önerin nedir?',
    '1. tekil şahıs anlatıcıda bakış açısı tutarlılığını nasıl korurum?',
  ],
  dusunce: [
    'Ana düşüncemi giriş paragrafında en etkili şekilde nasıl kurabilirim?',
    'Tanık gösterme ve sayısal verilerden yararlanmayı nasıl birleştiririm?',
    '250 kelimeyi aşarken tekrara düşmemek için ne yapmalıyım?',
  ],
};

export function GeminiChatDrawer({
  open,
  onClose,
  apiEndpoint,
  writingContext,
}: {
  open: boolean;
  onClose: () => void;
  apiEndpoint: '/api/evaluations/chat' | '/api/demo/chat';
  writingContext?: GeminiChatContext;
}) {
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const starters = writingContext?.writingType
    ? STARTER_PROMPTS[writingContext.writingType]
    : STARTER_PROMPTS.default;

  const sendMessage = async (textToSend?: string) => {
    const trimmed = (textToSend ?? input).trim();
    if (!trimmed || sending) return;

    const userMsg: AiChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      createdAt: new Date().toISOString(),
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!textToSend) setInput('');
    setError(null);
    setSending(true);

    try {
      const res = await apiRequest<{ ok: boolean; reply: string; modelId: string }>(apiEndpoint, {
        method: 'POST',
        body: JSON.stringify({
          messages: nextMessages.map((m) => ({ role: m.role, text: m.text })),
          writingType: writingContext?.writingType,
          assignmentTitle: writingContext?.assignmentTitle,
          typeCriteria: writingContext?.typeCriteria,
          currentDraftSnippet: writingContext?.currentDraftSnippet
            ? writingContext.currentDraftSnippet.slice(0, 3500)
            : undefined,
        }),
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: res.reply,
          modelId: res.modelId,
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gemini sohbet yanıtı alınamadı.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Gemini AI Sohbet Yan Paneli"
        className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-sky-600">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-50">
                Gemini Yazı Asistanı
              </h2>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {writingContext?.writingType
                  ? `${WRITING_TYPE_LABELS[writingContext.writingType]} · Yan Sayfa Sohbeti`
                  : 'Türkçe Yazı, Şiir ve Hikâye Sohbeti'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setError(null);
                }}
                title="Sohbeti Temizle"
                aria-label="Sohbeti Temizle"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Sohbet panelini kapat"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Active context note */}
        {writingContext?.assignmentTitle && (
          <div className="border-b border-slate-100 bg-slate-50 px-5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
            <span className="font-semibold text-slate-800 dark:text-slate-200">Aktif Bağlam:</span>{' '}
            {writingContext.assignmentTitle}
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {messages.length === 0 ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                Merhaba! Ben YazıPusulası içindeki Gemini sohbet asistanınızım. Şiirde kıta sayısı, hece ölçüsü ve kafiye düzeni; hikâyede olay örgüsü; düşünce yazısında tez, kâğıt düzeni, başlık ve 250 kelime hedefi üzerine benimle doğrudan sohbet edebilirsiniz.
              </div>

              <div>
                <div className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Hızlı Sohbet Başlatıcılar
                </div>
                <div className="space-y-2">
                  {starters.map((prompt, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => void sendMessage(prompt)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-left text-xs text-slate-700 transition hover:border-sky-400 hover:bg-sky-50/60 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-sky-600 dark:hover:bg-sky-950/30"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2.5 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'model' && (
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-900 text-white dark:bg-sky-600">
                    <Bot className="h-3.5 w-3.5" />
                  </div>
                )}
                <div
                  className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'whitespace-pre-wrap bg-slate-900 text-white dark:bg-sky-600'
                      : 'border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200'
                  }`}
                >
                  {msg.role === 'user' ? msg.text : <FormattedAssistantText text={msg.text} />}
                </div>
                {msg.role === 'user' && (
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    <User className="h-3.5 w-3.5" />
                  </div>
                )}
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Bot className="h-4 w-4 text-sky-600" />
              <span>Gemini yanıt hazırlıyor...</span>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              {error}
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="border-t border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder="Gemini’ye bir soru sorun veya fikrinizi danışın..."
              className="flex-1 resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Mesaj Gönder"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            Enter ile gönderin, alt satır için Shift+Enter kullanın.
          </p>
        </form>
      </aside>
    </div>
  );
}

function renderInlineFormatting(line: string): React.ReactNode[] {
  const parts = line.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-950 dark:text-slate-50">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedAssistantText({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  return (
    <div className="space-y-1.5">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trimEnd();
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (trimmed === '---' || trimmed === '***') {
          return <hr key={idx} className="my-2 border-slate-200 dark:border-slate-800" />;
        }
        if (trimmed.startsWith('### ') || trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
          const cleanHeading = trimmed.replace(/^#{1,3}\s+/, '');
          return (
            <div key={idx} className="pt-1 text-xs font-bold uppercase tracking-wide text-sky-800 dark:text-sky-300">
              {renderInlineFormatting(cleanHeading)}
            </div>
          );
        }
        if (trimmed.startsWith('> ')) {
          return (
            <blockquote
              key={idx}
              className="rounded-md bg-white px-3 py-1.5 text-xs italic text-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              {renderInlineFormatting(trimmed.slice(2))}
            </blockquote>
          );
        }
        if (/^[-*•]\s+/.test(trimmed)) {
          return (
            <div key={idx} className="flex gap-2 pl-1">
              <span className="text-sky-700 dark:text-sky-400">•</span>
              <span className="flex-1">{renderInlineFormatting(trimmed.replace(/^[-*•]\s+/, ''))}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineFormatting(trimmed)}</p>;
      })}
    </div>
  );
}

