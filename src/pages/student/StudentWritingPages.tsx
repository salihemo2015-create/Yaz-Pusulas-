import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Image as ImageIcon,
  RotateCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { isPastDeadline, THINKING_METHODS } from '../../shared/validation';
import type { Assignment, Submission } from '../../shared/types';
import {
  AlertBanner,
  CountdownTimer,
  LoadingState,
  PageHeader,
  StatusIndicator,
} from '../../components/ui/Primitives';
import { A4WritingEditor } from '../../components/editor/A4WritingEditor';
import { WritingTypeCriteriaPanel } from '../../components/writing/WritingTypeCriteriaPanel';
import { CameraCaptureModal } from '../../components/writing/CameraCaptureModal';
import { EvaluationBreakdown } from '../../components/evaluation/EvaluationBreakdown';

export function WritingEditorPage() {
  const { id } = useParams<{ id: string }>();
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ variant: 'success' | 'warning' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!id) return;
    Promise.all([
      apiRequest<{ assignment: Assignment }>(`/api/assignments/${id}`),
      apiRequest<{ submission: Submission }>(`/api/submissions/by-assignment/${id}`),
    ])
      .then(([aRes, sRes]) => {
        setAssignment(aRes.assignment);
        setSubmission(sRes.submission);
      })
      .catch((err) => {
        setBanner({ variant: 'error', text: err instanceof Error ? err.message : 'Sayfa yüklenemedi.' });
      })
      .finally(() => setLoading(false));
  }, [id]);

  const handleSaveDraft = useCallback(
    async (payload: { title: string; plainText: string; contentJson: Record<string, unknown> }) => {
      if (!id) return;
      const res = await apiRequest<{ submission: Submission }>(`/api/submissions/${id}/draft`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setSubmission(res.submission);
    },
    [id]
  );

  const handleSubmitFinal = useCallback(
    async (payload: { title: string; plainText: string; contentJson: Record<string, unknown> }) => {
      if (!id) return;
      setBanner(null);
      const res = await apiRequest<{
        ok: boolean;
        queued?: boolean;
        receiptMessage?: string;
        submission: Submission;
      }>(`/api/submissions/${id}/submit`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSubmission(res.submission);
      setBanner({
        variant: 'success',
        text:
          res.receiptMessage ||
          'Yazınız başarıyla teslim alındı. Değerlendirme arka planda yapılacak ve sonuçlarınız öğretmen onayından sonra paylaşılacaktır.',
      });
    },
    [id]
  );

  if (loading) return <LoadingState label="A4 yazı editörü hazırlanıyor..." />;
  if (!assignment || !submission) {
    return (
      <AlertBanner variant="error">
        Ödev veya taslak kaydı yüklenemedi.{' '}
        <Link to="/ogrenci/odevler" className="underline">
          Ödevlere Dön
        </Link>
      </AlertBanner>
    );
  }

  const locked =
    Boolean(submission.lockedAt) ||
    isPastDeadline(assignment.deadlineAt, submission.reopenedUntil);

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Yazı Editörü: ${assignment.title}`}
        subtitle="A4 belge görünümü · Minimum 10 mm kenar boşluğu · 1,25 cm paragraf girintisi"
        action={
          <div className="flex items-center gap-3">
            <CountdownTimer deadlineAt={assignment.deadlineAt} />
            <StatusIndicator status={submission.submissionStatus} />
            <Link
              to={`/ogrenci/fotograf/${assignment.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Fotoğraf Yükle</span>
            </Link>
          </div>
        }
      />

      {locked && (
        <AlertBanner variant="warning" title="Teslim Alındı / Kilitlendi">
          Bu ödev için yazınız teslim edilmiş veya teslim süresi sona ermiştir.{' '}
          <Link to={`/ogrenci/teslim/${submission.id}`} className="font-semibold underline">
            Teslim Detayını Görüntüle
          </Link>
        </AlertBanner>
      )}

      {banner && (
        <AlertBanner variant={banner.variant} onClose={() => setBanner(null)}>
          <div>{banner.text}</div>
          {submission.id && (
            <div className="mt-2">
              <Link
                to={`/ogrenci/teslim/${submission.id}`}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
              >
                Teslim Detayına Git
              </Link>
            </div>
          )}
        </AlertBanner>
      )}

      <div className="no-print rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        <strong className="text-slate-900 dark:text-slate-100">Zorunlu Düşünceyi Geliştirme Yolları:</strong>{' '}
        {assignment.requiredMethods
          .map((k) => THINKING_METHODS.find((m) => m.key === k)?.label)
          .filter(Boolean)
          .join(' · ')}
      </div>

      <div className="no-print">
        <WritingTypeCriteriaPanel
          writingType={assignment.writingType}
          criteria={assignment.formattingRules.typeCriteria}
          readOnly
          title="Bu Ödevde İstenen Tür Ölçütleri"
        />
      </div>

      <A4WritingEditor
        assignmentId={assignment.id}
        writingType={assignment.writingType}
        minimumWords={assignment.minimumWords}
        minimumParagraphs={assignment.minimumParagraphs}
        formattingRules={assignment.formattingRules}
        initialTitle={submission.title}
        initialPlainText={submission.plainText}
        initialContentJson={submission.contentJson}
        locked={locked}
        onSaveDraft={handleSaveDraft}
        onSubmitFinal={handleSubmitFinal}
      />

      {submission.evaluation && (
        <div className="space-y-4 border-t border-slate-200 pt-6 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-editorial text-xl font-semibold text-slate-900 dark:text-slate-50">
                Yayımlanan Değerlendirme ve Puan Cetveli
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Öğretmen onaylı / ilana açılmış sonuç detaylarınız.
              </p>
            </div>
            <Link
              to={`/ogrenci/teslim/${submission.id}`}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              Tam Teslim Detayına Git
            </Link>
          </div>
          <EvaluationBreakdown evaluation={submission.evaluation} teacherFeedback={submission.teacherFeedback} />
        </div>
      )}
    </div>
  );
}

