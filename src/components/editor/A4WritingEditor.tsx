import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TextAlign from '@tiptap/extension-text-align';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  Bold,
  CheckCircle2,
  Eye,
  FileWarning,
  Italic,
  List,
  Plus,
  Printer,
  Save,
  Send,
  Underline as UnderlineIcon,
} from 'lucide-react';
import {
  countParagraphsOrStanzas,
  countTurkishWords,
  validateSubmissionRules,
  WRITING_TYPE_LABELS,
} from '../../shared/validation';
import type { FormattingRules, WritingType } from '../../shared/types';

interface A4WritingEditorProps {
  assignmentId: string;
  writingType: WritingType;
  minimumWords: number;
  minimumParagraphs: number;
  formattingRules: FormattingRules;
  initialTitle: string;
  initialPlainText: string;
  initialContentJson: Record<string, unknown>;
  locked: boolean;
  onSaveDraft: (payload: {
    title: string;
    plainText: string;
    contentJson: Record<string, unknown>;
  }) => Promise<void>;
  onSubmitFinal: (payload: {
    title: string;
    plainText: string;
    contentJson: Record<string, unknown>;
  }) => Promise<void>;
}

function buildInitialHtmlFromText(text: string): string {
  if (!text.trim()) return '<p></p>';
  return text
    .split(/\n+/)
    .map((line) => {
      const escaped = line
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return `<p>${escaped}</p>`;
    })
    .join('');
}

