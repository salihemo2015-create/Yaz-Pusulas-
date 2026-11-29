import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Cpu, Download, FileSpreadsheet, RotateCcw, Save, Send } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { formatTurkishDateTime, WRITING_TYPE_LABELS } from '../../shared/validation';
import type { Assignment, Submission, WritingType } from '../../shared/types';
import {
  AlertBanner,
  EmptyState,
  LoadingState,
  PageHeader,
  StatTile,
  StatusIndicator,
} from '../../components/ui/Primitives';
import { EvaluationBreakdown } from '../../components/evaluation/EvaluationBreakdown';

interface StudentEntry {
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentNumber?: string | null;
  submission: Submission | null;
}

type FilterKey =
  | 'all'
  | 'submitted'
  | 'missing'
  | 'under250'
  | 'formatting'
  | 'waiting_ai'
  | 'ai_done'
  | 'teacher_review';

export function AssignmentResultsPage() {
  const { id } = useParams<{ id: string }>();
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [entries, setEntries] = useState<StudentEntry[]>([]);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [aRes, sRes] = await Promise.all([
        apiRequest<{ assignment: Assignment }>(`/api/assignments/${id}`),
        apiRequest<{ entries: StudentEntry[] }>(`/api/submissions/teacher/by-assignment/${id}`),
      ]);
      setAssignment(aRes.assignment);
      setEntries(sRes.entries);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [id]);

  const enqueueAll = async () => {
    if (!id) return;
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{ enqueued: number; totalEligible: number }>(
        `/api/evaluations/enqueue/assignment/${id}`,
        { method: 'POST' }
      );
      setMsg(`${res.enqueued} uygun yazı yapay zekâ değerlendirme kuyruğuna eklendi.`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Kuyruk başlatılamadı.');
    }
  };

  const reopenSubmission = async (subId: string) => {
    await apiRequest(`/api/submissions/${subId}/reopen`, {
      method: 'POST',
      body: JSON.stringify({ extraHours: 24 }),
    });
    setMsg('Teslim ilgili öğrenci için 24 saatliğine yeniden açıldı.');
    await load();
  };

  const filtered = entries.filter((e) => {
    const q = search.trim().toLowerCase();
    if (
      q &&
      !e.studentName.toLowerCase().includes(q) &&
      !e.studentEmail.toLowerCase().includes(q) &&
      !(e.studentNumber || '').toLowerCase().includes(q)
    ) {
      return false;
    }
    const sub = e.submission;
    switch (filter) {
      case 'submitted':
        return Boolean(sub?.submittedAt);
      case 'missing':
        return !sub || !sub.submittedAt;
      case 'under250':
        return Boolean(sub && sub.wordCount < (assignment?.minimumWords || 250));
      case 'formatting':
        return Boolean(sub && (sub.formattingStatus === 'failed' || sub.formattingStatus === 'needs_review'));
      case 'waiting_ai':
        return Boolean(sub && (sub.submissionStatus === 'Waiting for Evaluation' || sub.submissionStatus === 'Eligible' || sub.submissionStatus === 'Submitted'));
      case 'ai_done':
        return Boolean(sub && sub.evaluation);
      case 'teacher_review':
        return Boolean(sub && sub.evaluation && !sub.teacherFeedback?.approved);
      default:
        return true;
    }
  });

  if (loading) return <LoadingState label="Ödev teslimleri yükleniyor..." />;
  if (!assignment) return <EmptyState title="Ödev bulunamadı" description="Bu ödeve erişilemiyor." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Teslimler: ${assignment.title}`}
        subtitle={`${assignment.className} · Minimum ${assignment.minimumWords} kelime`}
        action={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={enqueueAll}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>Uygun Yazıları AI Değerlendirmesine Al</span>
            </button>
            <a
              href={`/api/reports/assignment/${assignment.id}/pdf`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              <span>PDF</span>
            </a>
            <a
              href={`/api/reports/current-table/pdf?assignmentId=${assignment.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Güncel Tablo PDF</span>
            </a>
            <a
              href={`/api/reports/assignment/${assignment.id}/csv`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </a>
          </div>
        }
      />

      {msg && <AlertBanner variant="success" onClose={() => setMsg(null)}>{msg}</AlertBanner>}
      {err && <AlertBanner variant="error" onClose={() => setErr(null)}>{err}</AlertBanner>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {(
            [
              ['all', 'Tümü'],
              ['submitted', 'Teslim Edenler'],
              ['missing', 'Teslim Etmeyenler'],
              ['under250', '250 Kelime Altı'],
              ['formatting', 'Biçim İncelemesi'],
              ['waiting_ai', 'AI Bekleyenler'],
              ['ai_done', 'AI Tamamlananlar'],
              ['teacher_review', 'Öğretmen Onayı Bekleyen'],
            ] as Array<[FilterKey, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                filter === key
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Öğrenci adı, e-posta veya okul no ara..."
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
            <tr>
              <th className="px-4 py-3 font-medium">Öğrenci</th>
              <th className="px-4 py-3 font-medium">Yazı Başlığı</th>
              <th className="px-4 py-3 text-right font-medium">Kelime</th>
              <th className="px-4 py-3 font-medium">Durum</th>
              <th className="px-4 py-3 text-right font-medium">AI</th>
              <th className="px-4 py-3 text-right font-medium">Öğretmen</th>
              <th className="px-4 py-3 text-right font-medium">İşlemler</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((entry) => {
              const s = entry.submission;
              return (
                <tr key={entry.studentId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <Link
                      to={`/ogretmen/ogrenciler/${entry.studentId}`}
                      className="font-medium text-slate-900 hover:text-sky-700 hover:underline dark:text-slate-100 dark:hover:text-sky-400"
                    >
                      {entry.studentName}
                    </Link>
                    <div className="text-xs text-slate-500">
                      {entry.studentEmail}
                      {entry.studentNumber ? ` · Okul No: ${entry.studentNumber}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                    {s ? s.title || 'Başlıksız' : 'Teslim yok'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-xs">
                    {s ? s.wordCount : 0}
                  </td>
                  <td className="px-4 py-3">
                    {s ? <StatusIndicator status={s.submissionStatus} /> : <span className="text-xs text-slate-400">Teslim Edilmedi</span>}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-xs">
                    {s?.evaluation ? s.evaluation.aiScore : '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-xs font-semibold">
                    {s?.teacherFeedback?.teacherScore ?? '—'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {s ? (
                      <div className="inline-flex items-center gap-2.5 text-xs font-medium">
                        <Link
                          to={`/ogretmen/inceleme/${s.id}`}
                          className="text-sky-700 hover:underline dark:text-sky-400"
                        >
                          İncele
                        </Link>
                        <button
                          type="button"
                          onClick={() => reopenSubmission(s.id)}
                          className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 dark:text-slate-400"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Yeniden Aç</span>
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SubmissionReviewPage() {
  const { submissionId } = useParams<{ submissionId: string }>();
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [teacherScore, setTeacherScore] = useState<string>('');
  const [comment, setComment] = useState('');
  const [approved, setApproved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    if (!submissionId) return;
    setLoading(true);
    try {
      const res = await apiRequest<{ submission: Submission }>(`/api/submissions/${submissionId}`);
      setSubmission(res.submission);
      setTeacherScore(
        res.submission.teacherFeedback?.teacherScore !== null &&
          res.submission.teacherFeedback?.teacherScore !== undefined
          ? String(res.submission.teacherFeedback.teacherScore)
          : res.submission.evaluation
          ? String(res.submission.evaluation.aiScore)
          : ''
      );
      setComment(res.submission.teacherFeedback?.comment || '');
      setApproved(Boolean(res.submission.teacherFeedback?.approved));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [submissionId]);

  const saveReview = async (publish: boolean) => {
    if (!submissionId) return;
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{ submission: Submission }>(`/api/submissions/${submissionId}/teacher-review`, {
        method: 'POST',
        body: JSON.stringify({
          teacherScore: teacherScore === '' ? null : Number(teacherScore),
          comment,
          approved: publish ? true : approved,
          publish,
        }),
      });
      setSubmission(res.submission);
      setApproved(Boolean(res.submission.teacherFeedback?.approved));
      setMsg(
        publish
          ? 'Öğretmen puanı ve yorumu öğrenciye yayımlandı.'
          : 'Değerlendirme taslağı kaydedildi.'
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Değerlendirme kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  };

  const enqueueSingle = async () => {
    if (!submissionId) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/evaluations/enqueue/submission/${submissionId}`, { method: 'POST' });
      setMsg('Yazı yapay zekâ değerlendirme kuyruğuna alındı. Birkaç saniye içinde yenileyebilirsiniz.');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Kuyruğa alınamadı.');
    }
  };

  const handleEmergencyWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submissionId) return;
    if (withdrawReason.trim().length < 5) {
      setErr('Acil geri çekme için en az 5 karakterlik gerekçe yazmalısınız.');
      return;
    }
    setWithdrawing(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{ message?: string }>('/api/classes/emergency/withdraw-evaluation', {
        method: 'POST',
        body: JSON.stringify({
          submissionId,
          reason: withdrawReason.trim(),
        }),
      });
      setWithdrawReason('');
      setWithdrawOpen(false);
      setMsg(res.message || 'Yayımlanan değerlendirme acil olarak geri çekildi.');
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Değerlendirme geri çekilemedi.');
    } finally {
      setWithdrawing(false);
    }
  };

  if (loading) return <LoadingState label="Yazı inceleme ekranı yükleniyor..." />;
  if (!submission) return <EmptyState title="Yazı bulunamadı" description="Kayıt mevcut değil." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={submission.title || 'Başlıksız Çalışma'}
        subtitle={`${submission.studentName || 'Öğrenci'}${submission.studentNumber ? ` (Okul No: ${submission.studentNumber})` : ''} · ${submission.wordCount} kelime · ${submission.paragraphCount} paragraf · Teslim: ${formatTurkishDateTime(submission.submittedAt)}`}
        action={
          <div className="flex flex-wrap gap-2">
            <StatusIndicator status={submission.submissionStatus} />
            <button
              type="button"
              onClick={enqueueSingle}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>AI Değerlendirmesini Başlat / Yenile</span>
            </button>
          </div>
        }
      />

      {msg && <AlertBanner variant="success" onClose={() => setMsg(null)}>{msg}</AlertBanner>}
      {err && <AlertBanner variant="error" onClose={() => setErr(null)}>{err}</AlertBanner>}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Digital Text + Original Photo + OCR */}
        <div className="space-y-6 lg:col-span-7">
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Dijital Yazı Metni</h2>
            <div className="mt-4 whitespace-pre-line font-editorial text-base leading-relaxed text-slate-800 dark:text-slate-200">
              {submission.plainText || 'Metin içeriği bulunmuyor.'}
            </div>
          </div>

          {submission.ocrRawText && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Ham OCR Çıktısı (Güven: %{Math.round((submission.ocrConfidence || 0) * 100)})
              </h3>
              <p className="mt-2 whitespace-pre-line text-xs text-slate-600 dark:text-slate-400">
                {submission.ocrRawText}
              </p>
            </div>
          )}

          {submission.files && submission.files.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              {submission.files.map((f) => (
                <div key={f.id} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                    Orijinal {f.pageNumber}. Sayfa Fotoğrafı
                  </div>
                  {f.signedUrl && (
                    <img src={f.signedUrl} alt={`${f.pageNumber}. sayfa`} className="w-full rounded-lg object-contain" />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: Teacher Scoring & Override Panel */}
        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Öğretmen Puanı ve Geri Bildirimi
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Yapay zekâ puanı yalnızca öneridir. Puanı değiştirebilir, onaylayabilir veya yayımlanmış sonucu geri çekebilirsiniz.
            </p>

            <div className="mt-4 space-y-4">
              <div>
                <label htmlFor="t-score" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Öğretmen Nihai Puanı (0–100)
                </label>
                <input
                  id="t-score"
                  type="number"
                  min={0}
                  max={100}
                  value={teacherScore}
                  onChange={(e) => setTeacherScore(e.target.value)}
                  className="mt-1 w-32 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="t-comment" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Öğretmen Yorumu
                </label>
                <textarea
                  id="t-comment"
                  rows={4}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Öğrenciye geri bildiriminizi yazın..."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
                <span>Sıralama için puanı onayla</span>
              </label>

              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => saveReview(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{submission.teacherFeedback?.publishedAt ? 'Yayından Geri Çek ve Kaydet' : 'Taslağı Kaydet'}</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => saveReview(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Onayla ve Öğrenciye Yayımla</span>
                </button>
              </div>

              {submission.teacherFeedback?.publishedAt && (
                <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                  {!withdrawOpen ? (
                    <button
                      type="button"
                      onClick={() => setWithdrawOpen(true)}
                      className="text-xs font-medium text-rose-700 hover:underline dark:text-rose-400"
                    >
                      Acil Durum: Yayımlanan Değerlendirmeyi Geri Çek
                    </button>
                  ) : (
                    <form onSubmit={handleEmergencyWithdraw} className="space-y-2 rounded-lg border border-rose-200 bg-rose-50/60 p-3 dark:border-rose-900/60 dark:bg-rose-950/30">
                      <label htmlFor="withdraw-reason" className="block text-[11px] font-semibold text-rose-900 dark:text-rose-200">
                        Geri Çekme Gerekçesi (Denetim kaydına işlenir)
                      </label>
                      <input
                        id="withdraw-reason"
                        type="text"
                        required
                        minLength={5}
                        value={withdrawReason}
                        onChange={(e) => setWithdrawReason(e.target.value)}
                        placeholder="Örn. Puan yeniden incelenecek"
                        className="w-full rounded-md border border-rose-300 bg-white px-2.5 py-1.5 text-xs dark:border-rose-800 dark:bg-slate-900"
                      />
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={withdrawing}
                          className="rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          {withdrawing ? 'Geri Çekiliyor...' : 'Onayla ve Geri Çek'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setWithdrawOpen(false)}
                          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          İptal
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Integrity & Version History */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Bütünlük Mührü (SHA-256) ve Sürüm Geçmişi
            </h3>
            <div className="mt-2 space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
              <div>
                Güncel Sürüm:{' '}
                <strong className="font-mono-tabular text-slate-900 dark:text-slate-100">
                  v{submission.versionNumber || 1}
                </strong>
                {submission.lockedAt ? ' · Değişmezlik Kilidi Aktif' : ' · Taslak / Açık'}
              </div>
              {submission.contentSha256 && (
                <div className="break-all rounded bg-slate-50 p-2 font-mono-tabular text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  SHA-256: {submission.contentSha256}
                </div>
              )}
            </div>
            {submission.versionHistory && submission.versionHistory.length > 0 && (
              <div className="mt-3 max-h-48 space-y-2 overflow-y-auto border-t border-slate-100 pt-2.5 dark:border-slate-800">
                {submission.versionHistory.map((v) => (
                  <div key={`${v.versionNumber}-${v.savedAt}`} className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="min-w-0 truncate">
                      <span className="font-mono-tabular font-semibold text-slate-800 dark:text-slate-200">
                        v{v.versionNumber}
                      </span>{' '}
                      · {v.source} · {v.wordCount} kelime
                    </div>
                    <span className="shrink-0 text-slate-500">{formatTurkishDateTime(v.savedAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <EvaluationBreakdown evaluation={submission.evaluation} teacherFeedback={submission.teacherFeedback} />
    </div>
  );
}

interface StudentDetailResponse {
  student: {
    id: string;
    fullName: string;
    email: string;
    studentNumber: string | null;
    isActive: boolean;
    classId: string;
    className: string;
    gradeLevel: string;
    createdAt: string;
    stats: {
      totalAssigned: number;
      completedCount: number;
      evaluatedCount: number;
      averageScore: number | null;
      lastSubmittedAt: string | null;
    };
  };
  assignments: Array<{
    id: string;
    classId: string;
    className: string;
    title: string;
    writingType: WritingType;
    minimumWords: number;
    minimumParagraphs: number;
    status: string;
    publishedAt: string | null;
    deadlineAt: string | null;
  }>;
  submissions: Array<Submission & { assignmentTitle?: string }>;
}

export function TeacherStudentDetailPage() {
  const { studentId } = useParams<{ studentId: string }>();
  const [detail, setDetail] = useState<StudentDetailResponse | null>(null);
  const [selectedSubId, setSelectedSubId] = useState<string>('');
  const [teacherScore, setTeacherScore] = useState<string>('');
  const [comment, setComment] = useState('');
  const [approved, setApproved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async (preserveSelectedId?: string) => {
    if (!studentId) return;
    setLoading(true);
    setErr(null);
    try {
      const res = await apiRequest<StudentDetailResponse>(`/api/classes/students/${studentId}/detail`);
      setDetail(res);
      const nextSub =
        res.submissions.find((s) => s.id === (preserveSelectedId || selectedSubId)) || res.submissions[0] || null;
      if (nextSub) {
        setSelectedSubId(nextSub.id);
        setTeacherScore(
          nextSub.teacherFeedback?.teacherScore !== null && nextSub.teacherFeedback?.teacherScore !== undefined
            ? String(nextSub.teacherFeedback.teacherScore)
            : nextSub.evaluation
              ? String(nextSub.evaluation.aiScore)
              : ''
        );
        setComment(nextSub.teacherFeedback?.comment || '');
        setApproved(Boolean(nextSub.teacherFeedback?.approved));
      } else {
        setSelectedSubId('');
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Öğrenci ayrıntıları yüklenemedi.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [studentId]);

  const selectedSubmission = detail?.submissions.find((s) => s.id === selectedSubId) || null;

  const handleSelectSubmission = (sub: Submission) => {
    setSelectedSubId(sub.id);
    setTeacherScore(
      sub.teacherFeedback?.teacherScore !== null && sub.teacherFeedback?.teacherScore !== undefined
        ? String(sub.teacherFeedback.teacherScore)
        : sub.evaluation
          ? String(sub.evaluation.aiScore)
          : ''
    );
    setComment(sub.teacherFeedback?.comment || '');
    setApproved(Boolean(sub.teacherFeedback?.approved));
    setMsg(null);
    setErr(null);
  };

  const handleSaveReview = async (publish: boolean) => {
    if (!selectedSubmission) return;
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/submissions/${selectedSubmission.id}/teacher-review`, {
        method: 'POST',
        body: JSON.stringify({
          teacherScore: teacherScore === '' ? null : Number(teacherScore),
          comment,
          approved: publish ? true : approved,
          publish,
        }),
      });
      setMsg(publish ? 'Öğretmen değerlendirmesi onaylandı ve öğrenciye yayımlandı.' : 'Öğretmen notu taslak olarak kaydedildi.');
      await load(selectedSubmission.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Değerlendirme kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  };

  const handleEnqueueEval = async () => {
    if (!selectedSubmission) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/evaluations/enqueue/submission/${selectedSubmission.id}`, { method: 'POST' });
      setMsg('Yazı yapay zekâ değerlendirmesine alındı. Birkaç saniye içinde güncellenecektir.');
      await load(selectedSubmission.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Yapay zekâ değerlendirmesi başlatılamadı.');
    }
  };

  if (loading) return <LoadingState label="Öğrenci dosyası ve teslimleri yükleniyor..." />;
  if (!detail) {
    return (
      <EmptyState
        title="Öğrenci bulunamadı"
        description={err || 'Bu öğrenciye erişim yetkiniz bulunmuyor.'}
        action={
          <Link to="/ogretmen/ogrenciler" className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white dark:bg-sky-600">
            Öğrenci Listesine Dön
          </Link>
        }
      />
    );
  }

  const { student, assignments, submissions } = detail;
  const subByAssignment = new Map(submissions.map((s) => [s.assignmentId, s]));

  return (
    <div className="space-y-6">
      <PageHeader
        title={student.fullName}
        subtitle={`${student.className || 'Sınıf Yok'}${student.studentNumber ? ` · Okul No: ${student.studentNumber}` : ''} · ${student.email} · ${student.isActive ? 'Etkin Hesap' : 'Askıda'}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/ogretmen/ogrenciler"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Öğrencilere Dön</span>
            </Link>
            <Link
              to={`/ogretmen/ogrenci-gelisimi?studentId=${student.id}`}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              Gelişim Grafikleri
            </Link>
            <a
              href={`/api/reports/student/${student.id}/pdf`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Öğrenci PDF Raporu</span>
            </a>
          </div>
        }
      />

      {msg && <AlertBanner variant="success" onClose={() => setMsg(null)}>{msg}</AlertBanner>}
      {err && <AlertBanner variant="error" onClose={() => setErr(null)}>{err}</AlertBanner>}

      <div className="grid gap-4 sm:grid-cols-4">
        <StatTile label="Atanan Ödev" value={student.stats.totalAssigned} />
        <StatTile label="Teslim Edilen" value={student.stats.completedCount} />
        <StatTile label="Değerlendirilen" value={student.stats.evaluatedCount} />
        <StatTile
          label="Ortalama Puan"
          value={student.stats.averageScore !== null ? student.stats.averageScore : '—'}
          hint={student.stats.lastSubmittedAt ? `Son teslim: ${formatTurkishDateTime(student.stats.lastSubmittedAt)}` : 'Henüz teslim yok'}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Assignment & Submission List */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Ödevler ve Teslim Geçmişi ({assignments.length})
          </h2>
          {assignments.length === 0 ? (
            <p className="text-xs text-slate-500">Bu öğrencinin sınıfına ait aktif veya kapanmış ödev yok.</p>
          ) : (
            <div className="space-y-2">
              {assignments.map((a) => {
                const sub = subByAssignment.get(a.id);
                const isSelected = Boolean(sub && sub.id === selectedSubId);
                const finalScore = sub?.teacherFeedback?.teacherScore ?? sub?.evaluation?.aiScore ?? null;
                return (
                  <button
                    key={a.id}
                    type="button"
                    disabled={!sub}
                    onClick={() => sub && handleSelectSubmission(sub)}
                    className={`w-full rounded-lg border p-3 text-left transition ${
                      isSelected
                        ? 'border-sky-500 bg-sky-50/70 dark:border-sky-500 dark:bg-sky-950/30'
                        : sub
                          ? 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:bg-slate-800/60'
                          : 'cursor-default border-slate-100 bg-slate-50/60 opacity-75 dark:border-slate-800/60 dark:bg-slate-950/30'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {a.title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {WRITING_TYPE_LABELS[a.writingType]} · {sub ? `${sub.wordCount} kelime` : 'Teslim edilmedi'}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono-tabular text-xs font-bold text-slate-900 dark:text-slate-100">
                        {finalScore !== null ? `${finalScore}` : '—'}
                      </span>
                    </div>
                    <div className="mt-2">
                      {sub ? (
                        <StatusIndicator status={sub.submissionStatus} />
                      ) : (
                        <span className="text-[11px] text-slate-400">Teslim yok</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Submission Detail & Inline Teacher Scoring */}
        <div className="space-y-6 lg:col-span-8">
          {!selectedSubmission ? (
            <EmptyState
              title="Seçili teslim bulunmuyor"
              description="Soldaki listeden öğrencinin teslim ettiği bir çalışmayı seçerek tam metnini, AI puan kırımlarını ve öğretmen değerlendirmesini görüntüleyebilirsiniz."
            />
          ) : (
            <>
              <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
                  <div>
                    <div className="text-xs font-medium text-sky-700 dark:text-sky-400">
                      {selectedSubmission.assignmentTitle || 'Ödev Çalışması'}
                    </div>
                    <h3 className="mt-0.5 font-editorial text-xl font-semibold text-slate-900 dark:text-slate-50">
                      {selectedSubmission.title || 'Başlıksız Çalışma'}
                    </h3>
                    <div className="mt-1 text-xs text-slate-500">
                      {selectedSubmission.wordCount} kelime · {selectedSubmission.paragraphCount} paragraf · Teslim:{' '}
                      {formatTurkishDateTime(selectedSubmission.submittedAt)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusIndicator status={selectedSubmission.submissionStatus} />
                    <button
                      type="button"
                      onClick={handleEnqueueEval}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <Cpu className="h-3.5 w-3.5" />
                      <span>AI Değerlendir</span>
                    </button>
                    <Link
                      to={`/ogretmen/inceleme/${selectedSubmission.id}`}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      Tam Sayfa İncele
                    </Link>
                  </div>
                </div>

                <div className="mt-4 max-h-96 overflow-y-auto whitespace-pre-line font-editorial text-base leading-relaxed text-slate-800 dark:text-slate-200">
                  {selectedSubmission.plainText || 'Metin içeriği bulunmuyor.'}
                </div>

                {selectedSubmission.files && selectedSubmission.files.length > 0 && (
                  <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2 dark:border-slate-800">
                    {selectedSubmission.files.map((f) => (
                      <div key={f.id} className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800">
                        <div className="mb-1.5 text-xs font-medium text-slate-500">
                          {f.pageNumber}. Sayfa Fotoğrafı
                        </div>
                        {f.signedUrl && (
                          <img src={f.signedUrl} alt={`${f.pageNumber}. sayfa`} className="w-full rounded object-contain" />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Inline Teacher Review Form */}
              <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Öğretmen Puanı ve Geri Bildirimi
                </h3>
                <div className="mt-4 grid gap-4 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <label htmlFor="detail-t-score" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Nihai Puan (0–100)
                    </label>
                    <input
                      id="detail-t-score"
                      type="number"
                      min={0}
                      max={100}
                      value={teacherScore}
                      onChange={(e) => setTeacherScore(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                  <div className="sm:col-span-9">
                    <label htmlFor="detail-t-comment" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Öğretmen Yorumu
                    </label>
                    <textarea
                      id="detail-t-comment"
                      rows={3}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="Öğrenciye geri bildiriminizi yazın..."
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
                    <span>Sıralama için puanı onayla</span>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSaveReview(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>Taslağı Kaydet</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSaveReview(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Onayla ve Öğrenciye Yayımla</span>
                    </button>
                  </div>
                </div>
              </div>

              <EvaluationBreakdown
                evaluation={selectedSubmission.evaluation}
                teacherFeedback={selectedSubmission.teacherFeedback}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
