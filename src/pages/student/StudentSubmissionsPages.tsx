import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Download } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { formatTurkishDateTime, WRITING_TYPE_LABELS } from '../../shared/validation';
import type { Assignment, RankedSubmissionEntry, Submission, WeeklyPodiumData, WritingType } from '../../shared/types';
import {
  EmptyState,
  LoadingState,
  PageHeader,
  StatTile,
  StatusIndicator,
} from '../../components/ui/Primitives';
import { useAuth } from '../../contexts/AuthContext';
import { EvaluationBreakdown } from '../../components/evaluation/EvaluationBreakdown';
import { WeeklyPodiumSection } from '../../components/evaluation/WeeklyPodiumSection';
import { ProgressCharts } from '../../components/charts/ProgressCharts';

interface MySubmissionItem extends Submission {
  assignmentTitle: string;
  writingType: WritingType;
  deadlineAt: string | null;
}

interface AnalyticsData {
  stats: {
    totalAssigned: number;
    completedCount: number;
    pendingCount: number;
    submissionRate: number;
    averageScore: number | null;
  };
  history: Array<{
    assignmentId: string;
    assignmentTitle: string;
    writingType: WritingType;
    submissionId: string;
    submissionTitle: string;
    plainText: string;
    wordCount: number;
    paragraphCount: number;
    submissionStatus: string;
    submittedAt: string | null;
    aiScore: number | null;
    teacherScore: number | null;
    finalScore: number | null;
    comment: string;
    strengths: string[];
    improvements: string[];
    thinkingMethodsUsedCount: number;
    rank: number | null;
  }>;
}