export function A4WritingEditor({
  assignmentId,
  writingType,
  minimumWords,
  minimumParagraphs,
  formattingRules,
  initialTitle,
  initialPlainText,
  initialContentJson,
  locked,
  onSaveDraft,
  onSubmitFinal,
}: A4WritingEditorProps) {
  const localBackupKey = `yp_draft_backup_${assignmentId}`;
  const [title, setTitle] = useState(initialTitle);
  const [plainText, setPlainText] = useState(initialPlainText);
  const [fontFamily, setFontFamily] = useState<'serif' | 'sans'>('serif');
  const [fontSizePt, setFontSizePt] = useState<11 | 12 | 13 | 14>(12);
  const [previewMode, setPreviewMode] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'offline_backup'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recoveredNotice, setRecoveredNotice] = useState<string | null>(null);

  const dirtyRef = useRef(false);

  const editor = useEditor({
    extensions: [
      StarterKit,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Placeholder.configure({
        placeholder:
          writingType === 'siir'
            ? 'Şiirinizin dizelerini buraya yazmaya başlayın...'
            : 'Yazınızın ilk paragrafını buraya yazmaya başlayın...',
      }),
    ],
    editable: !locked && !previewMode,
    content:
      initialContentJson && Object.keys(initialContentJson).length > 0 && 'type' in initialContentJson
        ? initialContentJson
        : buildInitialHtmlFromText(initialPlainText),
    onUpdate: ({ editor: ed }) => {
      const text = ed.getText({ blockSeparator: '\n' });
      setPlainText(text);
      dirtyRef.current = true;
      try {
        window.localStorage.setItem(
          localBackupKey,
          JSON.stringify({
            title,
            plainText: text,
            contentJson: ed.getJSON(),
            savedAt: Date.now(),
          })
        );
      } catch {
        // ignore quota errors
      }
    },
  });

  // Recover newer unsaved local backup if network previously dropped
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(localBackupKey);
      if (!raw || locked) return;
      const parsed = JSON.parse(raw) as {
        title?: string;
        plainText?: string;
        contentJson?: Record<string, unknown>;
        savedAt?: number;
      };
      if (
        parsed.plainText &&
        parsed.plainText.trim().length > initialPlainText.trim().length + 15 &&
        editor
      ) {
        setTitle(parsed.title || initialTitle);
        setPlainText(parsed.plainText);
        if (parsed.contentJson && 'type' in parsed.contentJson) {
          editor.commands.setContent(parsed.contentJson);
        }
        setRecoveredNotice('Bağlantı kesintisi nedeniyle tarayıcıda korunan son yerel taslağınız geri yüklendi.');
      }
    } catch {
      // ignore invalid JSON
    }
  }, [editor, initialPlainText, initialTitle, localBackupKey, locked]);

  useEffect(() => {
    if (editor) {
      editor.setEditable(!locked && !previewMode);
    }
  }, [editor, locked, previewMode]);

  // Autosave to server every 5 seconds when dirty
  useEffect(() => {
    if (locked) return;
    const interval = setInterval(async () => {
      if (!dirtyRef.current || !editor) return;
      dirtyRef.current = false;
      setSaveState('saving');
      try {
        await onSaveDraft({
          title,
          plainText: editor.getText({ blockSeparator: '\n' }),
          contentJson: editor.getJSON() as Record<string, unknown>,
        });
        setSaveState('saved');
      } catch {
        setSaveState('offline_backup');
        dirtyRef.current = true;
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [editor, locked, onSaveDraft, title]);

  const liveValidation = useMemo(
    () =>
      validateSubmissionRules({
        title,
        plainText,
        writingType,
        minimumWords,
        minimumParagraphs,
        formattingRules,
        hasIndentInEditor: true,
      }),
    [title, plainText, writingType, minimumWords, minimumParagraphs, formattingRules]
  );

  const wordCount = countTurkishWords(plainText);
  const paragraphCount = countParagraphsOrStanzas(plainText, writingType);

  const handleManualSave = async () => {
    if (!editor || locked) return;
    setErrorMsg(null);
    setSaveState('saving');
    try {
      await onSaveDraft({
        title,
        plainText: editor.getText({ blockSeparator: '\n' }),
        contentJson: editor.getJSON() as Record<string, unknown>,
      });
      dirtyRef.current = false;
      setSaveState('saved');
      try {
        window.localStorage.removeItem(localBackupKey);
      } catch {
        // ignore
      }
    } catch (err) {
      setSaveState('offline_backup');
      setErrorMsg(err instanceof Error ? err.message : 'Taslak sunucuya kaydedilemedi, yerel yedek korundu.');
    }
  };

  const handleSubmit = async () => {
    if (!editor || locked) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await onSubmitFinal({
        title,
        plainText: editor.getText({ blockSeparator: '\n' }),
        contentJson: editor.getJSON() as Record<string, unknown>,
      });
      dirtyRef.current = false;
      try {
        window.localStorage.removeItem(localBackupKey);
      } catch {
        // ignore
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Teslim sırasında hata oluştu.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddParagraph = () => {
    if (!editor || locked) return;
    editor.chain().focus('end').insertContent('<p></p>').run();
  };

  return (
    <div className="space-y-4">
      {recoveredNotice && (
        <div className="no-print rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/40 dark:text-sky-200">
          {recoveredNotice}
        </div>
      )}

      {errorMsg && (
        <div className="no-print rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200" role="alert">
          {errorMsg}
        </div>
      )}

      {/* Top Sticky Editor Toolbar */}
      <div className="no-print sticky top-16 z-20 rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Formatting Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!editor || locked || previewMode}
              onClick={() => editor?.chain().focus().toggleBold().run()}
              aria-label="Kalın"
              className={`rounded-md p-2 text-xs font-medium ${
                editor?.isActive('bold')
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              } disabled:opacity-40`}
            >
              <Bold className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!editor || locked || previewMode}
              onClick={() => editor?.chain().focus().toggleItalic().run()}
              aria-label="İtalik"
              className={`rounded-md p-2 text-xs font-medium ${
                editor?.isActive('italic')
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              } disabled:opacity-40`}
            >
              <Italic className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!editor || locked || previewMode}
              onClick={() => editor?.chain().focus().toggleUnderline().run()}
              aria-label="Altı Çizili"
              className={`rounded-md p-2 text-xs font-medium ${
                editor?.isActive('underline')
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              } disabled:opacity-40`}
            >
              <UnderlineIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!editor || locked || previewMode}
              onClick={() => editor?.chain().focus().toggleBulletList().run()}
              aria-label="Madde İşareti"
              className={`rounded-md p-2 text-xs font-medium ${
                editor?.isActive('bulletList')
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              } disabled:opacity-40`}
            >
              <List className="h-4 w-4" />
            </button>

            <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />

            <button
              type="button"
              disabled={!editor || locked || previewMode}
              onClick={() => editor?.chain().focus().setTextAlign('left').run()}
              aria-label="Sola Hizala"
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <AlignLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!editor || locked || previewMode}
              onClick={() => editor?.chain().focus().setTextAlign('center').run()}
              aria-label="Ortala"
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <AlignCenter className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!editor || locked || previewMode}
              onClick={() => editor?.chain().focus().setTextAlign('justify').run()}
              aria-label="İki Yana Yasla"
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <AlignJustify className="h-4 w-4" />
            </button>

            <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />

            <select
              aria-label="Yazı Tipi"
              value={fontFamily}
              onChange={(e) => setFontFamily(e.target.value as 'serif' | 'sans')}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="serif">Klasik Kitap (Fraunces)</option>
              <option value="sans">Modern Düz (Plus Jakarta)</option>
            </select>

            <select
              aria-label="Punto"
              value={fontSizePt}
              onChange={(e) => setFontSizePt(Number(e.target.value) as 11 | 12 | 13 | 14)}
              className="rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono-tabular text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value={11}>11 pt</option>
              <option value={12}>12 pt</option>
              <option value={13}>13 pt</option>
              <option value={14}>14 pt</option>
            </select>

            <button
              type="button"
              disabled={locked || previewMode}
              onClick={handleAddParagraph}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{writingType === 'siir' ? 'Yeni Kıta/Dize' : 'Paragraf Ekle'}</span>
            </button>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPreviewMode((p) => !p)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                previewMode
                  ? 'border-sky-600 bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>{previewMode ? 'Düzenlemeye Dön' : 'A4 Önizleme'}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Yazdır / PDF</span>
            </button>

            <button
              type="button"
              disabled={locked || saveState === 'saving'}
              onClick={handleManualSave}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saveState === 'saving' ? 'Kaydediliyor...' : 'Taslağı Kaydet'}</span>
            </button>

            <button
              type="button"
              disabled={locked || submitting}
              onClick={handleSubmit}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{submitting ? 'Gönderiliyor...' : 'Yazıyı Teslim Et'}</span>
            </button>
          </div>
        </div>

        {/* Live Counters & Validation Strip */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
              Kelime: {wordCount} / {Math.max(250, minimumWords)}
            </span>
            {liveValidation.missingWords > 0 ? (
              <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
                <FileWarning className="h-3.5 w-3.5" />
                {liveValidation.missingWords} kelime eksik (başlık hariç)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Kelime şartı sağlandı
              </span>
            )}
            <span className="text-slate-400">·</span>
            <span className="font-mono-tabular text-slate-700 dark:text-slate-300">
              {writingType === 'siir' ? 'Kıta' : 'Paragraf'}: {paragraphCount} / {minimumParagraphs}
            </span>
            <span className="text-slate-400">·</span>
            <span className="text-slate-500 dark:text-slate-400">
              Tür: {WRITING_TYPE_LABELS[writingType]} · Kenar boşluğu: {formattingRules.marginMm} mm
            </span>
          </div>

          <div className="text-slate-500 dark:text-slate-400">
            {saveState === 'saving' && 'Sunucuya kaydediliyor...'}
            {saveState === 'saved' && 'Son değişiklik kaydedildi'}
            {saveState === 'offline_backup' && 'Sunucu bağlantısı yok — tarayıcı yedeği aktif'}
            {saveState === 'idle' && (locked ? 'Teslim kilitli (salt okunur)' : 'Otomatik taslak kaydı açık')}
          </div>
        </div>
      </div>

      {/* A4 Page Canvas */}
      <div className="flex justify-center py-2">
        <article
          className="a4-paper-sheet"
          style={{
            fontFamily: fontFamily === 'serif' ? 'var(--font-serif)' : 'var(--font-sans)',
            fontSize: `${fontSizePt}pt`,
          }}
        >
          <div className="mb-6 border-b border-slate-100 pb-4 dark:border-slate-800">
            <label htmlFor="essay-title-input" className="sr-only">
              Yazı Başlığı
            </label>
            <input
              id="essay-title-input"
              type="text"
              value={title}
              disabled={locked || previewMode}
              onChange={(e) => {
                setTitle(e.target.value);
                dirtyRef.current = true;
              }}
              placeholder="Yazınızın Başlığını Buraya Yazın"
              className="w-full bg-transparent text-center font-editorial text-2xl font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:cursor-default dark:text-slate-50"
            />
          </div>

          <div
            className={`a4-paper-content ${
              writingType === 'siir'
                ? 'poem-mode'
                : formattingRules.requireIndent
                ? 'indent-enabled'
                : ''
            }`}
          >
            <EditorContent editor={editor} />
          </div>
        </article>
      </div>
    </div>
  );
}
