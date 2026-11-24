import React from 'react';
import { CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import type { EvaluationRecord, TeacherFeedback } from '../../shared/types';
import { formatTurkishDateTime } from '../../shared/validation';

export function EvaluationBreakdown({
  evaluation,
  teacherFeedback,
}: {
  evaluation: EvaluationRecord | null | undefined;
  teacherFeedback?: TeacherFeedback | null;
}) {
  if (!evaluation) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        Bu çalışma için henüz tamamlanmış bir yapay zekâ değerlendirmesi bulunmuyor.
      </div>
    );
  }

  const qualityMap = {
    good: { label: 'Yeterli', cls: 'text-emerald-700 dark:text-emerald-400', Icon: CheckCircle2 },
    partial: { label: 'Kısmen Yeterli', cls: 'text-amber-700 dark:text-amber-400', Icon: AlertTriangle },
    weak: { label: 'Zayıf', cls: 'text-amber-700 dark:text-amber-400', Icon: AlertTriangle },
    missing: { label: 'Kullanılmadı', cls: 'text-rose-700 dark:text-rose-400', Icon: XCircle },
  };

  return (
    <div className="space-y-6">
      {/* Score Overview */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Yapay Zekâ Önerisi</div>
          <div className="mt-1 font-mono-tabular text-3xl font-bold text-slate-900 dark:text-slate-50">
            {evaluation.aiScore} <span className="text-base font-normal text-slate-400">/ 100</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Güven Düzeyi: %{Math.round(evaluation.confidence * 100)} · {evaluation.modelId}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Öğretmen Nihai Puanı</div>
          <div className="mt-1 font-mono-tabular text-3xl font-bold text-sky-700 dark:text-sky-400">
            {teacherFeedback?.teacherScore !== null && teacherFeedback?.teacherScore !== undefined
              ? teacherFeedback.teacherScore
              : '—'}
            <span className="text-base font-normal text-slate-400"> / 100</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {teacherFeedback?.approved ? 'Öğretmen onayladı' : 'Öğretmen onayı bekleniyor'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Değerlendirme Kaydı</div>
          <div className="mt-1 font-mono-tabular text-sm font-medium text-slate-900 dark:text-slate-100">
            {evaluation.anonymousEvalId}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {formatTurkishDateTime(evaluation.evaluatedAt)}
          </div>
        </div>
      </div>

      {/* Overall Feedback & Teacher Comment */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Genel Değerlendirme</h3>
        <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          {evaluation.overallFeedback}
        </p>

        {teacherFeedback?.comment && (
          <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="text-xs font-semibold text-sky-700 dark:text-sky-400">Öğretmen Yorumu</div>
            <p className="mt-1 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
              {teacherFeedback.comment}
            </p>
          </div>
        )}

        <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2 dark:border-slate-800">
          <div>
            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Güçlü Yönler</div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-sm text-slate-700 dark:text-slate-300">
              {evaluation.strengths.map((s, idx) => (
                <li key={idx}>{s}</li>
              ))}
            </ul>
          </div>
          <div>
            <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">Geliştirilmesi Gereken Noktalar</div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-sm text-slate-700 dark:text-slate-300">
              {evaluation.improvements.map((s, idx) => (
                <li key={idx}>{s}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Rubric Criteria Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Ölçüt Bazlı Puanlama ve Kanıtlar</h3>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {evaluation.criteriaResults.map((c, idx) => (
            <div key={idx} className="px-5 py-4">
              <div className="flex items-center justify-between gap-4">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{c.name}</div>
                <div className="font-mono-tabular text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {c.score} / {c.maxScore}
                </div>
              </div>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{c.reason}</p>
              {c.evidence && (
                <blockquote className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-xs italic text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                  “{c.evidence}”
                </blockquote>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* 6 Thinking Methods Breakdown */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Düşünceyi Geliştirme Yolları Analizi
          </h3>
        </div>
        <div className="grid gap-4 p-5 md:grid-cols-2">
          {evaluation.thinkingMethods.map((m, idx) => {
            const q = qualityMap[m.quality] || qualityMap.missing;
            const Icon = q.Icon;
            return (
              <div
                key={idx}
                className="rounded-lg border border-slate-200 p-4 dark:border-slate-800"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{m.name}</span>
                  <span className={`inline-flex items-center gap-1 text-xs font-medium ${q.cls}`}>
                    <Icon className="h-3.5 w-3.5" />
                    <span>{m.found ? `Kullanıldı · ${q.label}` : 'Kullanılmadı'}</span>
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {m.explanation}
                </p>
                {m.evidence && (
                  <p className="mt-2 rounded bg-slate-50 px-2.5 py-1.5 text-xs italic text-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                    Kanıt: “{m.evidence}”
                  </p>
                )}
                {m.confidence !== undefined && (
                  <div className="mt-2 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                    Güven: %{Math.round(m.confidence * 100)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
