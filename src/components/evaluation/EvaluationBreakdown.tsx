import React from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import type { EvaluationRecord, TeacherFeedback } from '../../shared/types';
import { formatTurkishDateTime, getScoreBand } from '../../shared/validation';

const SCORE_BAND_STYLES = {
  bad: {
    Icon: XCircle,
    textCls: 'text-rose-700 dark:text-rose-400',
    boxCls: 'border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/30',
  },
  medium: {
    Icon: AlertTriangle,
    textCls: 'text-amber-700 dark:text-amber-400',
    boxCls: 'border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/30',
  },
  good: {
    Icon: CheckCircle2,
    textCls: 'text-emerald-700 dark:text-emerald-400',
    boxCls: 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/30',
  },
} as const;

const RUBRIC_SCALE_BANDS = [
  {
    key: 'bad' as const,
    range: '0 – 50',
    label: 'Kötü',
    note: 'Başlık, kelime/kıta sınırı, kâğıt düzeni veya tür ölçütlerinde önemli eksikler var.',
  },
  {
    key: 'medium' as const,
    range: '50 – 70',
    label: 'Orta',
    note: 'Temel yapı kurulmuş; ancak kâğıt düzeni, başlık gücü veya anlatım zenginleştirilmeli.',
  },
  {
    key: 'good' as const,
    range: '70 – 100',
    label: 'İyi',
    note: 'Başlık, kâğıt düzeni, kelime/kıta ölçütleri ve içerik kalitesi yüksek düzeyde.',
  },
];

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

  const activeFinalScore =
    teacherFeedback?.teacherScore !== null && teacherFeedback?.teacherScore !== undefined
      ? teacherFeedback.teacherScore
      : evaluation.aiScore;
  const activeBand = getScoreBand(activeFinalScore);
  const activeStyle = SCORE_BAND_STYLES[activeBand.key];
  const ActiveBandIcon = activeStyle.Icon;

  return (
    <div className="space-y-6">
      {/* Score Overview */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Yapay Zekâ Puanı (100 Üzerinden)</div>
          <div className="mt-1 flex items-baseline gap-2.5">
            <span className="font-mono-tabular text-3xl font-bold text-slate-900 dark:text-slate-50">
              {evaluation.aiScore} <span className="text-base font-normal text-slate-400">/ 100</span>
            </span>
            <span className={`inline-flex items-center gap-1 text-xs font-semibold ${activeStyle.textCls}`}>
              <ActiveBandIcon className="h-3.5 w-3.5" />
              <span>%{Math.round(evaluation.aiScore)} · {activeBand.label}</span>
            </span>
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

      {/* Rubric Criteria Table (100 üzerinden % + puan kırma nedeni) */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Ölçüt Bazlı 100 Üzerinden Puanlama ve Puan Kırma Nedenleri
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Her ölçüt 100 üzerinden (%) puanlanıp ağırlığına dönüştürülür
          </span>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {evaluation.criteriaResults.map((c, idx) => {
            const pct =
              c.percentScore !== undefined
                ? Math.max(0, Math.min(100, Math.round(c.percentScore)))
                : c.maxScore > 0
                  ? Math.max(0, Math.min(100, Math.round((c.score / c.maxScore) * 100)))
                  : 0;
            const band = getScoreBand(pct);
            const bandStyle = SCORE_BAND_STYLES[band.key];
            const BandIcon = bandStyle.Icon;
            const deductionText =
              c.deductionReason && c.deductionReason.trim()
                ? c.deductionReason.trim()
                : pct < 100
                  ? c.reason
                  : '';

            return (
              <div key={idx} className="px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{c.name}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                      <span className={`inline-flex items-center gap-1 font-semibold ${bandStyle.textCls}`}>
                        <BandIcon className="h-3.5 w-3.5" />
                        <span>
                          {pct} / 100 (%{pct}) · {band.label}
                        </span>
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono-tabular text-slate-600 dark:text-slate-400">
                        Ağırlıklı Puan: <strong className="text-slate-900 dark:text-slate-100">{c.score}</strong> / {c.maxScore}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full ${
                      band.key === 'good'
                        ? 'bg-emerald-600'
                        : band.key === 'medium'
                          ? 'bg-amber-500'
                          : 'bg-rose-600'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <p className="mt-2.5 text-sm text-slate-700 dark:text-slate-300">{c.reason}</p>

                {pct < 100 && deductionText && (
                  <div className="mt-2 rounded-lg border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                    <strong className="font-semibold">Neden Puan Kırıldı:</strong> {deductionText}
                  </div>
                )}

                {c.evidence && (
                  <blockquote className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-xs italic text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                    “{c.evidence}”
                  </blockquote>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 6 Thinking Methods Breakdown */}
      {evaluation.thinkingMethods.length > 0 && (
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
      )}

      {/* Puan Değerlendirme Cetveli (0-50 Kötü, 50-70 Orta, 70-100 İyi) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Puan Değerlendirme Cetveli (100 Üzerinden)
            </h3>
          </div>
          <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${activeStyle.textCls}`}>
            <ActiveBandIcon className="h-3.5 w-3.5" />
            <span>
              Bu Çalışmanın Düzeyi: {Math.round(activeFinalScore)} puan ({activeBand.label})
            </span>
          </span>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {RUBRIC_SCALE_BANDS.map((band) => {
            const st = SCORE_BAND_STYLES[band.key];
            const BandIcon = st.Icon;
            const isCurrent = activeBand.key === band.key;
            return (
              <div
                key={band.key}
                className={`rounded-lg border p-3.5 transition ${
                  isCurrent
                    ? `${st.boxCls} ring-1 ring-slate-900/10 dark:ring-white/15`
                    : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${st.textCls}`}>
                    <BandIcon className="h-4 w-4" />
                    <span>{band.label}</span>
                  </span>
                  <span className="font-mono-tabular text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {band.range}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {band.note}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
