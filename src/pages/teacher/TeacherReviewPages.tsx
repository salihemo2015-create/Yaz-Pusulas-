import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Cpu, Download, RotateCcw, Save, Send } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { formatTurkishDateTime } from '../../shared/validation';
import type { Assignment, Submission } from '../../shared/types';
import {
  AlertBanner,
  EmptyState,
  LoadingState,
  PageHeader,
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
                    <div className="font-medium text-slate-900 dark:text-slate-100">{entry.studentName}</div>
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
            </div>
          </div>
        </div>
      </div>

      <EvaluationBreakdown evaluation={submission.evaluation} teacherFeedback={submission.teacherFeedback} />
    </div>
  );
}