/**
 * Rotates an uploaded image client-side via Canvas before uploading to private storage
 */
async function transformImageToBase64(file: File, rotateDeg: number): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });

  if (rotateDeg % 360 === 0) return dataUrl;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('Görsel işlenemedi.'));
    i.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  const rad = (rotateDeg * Math.PI) / 180;
  const swap = rotateDeg % 180 !== 0;
  canvas.width = swap ? img.height : img.width;
  canvas.height = swap ? img.width : img.height;

  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  return canvas.toDataURL('image/jpeg', 0.92);
}

export function PhotoUploadPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [essayTitle, setEssayTitle] = useState('');
  const [savingTitle, setSavingTitle] = useState(false);
  const [loading, setLoading] = useState(true);
  const [rotations, setRotations] = useState<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const [selectedFiles, setSelectedFiles] = useState<{ 1?: File; 2?: File }>({});
  const [previews, setPreviews] = useState<{ 1?: string; 2?: string }>({});
  const [consentApproved, setConsentApproved] = useState(false);
  const [submittingDirect, setSubmittingDirect] = useState(false);
  const [uploadingPage, setUploadingPage] = useState<1 | 2 | null>(null);
  const [cameraPage, setCameraPage] = useState<1 | 2 | null>(null);
  const [runningOcr, setRunningOcr] = useState(false);
  const [msg, setMsg] = useState<{ variant: 'success' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    if (!id) return;
    Promise.all([
      apiRequest<{ assignment: Assignment }>(`/api/assignments/${id}`),
      apiRequest<{ submission: Submission }>(`/api/submissions/by-assignment/${id}`),
    ])
      .then(([aRes, sRes]) => {
        setAssignment(aRes.assignment);
        setSubmission(sRes.submission);
        setEssayTitle(sRes.submission.title || '');
      })
      .finally(() => setLoading(false));
  }, [id]);

  const titleValid = essayTitle.trim().length >= 2;
  const locked = Boolean(
    submission?.lockedAt || (assignment && isPastDeadline(assignment.deadlineAt, submission?.reopenedUntil))
  );

  const saveTitleDraft = async (silent = false): Promise<boolean> => {
    if (!id || !submission) return false;
    if (!titleValid) {
      setMsg({ variant: 'error', text: 'Lütfen fotoğraf yüklemeden önce yazınızın başlığını en az 2 karakter giriniz.' });
      return false;
    }
    setSavingTitle(true);
    try {
      const res = await apiRequest<{ submission: Submission }>(`/api/submissions/${id}/draft`, {
        method: 'PUT',
        body: JSON.stringify({
          title: essayTitle.trim(),
          plainText: submission.plainText || '',
          contentJson: submission.contentJson || {},
        }),
      });
      setSubmission(res.submission);
      if (!silent) {
        setMsg({ variant: 'success', text: 'Yazı başlığı kaydedildi. Şimdi fotoğraf çekebilir veya galeriden yükleyebilirsiniz.' });
      }
      return true;
    } catch (err) {
      setMsg({ variant: 'error', text: err instanceof Error ? err.message : 'Yazı başlığı kaydedilemedi.' });
      return false;
    } finally {
      setSavingTitle(false);
    }
  };

  const handleFilePick = (page: 1 | 2, file: File | undefined) => {
    if (!file) return;
    if (!titleValid) {
      setMsg({ variant: 'error', text: 'Önce 1. Adımda yazının başlığını giriniz.' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setMsg({ variant: 'error', text: 'Dosya boyutu en fazla 5 MB olabilir.' });
      return;
    }
    setSelectedFiles((prev) => ({ ...prev, [page]: file }));
    setPreviews((prev) => ({ ...prev, [page]: URL.createObjectURL(file) }));
    setMsg(null);
  };

  const handleUpload = async (page: 1 | 2) => {
    const file = selectedFiles[page];
    if (!file || !id) return;
    const saved = await saveTitleDraft(true);
    if (!saved) return;

    setUploadingPage(page);
    setMsg(null);
    try {
      const base64 = await transformImageToBase64(file, rotations[page]);
      const res = await apiRequest<{ submission: Submission; strippedBytes: number }>(
        `/api/submissions/${id}/photos`,
        {
          method: 'POST',
          body: JSON.stringify({
            pageNumber: page,
            filename: file.name,
            dataBase64: base64,
          }),
        }
      );
      setSubmission(res.submission);
      setMsg({
        variant: 'success',
        text: `“${essayTitle.trim()}” başlıklı yazının ${page}. sayfa fotoğrafı EXIF bilgileri temizlenerek güvenli özel depoya kaydedildi.`,
      });
    } catch (err) {
      setMsg({ variant: 'error', text: err instanceof Error ? err.message : 'Fotoğraf yüklenemedi.' });
    } finally {
      setUploadingPage(null);
    }
  };

  const handleDirectPhotoSubmit = async () => {
    if (!id || !submission) return;
    if (!titleValid) {
      setMsg({ variant: 'error', text: 'Önce yazınızın başlığını en az 2 karakter olarak giriniz.' });
      return;
    }
    if (!selectedFiles[1] && !selectedFiles[2]) {
      setMsg({
        variant: 'error',
        text: 'Tek adımda teslim için lütfen en az 1. sayfa el yazısı fotoğrafınızı seçin veya kamerayla çekin.',
      });
      return;
    }
    if (!consentApproved) {
      setMsg({
        variant: 'error',
        text: 'Fotoğrafların okunup değerlendirilmesi için açık onay kutusunu işaretlemelisiniz.',
      });
      return;
    }

    setSubmittingDirect(true);
    setMsg(null);
    try {
      const images: Array<{ pageNumber: 1 | 2; filename: string; dataBase64: string }> = [];
      for (const page of [1, 2] as const) {
        const file = selectedFiles[page];
        if (file) {
          const dataBase64 = await transformImageToBase64(file, rotations[page]);
          images.push({
            pageNumber: page,
            filename: file.name,
            dataBase64,
          });
        }
      }

      const res = await apiRequest<{
        ok: boolean;
        queued?: boolean;
        receiptMessage?: string;
        submission: Submission;
      }>(`/api/submissions/${id}/submit-photos`, {
        method: 'POST',
        body: JSON.stringify({
          title: essayTitle.trim(),
          consentApproved: true,
          images,
        }),
      });

      setSubmission(res.submission);
      setMsg({
        variant: 'success',
        text:
          res.receiptMessage ||
          'Fotoğraflarınız ve başlığınız teslim alındı. Sonuçlarınız öğretmen onayından sonra paylaşılacaktır.',
      });
    } catch (err) {
      setMsg({ variant: 'error', text: err instanceof Error ? err.message : 'Fotoğraf teslimi gönderilemedi.' });
    } finally {
      setSubmittingDirect(false);
    }
  };

  const handleRunOcr = async () => {
    if (!id) return;
    const saved = await saveTitleDraft(true);
    if (!saved) return;
    setRunningOcr(true);
    setMsg(null);
    try {
      await apiRequest(`/api/submissions/${id}/ocr`, { method: 'POST' });
      navigate(`/ogrenci/ocr/${id}`);
    } catch (err) {
      setMsg({
        variant: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'OCR işlemi tamamlanamadı. Metninizi doğrudan A4 editörde de yazabilirsiniz.',
      });
    } finally {
      setRunningOcr(false);
    }
  };

  if (loading) return <LoadingState label="Fotoğraf yükleme ekranı hazırlanıyor..." />;
  if (!assignment || !submission) return <AlertBanner variant="error">Ödev bulunamadı.</AlertBanner>;

  const uploaded1 = submission.files?.find((f) => f.pageNumber === 1);
  const uploaded2 = submission.files?.find((f) => f.pageNumber === 2);
  const hasAnySelectedFile = Boolean(selectedFiles[1] || selectedFiles[2]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`El Yazısı Fotoğraf Yükleme — ${assignment.title}`}
        subtitle="Başlığınızı girin, kâğıdınızın 1–2 sayfa fotoğrafını ekleyin ve tek adımda güvenle teslim edin."
        action={
          <div className="flex flex-wrap gap-2">
            <Link
              to={`/ogrenci/yaz/${assignment.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>A4 Editöre Dön</span>
            </Link>
            {(uploaded1 || uploaded2) && !locked && (
              <button
                type="button"
                disabled={runningOcr || !titleValid}
                onClick={handleRunOcr}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{runningOcr ? 'Metin Çıkarılıyor...' : 'İsteğe Bağlı OCR İncelemesi'}</span>
              </button>
            )}
          </div>
        }
      />

      {locked && (
        <AlertBanner variant="warning" title="Teslim Tamamlandı veya Süresi Doldu">
          Bu ödev için tesliminiz alınmış ve kilitlenmiştir.{' '}
          <Link to={`/ogrenci/teslim/${submission.id}`} className="font-semibold underline">
            Teslim Detayına Git
          </Link>
        </AlertBanner>
      )}

      {msg && (
        <AlertBanner variant={msg.variant}>
          <div>{msg.text}</div>
          {msg.variant === 'success' && submission.lockedAt && (
            <div className="mt-2">
              <Link
                to={`/ogrenci/teslim/${submission.id}`}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
              >
                Teslim Detayını Görüntüle
              </Link>
            </div>
          )}
        </AlertBanner>
      )}

      {/* Step 1: Title Required FIRST */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              1. Adım: Yazının Başlığını Girin (Zorunlu)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Fotoğraf çekmeden veya galeriden seçmeden önce yazınızın başlığını belirleyin (Başlık değerlendirmede 20 puan değerindedir).
            </p>
          </div>
          {titleValid && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Başlık Hazır</span>
            </span>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-3">
          <input
            id="photo-essay-title"
            type="text"
            disabled={locked}
            value={essayTitle}
            onChange={(e) => setEssayTitle(e.target.value)}
            placeholder="Örn. Zaman ve Kelimeler / Okumanın Gücü"
            className="min-w-[240px] flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="button"
            disabled={savingTitle || !titleValid || locked}
            onClick={() => void saveTitleDraft(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{savingTitle ? 'Kaydediliyor...' : 'Başlığı Taslağa Kaydet'}</span>
          </button>
        </div>
      </div>

      {/* Step 2: Camera Capture + Gallery Upload */}
      <div className={`grid gap-6 md:grid-cols-2 ${!titleValid ? 'opacity-60' : ''}`}>
        {([1, 2] as const).map((page) => {
          const existingFile = page === 1 ? uploaded1 : uploaded2;
          const localPreview = previews[page];
          return (
            <div
              key={page}
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {page === 1 ? '2. Adım — 1. Sayfa (Ön Yüz — Zorunlu)' : '2. Sayfa (Arka Yüz — İsteğe Bağlı)'}
                </h2>
                {existingFile && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Yüklendi
                  </span>
                )}
              </div>

              <div className="mt-4 flex aspect-[3/4] items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-950">
                {localPreview ? (
                  <img
                    src={localPreview}
                    alt={`${page}. sayfa önizlemesi`}
                    style={{ transform: `rotate(${rotations[page]}deg)` }}
                    className="max-h-full max-w-full object-contain transition-transform"
                  />
                ) : existingFile?.signedUrl ? (
                  <img
                    src={existingFile.signedUrl}
                    alt={`${page}. sayfa kayıtlı fotoğraf`}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <div className="p-6 text-center text-xs text-slate-500">
                    <Camera className="mx-auto h-8 w-8 text-slate-400" />
                    <p className="mt-2">
                      {titleValid
                        ? 'Kameranızı kullanarak kâğıdın fotoğrafını çekin veya cihaz galerisinden JPEG/PNG seçin.'
                        : 'Fotoğraf eklemek için önce yukarıya yazının başlığını giriniz.'}
                    </p>
                  </div>
                )}
              </div>

              {!locked && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!titleValid}
                    onClick={() => setCameraPage(page)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <Camera className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                    <span>Kamerayla Çek</span>
                  </button>

                  <label
                    className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 ${
                      titleValid ? 'cursor-pointer hover:bg-slate-50' : 'cursor-not-allowed opacity-40'
                    }`}
                  >
                    <ImageIcon className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                    <span>{existingFile ? 'Galeriden Değiştir' : 'Galeriden Yükle'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png"
                      disabled={!titleValid}
                      className="sr-only"
                      onChange={(e) => handleFilePick(page, e.target.files?.[0])}
                    />
                  </label>

                  <label
                    className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300 ${
                      titleValid ? 'cursor-pointer hover:bg-slate-50' : 'cursor-not-allowed opacity-40'
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Cihaz Kamerası</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png"
                      capture="environment"
                      disabled={!titleValid}
                      className="sr-only"
                      onChange={(e) => handleFilePick(page, e.target.files?.[0])}
                    />
                  </label>

                  {localPreview && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setRotations((prev) => ({ ...prev, [page]: (prev[page] + 90) % 360 }))
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                        <span>90° Döndür</span>
                      </button>

                      <button
                        type="button"
                        disabled={uploadingPage === page || !titleValid}
                        onClick={() => handleUpload(page)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-200 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      >
                        <span>{uploadingPage === page ? 'Yükleniyor...' : 'Taslak Depoya Yükle'}</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Step 3: 1-Step Direct Submission with Consent */}
      {!locked && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-sky-700 dark:text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              3. Adım: Fotoğrafları Onayla ve Tek Adımda Teslim Et
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Fotoğraflarınızdan konum/EXIF bilgileri otomatik temizlenir ve değerlendirme sonucu öğretmen onayının ardından hesabınızda paylaşılır.
          </p>

          <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200">
            <input
              type="checkbox"
              checked={consentApproved}
              onChange={(e) => setConsentApproved(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300"
            />
            <span>
              Fotoğraflarımın yapay zekâ tarafından okunup değerlendirilmesine ve öğretmen incelemesine sunulmasına onay veriyorum.
            </span>
          </label>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {hasAnySelectedFile
                ? `${[selectedFiles[1], selectedFiles[2]].filter(Boolean).length} sayfa fotoğrafı teslime hazır.`
                : 'Teslim etmek için en az 1 sayfa fotoğrafı seçin veya kamerayla çekin.'}
            </span>
            <button
              type="button"
              disabled={submittingDirect || !titleValid || !hasAnySelectedFile || !consentApproved}
              onClick={handleDirectPhotoSubmit}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{submittingDirect ? 'Teslim Ediliyor...' : 'Fotoğrafları Onayla ve Teslim Et'}</span>
            </button>
          </div>
        </div>
      )}

      <CameraCaptureModal
        open={cameraPage !== null}
        onClose={() => setCameraPage(null)}
        title={cameraPage === 1 ? '1. Sayfa Fotoğrafı Çek' : '2. Sayfa Fotoğrafı Çek'}
        onCapture={(file) => {
          if (cameraPage) handleFilePick(cameraPage, file);
        }}
      />
    </div>
  );
}

export function OcrReviewPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [title, setTitle] = useState('');
  const [plainText, setPlainText] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submittingImmediate, setSubmittingImmediate] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    apiRequest<{ submission: Submission }>(`/api/submissions/by-assignment/${id}`)
      .then((res) => {
        setSubmission(res.submission);
        setTitle(res.submission.title || '');
        setPlainText(res.submission.ocrRawText || res.submission.plainText || '');
      })
      .finally(() => setLoading(false));
  }, [id]);

  const submitOcrConfirmation = async (submitImmediately: boolean) => {
    if (!id) return;
    if (submitImmediately) {
      setSubmittingImmediate(true);
    } else {
      setSaving(true);
    }
    setError(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        queued?: boolean;
        receiptMessage?: string;
        submission: Submission;
      }>(`/api/submissions/${id}/ocr/confirm`, {
        method: 'POST',
        body: JSON.stringify({ title, plainText, submitImmediately }),
      });
      if (submitImmediately && res.submission?.id) {
        navigate(`/ogrenci/teslim/${res.submission.id}`);
      } else {
        navigate(`/ogrenci/yaz/${id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OCR metni kaydedilemedi.');
    } finally {
      setSaving(false);
      setSubmittingImmediate(false);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitOcrConfirmation(false);
  };

  if (loading) return <LoadingState label="OCR inceleme ekranı yükleniyor..." />;
  if (!submission) return <AlertBanner variant="error">Teslim kaydı bulunamadı.</AlertBanner>;

  return (
    <div className="space-y-6">
      <PageHeader
        title="OCR Metin Doğrulama ve Düzeltme"
        subtitle="El yazısı tanıma kesin değildir; lütfen hatalı tanınan kelimeleri kontrol edip onaylayın."
      />

      {submission.ocrConfidence !== null && submission.ocrConfidence < 0.75 && (
        <AlertBanner variant="warning" title="Düşük OCR Güven Düzeyi">
          Fotoğraf okunabilirliği düşük görünüyor (güven: %{Math.round(submission.ocrConfidence * 100)}). Lütfen metni dikkatle kontrol edin veya doğrudan A4 editörde düzenleyin.
        </AlertBanner>
      )}

      {error && <AlertBanner variant="error">{error}</AlertBanner>}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          {submission.files?.map((f) => (
            <div key={f.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Orijinal {f.pageNumber}. Sayfa Fotoğrafı
              </div>
              {f.signedUrl && (
                <img src={f.signedUrl} alt={`${f.pageNumber}. sayfa`} className="w-full rounded-lg object-contain" />
              )}
            </div>
          ))}
        </div>

        <form
          onSubmit={handleConfirm}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900"
        >
          <div>
            <label htmlFor="ocr-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Çıkarılan Yazı Başlığı
            </label>
            <input
              id="ocr-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="ocr-body" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Düzeltilmiş Yazı Metni
            </label>
            <textarea
              id="ocr-body"
              rows={16}
              value={plainText}
              onChange={(e) => setPlainText(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3.5 text-sm leading-relaxed dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3">
            <Link
              to={`/ogrenci/fotograf/${id}`}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              Fotoğraflara Dön
            </Link>
            <button
              type="submit"
              disabled={saving || submittingImmediate}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {saving ? 'Kaydediliyor...' : 'Metni Onayla ve A4 Editöre Aktar'}
            </button>
            <button
              type="button"
              disabled={saving || submittingImmediate}
              onClick={() => void submitOcrConfirmation(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{submittingImmediate ? 'Teslim Ediliyor...' : 'Metni Onayla ve Teslim Et'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