export function MySubmissionsPage() {
  const [items, setItems] = useState<MySubmissionItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ submissions: MySubmissionItem[] }>('/api/submissions/mine')
      .then((res) => setItems(res.submissions))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Teslimlerim"
        subtitle="Taslak aşamasındaki ve teslim ettiğiniz tüm haftalık yazılarınız"
      />

      {loading ? (
        <LoadingState label="Teslimler yükleniyor..." />
      ) : items.length === 0 ? (
        <EmptyState
          title="Henüz tesliminiz bulunmuyor"
          description="Haftalık ödevler sayfasından aktif konuyu seçerek A4 editörde yazmaya başlayabilirsiniz."
          action={
            <Link to="/ogrenci/odevler" className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white dark:bg-sky-600">
              Haftalık Ödevlere Git
            </Link>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Ödev / Başlık</th>
                <th className="px-4 py-3 font-medium">Tür</th>
                <th className="px-4 py-3 text-right font-medium">Kelime</th>
                <th className="px-4 py-3 font-medium">Durum</th>
                <th className="px-4 py-3 font-medium">Güncelleme</th>
                <th className="px-4 py-3 text-right font-medium">İşlem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {items.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {item.title || 'Başlıksız Taslak'}
                    </div>
                    <div className="text-xs text-slate-500">{item.assignmentTitle}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                    {WRITING_TYPE_LABELS[item.writingType]}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-xs font-semibold">
                    {item.wordCount}
                  </td>
                  <td className="px-4 py-3">
                    <StatusIndicator status={item.submissionStatus} />
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {formatTurkishDateTime(item.updatedAt)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-3 text-xs font-medium">
                      {!item.lockedAt && (
                        <Link
                          to={`/ogrenci/yaz/${item.assignmentId}`}
                          className="text-sky-700 hover:underline dark:text-sky-400"
                        >
                          Düzenle
                        </Link>
                      )}
                      <Link
                        to={`/ogrenci/teslim/${item.id}`}
                        className="text-slate-700 hover:underline dark:text-slate-300"
                      >
                        Detay
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function MyResultsPage() {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [rankingData, setRankingData] = useState<{
    assignmentTitle: string;
    rankingVisibleToStudents: boolean;
    showStudentNamesInRanking: boolean;
    rankings: RankedSubmissionEntry[];
  } | null>(null);
  const [rankingError, setRankingError] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [podium, setPodium] = useState<WeeklyPodiumData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiRequest<{ assignments: Assignment[] }>('/api/assignments'),
      apiRequest<AnalyticsData>('/api/reports/student/analytics'),
      apiRequest<{ podium: WeeklyPodiumData | null }>('/api/reports/weekly-podium').catch(() => ({ podium: null })),
    ])
      .then(([aRes, anRes, podRes]) => {
        setAssignments(aRes.assignments);
        setAnalytics(anRes);
        setPodium(podRes.podium);
        const firstVisible = aRes.assignments.find((a) => a.rankingVisibleToStudents) || aRes.assignments[0];
        if (firstVisible) setSelectedId(firstVisible.id);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    setRankingError(null);
    apiRequest<typeof rankingData>(`/api/reports/rankings/${selectedId}`)
      .then((res) => setRankingData(res))
      .catch((err) => {
        setRankingData(null);
        setRankingError(err instanceof Error ? err.message : 'Sıralama henüz açık değil.');
      });
  }, [selectedId]);

  if (loading) return <LoadingState label="Sonuçlarınız yükleniyor..." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sonuçlarım ve Sınıf Sıralaması"
        subtitle="Öğretmeninizin onaylayıp yayımladığı puanlar ve sınıf sıralamaları"
      />

      {/* Individual Results */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Yayımlanan Puanlarım</h2>
        {!analytics || analytics.history.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">Henüz değerlendirilmiş çalışmanız bulunmuyor.</p>
        ) : (
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {analytics.history.map((h) => (
              <div key={h.submissionId} className="flex flex-wrap items-center justify-between gap-4 py-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{h.assignmentTitle}</div>
                  <div className="text-xs text-slate-500">
                    {h.submissionTitle || 'Başlıksız'} · {h.wordCount} kelime
                    {h.rank ? ` · Sınıf Sırası: ${h.rank}.` : ''}
                  </div>
                  {h.comment && <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">“{h.comment}”</p>}
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="font-mono-tabular text-lg font-bold text-slate-900 dark:text-slate-50">
                      {h.finalScore !== null ? `${h.finalScore} / 100` : 'Beklemede'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {h.teacherScore !== null
                        ? 'Öğretmen Puanı'
                        : h.aiScore !== null
                          ? 'Değerlendirme Puanı'
                          : 'Öğretmen değerlendirmesi bekleniyor'}
                    </div>
                  </div>
                  <Link
                    to={`/ogrenci/teslim/${h.submissionId}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
                  >
                    <span>Ayrıntı</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Class Ranking */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Haftalık Sınıf Sıralaması</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Eşit puanlarda eşit sıra uygulanır. Öğrenci isimleri öğretmeniniz açmadıkça gizlenir.
            </p>
          </div>
          <select
            aria-label="Sıralama için ödev seçin"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            {assignments.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}
              </option>
            ))}
          </select>
        </div>

        {rankingError ? (
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">{rankingError}</p>
        ) : rankingData && rankingData.rankings.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Sıra</th>
                  <th className="py-2.5 pr-4 font-medium">Öğrenci</th>
                  <th className="py-2.5 pr-4 font-medium">Yazı Başlığı</th>
                  <th className="py-2.5 text-right font-medium">Nihai Puan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rankingData.rankings.map((r) => (
                  <tr
                    key={r.submissionId}
                    className={r.isCurrentUser ? 'bg-sky-50/60 font-medium dark:bg-sky-950/30' : ''}
                  >
                    <td className="py-2.5 pr-4 font-mono-tabular font-semibold">{r.rank}.</td>
                    <td className="py-2.5 pr-4">
                      {r.displayName} {r.isCurrentUser && <span className="text-xs text-sky-700 dark:text-sky-400">(Siz)</span>}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-400">{r.title}</td>
                    <td className="py-2.5 text-right font-mono-tabular font-semibold">{r.finalScore}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-4 text-sm text-slate-500">Bu ödev için henüz sıralama oluşturulmadı.</p>
        )}
      </div>

      {/* Haftanın Birincileri, İkincileri ve Üçüncüleri */}
      <WeeklyPodiumSection podium={podium} />
    </div>
  );
}

export function MyProgressPage() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<AnalyticsData>('/api/reports/student/analytics')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState label="Gelişim analiziniz hesaplanıyor..." />;
  if (!data) return <EmptyState title="Veri bulunamadı" description="Gelişim verisi alınamadı." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Gelişim Analizim"
        subtitle="Haftalık puan, kelime sayısı, teslim oranı ve düşünceyi geliştirme yollarındaki ilerlemeniz"
        action={
          <a
            href="/api/reports/student/me/pdf"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <Download className="h-4 w-4" />
            <span>PDF Raporu İndir</span>
          </a>
        }
      />

      <div className="grid gap-4 sm:grid-cols-4">
        <StatTile label="Ortalama Puan" value={data.stats.averageScore ?? '—'} />
        <StatTile label="Teslim Oranı" value={`%${data.stats.submissionRate}`} />
        <StatTile label="Tamamlanan" value={data.stats.completedCount} />
        <StatTile label="Bekleyen" value={data.stats.pendingCount} />
      </div>

      <ProgressCharts data={data.history} />
    </div>
  );
}

export function MyHistoryPage() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [leftId, setLeftId] = useState<string>('');
  const [rightId, setRightId] = useState<string>('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<AnalyticsData>('/api/reports/student/analytics')
      .then((res) => {
        setData(res);
        if (res.history.length >= 1) setLeftId(res.history[0].submissionId);
        if (res.history.length >= 2) setRightId(res.history[res.history.length - 1].submissionId);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState label="Yazı geçmişi yükleniyor..." />;
  if (!data || data.history.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Yazı Geçmişim ve Karşılaştırma" subtitle="Geçmiş haftalardaki yazılarınızı yan yana karşılaştırın" />
        <EmptyState title="Henüz geçmiş çalışmanız yok" description="Yazı teslim ettikçe geçmişiniz burada birikecektir." />
      </div>
    );
  }

  const leftItem = data.history.find((h) => h.submissionId === leftId);
  const rightItem = data.history.find((h) => h.submissionId === rightId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Yazı Geçmişim ve Karşılaştırma"
        subtitle="İki farklı haftadaki çalışmanızı kelime sayısı, puan ve anlatım açısından yan yana inceleyin"
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {[
          { label: '1. Karşılaştırma Yazısı', selected: leftId, setSelected: setLeftId, item: leftItem },
          { label: '2. Karşılaştırma Yazısı', selected: rightId, setSelected: setRightId, item: rightItem },
        ].map((pane, idx) => (
          <div
            key={idx}
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">{pane.label}</label>
            <select
              value={pane.selected}
              onChange={(e) => pane.setSelected(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">Seçiniz...</option>
              {data.history.map((h) => (
                <option key={h.submissionId} value={h.submissionId}>
                  {h.assignmentTitle} — {h.submissionTitle || 'Başlıksız'}
                </option>
              ))}
            </select>

            {pane.item && (
              <div className="mt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                  <span>{WRITING_TYPE_LABELS[pane.item.writingType]} · {pane.item.wordCount} kelime</span>
                  <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                    Puan: {pane.item.finalScore ?? '—'}
                  </span>
                </div>
                <h3 className="font-editorial text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {pane.item.submissionTitle || 'Başlıksız'}
                </h3>
                <p className="max-h-72 overflow-y-auto whitespace-pre-line text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {pane.item.plainText || 'Metin içeriği bulunmuyor.'}
                </p>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function SubmissionDetailsPage() {
  const { submissionId } = useParams<{ submissionId: string }>();
  const { user } = useAuth();
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!submissionId) return;
    apiRequest<{ submission: Submission }>(`/api/submissions/${submissionId}`)
      .then((res) => setSubmission(res.submission))
      .catch((err) => setError(err instanceof Error ? err.message : 'Teslim detayı yüklenemedi.'))
      .finally(() => setLoading(false));
  }, [submissionId]);

  if (loading) return <LoadingState label="Yazı detayı yükleniyor..." />;
  if (error || !submission) {
    return <EmptyState title="Teslim bulunamadı" description={error || 'Erişim yetkiniz yok.'} />;
  }

  const isTeacher = user?.role === 'teacher' || user?.role === 'admin';

  return (
    <div className="space-y-6">
      <PageHeader
        title={submission.title || 'Başlıksız Çalışma'}
        subtitle={`${submission.wordCount} kelime · ${submission.paragraphCount} paragraf · Teslim: ${formatTurkishDateTime(submission.submittedAt)}${
          submission.versionNumber && submission.versionNumber > 1 ? ` · Sürüm ${submission.versionNumber}` : ''
        }`}
        action={<StatusIndicator status={submission.submissionStatus} />}
      />

      {submission.formattingNotes.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <strong>Biçim ve Doğrulama Notları:</strong>
          <ul className="mt-1 list-disc pl-4">
            {submission.formattingNotes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Teslim Edilen Çalışma</h2>
        <div className="mt-4 whitespace-pre-line font-editorial text-base leading-relaxed text-slate-800 dark:text-slate-200">
          {submission.plainText
            ? submission.plainText
            : submission.files && submission.files.length > 0
              ? 'El yazısı fotoğrafı olarak teslim edildi.'
              : 'Henüz metin eklenmemiş.'}
        </div>
      </div>

      {submission.files && submission.files.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {submission.files.map((f) => (
            <div key={f.id} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                {f.pageNumber}. Sayfa Fotoğrafı (Özel İmzalı Bağlantı)
              </div>
              {f.signedUrl && <img src={f.signedUrl} alt={`${f.pageNumber}. sayfa`} className="w-full rounded-lg object-contain" />}
            </div>
          ))}
        </div>
      )}

      {isTeacher || submission.evaluation ? (
        <EvaluationBreakdown evaluation={submission.evaluation} teacherFeedback={submission.teacherFeedback} />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Değerlendirme Durumu
          </h3>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            Çalışmanız güvenle teslim alınmıştır. Puanınız ve ayrıntılı geri bildirimleriniz öğretmeniniz sonuçları yayımladığında burada ve Sonuçlarım sayfasında görüntülenecektir.
          </p>
        </div>
      )}
    </div>
  );
}
