import React from 'react';
import { Link } from 'react-router-dom';
import { Award, Medal, Trophy } from 'lucide-react';
import type { RankedSubmissionEntry, WeeklyPodiumData } from '../../shared/types';
import { WRITING_TYPE_LABELS } from '../../shared/validation';

const PODIUM_TIERS = [
  {
    rank: 1 as const,
    label: 'Haftanın Birincileri',
    badge: '1. Sıra',
    Icon: Trophy,
    accent: 'text-amber-700 dark:text-amber-400',
    cardBorder: 'border-amber-200 bg-amber-50/50 dark:border-amber-900/50 dark:bg-amber-950/20',
  },
  {
    rank: 2 as const,
    label: 'Haftanın İkincileri',
    badge: '2. Sıra',
    Icon: Medal,
    accent: 'text-slate-700 dark:text-slate-300',
    cardBorder: 'border-slate-200 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-800/40',
  },
  {
    rank: 3 as const,
    label: 'Haftanın Üçüncüleri',
    badge: '3. Sıra',
    Icon: Award,
    accent: 'text-sky-700 dark:text-sky-400',
    cardBorder: 'border-sky-200 bg-sky-50/50 dark:border-sky-900/50 dark:bg-sky-950/20',
  },
];

function PodiumColumn({
  tier,
  entries,
  getStudentHref,
}: {
  tier: (typeof PODIUM_TIERS)[number];
  entries: RankedSubmissionEntry[];
  getStudentHref?: (entry: RankedSubmissionEntry) => string | null;
}) {
  const Icon = tier.Icon;
  return (
    <div className={`rounded-xl border p-4 ${tier.cardBorder}`}>
      <div className="flex items-center justify-between gap-2">
        <div className={`inline-flex items-center gap-1.5 text-xs font-semibold ${tier.accent}`}>
          <Icon className="h-4 w-4 shrink-0" />
          <span>{tier.label}</span>
        </div>
        <span className="font-mono-tabular text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          {tier.badge}
        </span>
      </div>

      {entries.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Henüz bu sırada öğrenci yok.</p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {entries.map((entry) => (
            <li
              key={entry.submissionId}
              className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {(() => {
                    const href = getStudentHref ? getStudentHref(entry) : null;
                    return href ? (
                      <Link to={href} className="hover:text-sky-700 hover:underline dark:hover:text-sky-400">
                        {entry.displayName}
                      </Link>
                    ) : (
                      entry.displayName
                    );
                  })()}
                  {entry.isCurrentUser && (
                    <span className="ml-1.5 text-xs font-medium text-sky-700 dark:text-sky-400">(Siz)</span>
                  )}
                </div>
                <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                  “{entry.title || 'Başlıksız'}”
                </div>
              </div>
              <div className="shrink-0 text-right font-mono-tabular">
                <div className="text-sm font-bold text-slate-900 dark:text-slate-50">
                  {entry.finalScore}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">/ 100</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function WeeklyPodiumSection({
  podium,
  loading = false,
  isDemoPreview = false,
  getStudentHref,
}: {
  podium: WeeklyPodiumData | null;
  loading?: boolean;
  isDemoPreview?: boolean;
  getStudentHref?: (entry: RankedSubmissionEntry) => string | null;
}) {
  return (
    <section
      aria-label="Haftanın Birincileri, İkincileri ve Üçüncüleri"
      className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div>
          <h2 className="font-editorial text-xl font-semibold text-slate-900 dark:text-slate-50">
            Haftanın Birincileri, İkincileri ve Üçüncüleri
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {podium
              ? `${podium.className ? `${podium.className} · ` : ''}${podium.assignmentTitle} (${WRITING_TYPE_LABELS[podium.writingType]})${
                  isDemoPreview ? ' · Örnek Görünüm' : ''
                }`
              : 'Öğretmen tarafından değerlendirilip onaylanan haftalık yazıların ilk 3 derecesi burada listelenir.'}
          </p>
        </div>

        {podium && !podium.showStudentNames && (
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Öğretmen ayarına göre öğrenci adları anonim gösterilmektedir
          </span>
        )}
      </div>

      {loading ? (
        <div className="py-6 text-xs text-slate-500 dark:text-slate-400">
          Haftanın dereceleri yükleniyor...
        </div>
      ) : !podium ? (
        <div className="py-6 text-sm text-slate-500 dark:text-slate-400">
          Henüz haftanın birincileri, ikincileri ve üçüncüleri için onaylanmış puan bulunmuyor.
        </div>
      ) : (
        <div className="mt-5 grid gap-4 md:grid-cols-3">
          <PodiumColumn tier={PODIUM_TIERS[0]} entries={podium.firsts} getStudentHref={getStudentHref} />
          <PodiumColumn tier={PODIUM_TIERS[1]} entries={podium.seconds} getStudentHref={getStudentHref} />
          <PodiumColumn tier={PODIUM_TIERS[2]} entries={podium.thirds} getStudentHref={getStudentHref} />
        </div>
      )}
    </section>
  );
}
