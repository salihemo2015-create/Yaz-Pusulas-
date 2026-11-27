import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Camera, CheckCircle2, PenLine } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest } from '../../services/api';
import {
  formatTurkishDateTime,
  THINKING_METHODS,
  WRITING_TYPE_LABELS,
} from '../../shared/validation';
import type { Assignment } from '../../shared/types';
import {
  CountdownTimer,
  EmptyState,
  LoadingState,
  PageHeader,
  StatusIndicator,
} from '../../components/ui/Primitives';
import { WritingTypeCriteriaPanel } from '../../components/writing/WritingTypeCriteriaPanel';

interface AssignmentWithSub extends Assignment {
  mySubmission: {
    id: string;
    submissionStatus: string;
    wordCount: number;
    submittedAt: string | null;
  } | null;
}

export function WeeklyAssignmentsPage() {
  const { systemStatus } = useAuth();
  const [assignments, setAssignments] = useState<AssignmentWithSub[]>([]);
  const [filter, setFilter] = useState<'all' | 'published' | 'closed'>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ assignments: AssignmentWithSub[] }>('/api/assignments')
      .then((res) => setAssignments(res.assignments))
      .finally(() => setLoading(false));
  }, []);

  const filtered = assignments.filter((a) => (filter === 'all' ? true : a.status === filter));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Haftalık Yazı Konuları"
        subtitle="Yayınlanan tüm haftalık ödevler, minimum kelime şartları ve 6 günlük teslim süreleri"
        action={
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {(['all', 'published', 'closed'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                  filter === key
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {key === 'all' ? 'Tümü' : key === 'published' ? 'Aktif' : 'Kapanan'}
              </button>
            ))}
          </div>
        }
      />

      {loading ? (
        <LoadingState label="Ödevler yükleniyor..." />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Gösterilecek ödev bulunamadı"
          description="Seçtiğiniz filtreye uygun yayınlanmış haftalık ödev henüz bulunmuyor."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((a) => (
            <div
              key={a.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    {WRITING_TYPE_LABELS[a.writingType]} · En az {a.minimumWords} kelime
                  </span>
                  <CountdownTimer deadlineAt={a.deadlineAt} serverTimeUtc={systemStatus?.serverTimeUtc} />
                </div>

                <h2 className="mt-2 font-editorial text-xl font-semibold text-slate-900 dark:text-slate-50">
                  {a.title}
                </h2>
                <p className="mt-1.5 line-clamp-2 text-sm text-slate-600 dark:text-slate-400">{a.description}</p>

                <div className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  Yayınlanma: {formatTurkishDateTime(a.publishedAt)} · Son Teslim:{' '}
                  {formatTurkishDateTime(a.deadlineAt)}
                </div>

                <div className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                  Zorunlu Yöntemler:{' '}
                  {a.requiredMethods
                    .map((k) => THINKING_METHODS.find((m) => m.key === k)?.label)
                    .filter(Boolean)
                    .join(', ')}
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
                {a.mySubmission ? (
                  <StatusIndicator status={a.mySubmission.submissionStatus} />
                ) : (
                  <span className="text-xs text-slate-500">Başlanmadı</span>
                )}

                <Link
                  to={`/ogrenci/odevler/${a.id}`}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:underline dark:text-sky-400"
                >
                  <span>Detaya Git</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AssignmentDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const { systemStatus } = useAuth();
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    apiRequest<{ assignment: Assignment }>(`/api/assignments/${id}`)
      .then((res) => setAssignment(res.assignment))
      .catch((e) => setError(e instanceof Error ? e.message : 'Ödev yüklenemedi.'))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <LoadingState label="Ödev detayları getiriliyor..." />;
  if (error || !assignment) {
    return (
      <EmptyState
        title="Ödev bulunamadı"
        description={error || 'Bu ödeve erişim izniniz olmayabilir.'}
        action={
          <Link to="/ogrenci/odevler" className="text-sm font-medium text-sky-700 underline">
            Ödevlere Dön
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={assignment.title}
        subtitle={`${assignment.className || ''} · ${WRITING_TYPE_LABELS[assignment.writingType]}`}
        action={
          <div className="flex flex-wrap gap-2">
            <Link
              to={`/ogrenci/fotograf/${assignment.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <Camera className="h-4 w-4" />
              <span>Fotoğraf Yükle (OCR)</span>
            </Link>
            <Link
              to={`/ogrenci/yaz/${assignment.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
            >
              <PenLine className="h-4 w-4" />
              <span>A4 Editörde Yaz</span>
            </Link>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Konu ve Öğretmen Yönergesi</h2>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {assignment.description}
            </p>
            {assignment.extraNotes && (
              <div className="mt-4 border-t border-slate-100 pt-4 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                <strong>Ek Açıklama:</strong> {assignment.extraNotes}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Kullanılması Gereken Düşünceyi Geliştirme Yolları
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {assignment.requiredMethods.map((key) => {
                const def = THINKING_METHODS.find((m) => m.key === key);
                if (!def) return null;
                return (
                  <div key={key} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      <CheckCircle2 className="h-4 w-4 text-teal-600" />
                      <span>{def.label}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{def.description}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <WritingTypeCriteriaPanel
            writingType={assignment.writingType}
            criteria={assignment.formattingRules.typeCriteria}
            readOnly
            title="Yazı Türü ve Öğretmen Beklentileri"
          />
        </div>

        <div className="space-y-6 lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Teslim Takvimi ve Kurallar</h3>
            <div className="mt-3 space-y-2.5 text-xs text-slate-600 dark:text-slate-400">
              <div className="flex justify-between">
                <span>Kalan Süre</span>
                <CountdownTimer deadlineAt={assignment.deadlineAt} serverTimeUtc={systemStatus?.serverTimeUtc} />
              </div>
              <div className="flex justify-between">
                <span>Yayınlanma</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {formatTurkishDateTime(assignment.publishedAt)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Son Teslim</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {formatTurkishDateTime(assignment.deadlineAt)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Minimum Kelime</span>
                <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                  {assignment.minimumWords} kelime
                </span>
              </div>
              <div className="flex justify-between">
                <span>Minimum {assignment.writingType === 'siir' ? 'Kıta' : 'Paragraf'}</span>
                <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                  {assignment.minimumParagraphs}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Kenar Boşluğu</span>
                <span className="font-mono-tabular">{assignment.formattingRules.marginMm} mm</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Değerlendirme Ölçütleri</h3>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {assignment.rubric.map((r) => (
                <div key={r.key} className="flex items-center justify-between py-2 text-xs">
                  <span className="text-slate-700 dark:text-slate-300">{r.name}</span>
                  <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                    {r.maxScore} puan
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
