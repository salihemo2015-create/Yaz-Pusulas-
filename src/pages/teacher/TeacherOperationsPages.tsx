import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, FileSpreadsheet, RefreshCw, RotateCcw } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { formatTurkishDateTime } from '../../shared/validation';
import type { Assignment, ClassRoom, CurrentTableReport, EvaluationJob, RankedSubmissionEntry, WritingType } from '../../shared/types';
import {
  AlertBanner,
  EmptyState,
  LoadingState,
  PageHeader,
  StatTile,
} from '../../components/ui/Primitives';
import { ProgressCharts } from '../../components/charts/ProgressCharts';

export function AiEvaluationQueuePage() {
  const [jobs, setJobs] = useState<Array<EvaluationJob & { submissionTitle?: string }>>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ jobs: Array<EvaluationJob & { submissionTitle?: string }> }>(
        '/api/evaluations/jobs'
      );
      setJobs(res.jobs);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const retryJob = async (jobId: string) => {
    await apiRequest(`/api/evaluations/jobs/${jobId}/retry`, { method: 'POST' });
    await load();
  };

  const jobStatusTr: Record<string, string> = {
    queued: 'Kuyrukta bekliyor',
    waiting_consent: 'AI izni bekleniyor',
    processing: 'İşleniyor',
    ocr_running: 'OCR yapılıyor',
    ai_evaluating: 'AI değerlendirmesinde',
    completed: 'Tamamlandı',
    failed: 'Hata oluştu',
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Yapay Zekâ Değerlendirme Kuyruğu"
        subtitle="6 günlük süresi dolan veya değerlendirmeye alınan yazıların sıralı işlenme durumu"
        action={
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Kuyruğu Yenile</span>
          </button>
        }
      />

      {loading ? (
        <LoadingState label="Kuyruk kayıtları yükleniyor..." />
      ) : jobs.length === 0 ? (
        <EmptyState
          title="Kuyrukta bekleyen iş yok"
          description="Ödev teslim süresi dolduğunda veya ödev sonuçları ekranından değerlendirme başlattığınızda işlemler burada görünecektir."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Öğrenci / Yazı</th>
                <th className="px-4 py-3 font-medium">Ödev</th>
                <th className="px-4 py-3 font-medium">Durum</th>
                <th className="px-4 py-3 text-right font-medium">Deneme</th>
                <th className="px-4 py-3 font-medium">Hata / Zaman</th>
                <th className="px-4 py-3 text-right font-medium">İşlem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900 dark:text-slate-100">{j.studentName}</div>
                    <div className="text-xs text-slate-500">{j.submissionTitle}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">{j.assignmentTitle}</td>
                  <td className="px-4 py-3 text-xs font-medium">{jobStatusTr[j.jobStatus] || j.jobStatus}</td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-xs">{j.attempts}</td>
                  <td className="px-4 py-3 text-xs text-rose-600 dark:text-rose-400">
                    {j.lastError || formatTurkishDateTime(j.completedAt || j.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-3 text-xs font-medium">
                      {(j.jobStatus === 'failed' || j.jobStatus === 'waiting_consent') && (
                        <button
                          type="button"
                          onClick={() => retryJob(j.id)}
                          className="inline-flex items-center gap-1 text-sky-700 hover:underline dark:text-sky-400"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Yeniden Dene</span>
                        </button>
                      )}
                      <Link to={`/ogretmen/inceleme/${j.submissionId}`} className="text-slate-700 hover:underline dark:text-slate-300">
                        İncele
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

export function RankingManagementPage() {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [classFilter, setClassFilter] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [rankingData, setRankingData] = useState<{
    rankingVisibleToStudents: boolean;
    showStudentNamesInRanking: boolean;
    rankings: RankedSubmissionEntry[];
  } | null>(null);
  const [overall, setOverall] = useState<
    Array<{
      rank: number;
      studentId: string;
      studentName: string;
      className: string;
      submissionCount: number;
      averageScore: number | null;
      improvementDelta: number;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<{ assignments: Assignment[] }>('/api/assignments'),
      apiRequest<{ leaderboard: typeof overall }>('/api/reports/teacher/overall-leaderboard'),
      apiRequest<{ classes: ClassRoom[] }>('/api/classes'),
    ])
      .then(([aRes, oRes, cRes]) => {
        setAssignments(aRes.assignments);
        setOverall(oRes.leaderboard);
        setClasses(cRes.classes);
        if (aRes.assignments[0]) setSelectedId(aRes.assignments[0].id);
      })
      .finally(() => setLoading(false));
  }, []);

  const filteredAssignments = classFilter
    ? assignments.filter((a) => a.classId === classFilter)
    : assignments;

  const selectedClassName = classes.find((c) => c.id === classFilter)?.name || '';
  const filteredOverall = classFilter
    ? overall.filter((o) => o.className === selectedClassName)
    : overall;

  useEffect(() => {
    if (filteredAssignments.length > 0 && !filteredAssignments.some((a) => a.id === selectedId)) {
      setSelectedId(filteredAssignments[0].id);
    } else if (filteredAssignments.length === 0 && selectedId) {
      setSelectedId('');
      setRankingData(null);
    }
  }, [classFilter, assignments]);

  const loadRanking = async (aid: string) => {
    if (!aid) return;
    const res = await apiRequest<typeof rankingData>(`/api/reports/rankings/${aid}`);
    setRankingData(res);
  };

  useEffect(() => {
    void loadRanking(selectedId);
  }, [selectedId]);

  const updateVisibility = async (visible: boolean, showNames: boolean) => {
    if (!selectedId) return;
    await apiRequest(`/api/assignments/${selectedId}/ranking-settings`, {
      method: 'PATCH',
      body: JSON.stringify({
        rankingVisibleToStudents: visible,
        showStudentNamesInRanking: showNames,
      }),
    });
    setMsg('Sıralama görünürlük ayarları güncellendi.');
    await loadRanking(selectedId);
  };

  if (loading) return <LoadingState label="Sıralamalar hazırlanıyor..." />;

  const mostImproved = filteredOverall.slice().sort((a, b) => b.improvementDelta - a.improvementDelta)[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sınıf Sıralaması Yönetimi"
        subtitle="Haftalık sıralamayı onaylayın, öğrenci görünürlüğünü ve isim gizliliğini yönetin"
      />

      {msg && <AlertBanner variant="success" onClose={() => setMsg(null)}>{msg}</AlertBanner>}

      {classes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setClassFilter('')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              classFilter === ''
                ? 'bg-slate-900 text-white dark:bg-sky-600'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            Tüm Sınıflar
          </button>
          {classes.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setClassFilter(c.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                classFilter === c.id
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile label="Genel Lider" value={filteredOverall[0]?.studentName || '—'} hint={filteredOverall[0]?.averageScore ? `Ort: ${filteredOverall[0].averageScore}` : ''} />
        <StatTile
          label="En Fazla Gelişim Gösteren"
          value={mostImproved && mostImproved.improvementDelta > 0 ? mostImproved.studentName : '—'}
          hint={mostImproved && mostImproved.improvementDelta > 0 ? `+${mostImproved.improvementDelta} puan artış` : 'Birden fazla hafta gerekli'}
        />
        <StatTile label="Değerlendirilen Öğrenci" value={filteredOverall.length} />
      </div>

      {/* Weekly Ranking */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <select
            aria-label="Ödev seçin"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            {filteredAssignments.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title} ({a.className})
              </option>
            ))}
          </select>

          {rankingData && (
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={rankingData.rankingVisibleToStudents}
                  onChange={(e) => updateVisibility(e.target.checked, rankingData.showStudentNamesInRanking)}
                />
                <span>Sıralamayı Öğrencilere Aç</span>
              </label>
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={rankingData.showStudentNamesInRanking}
                  onChange={(e) => updateVisibility(rankingData.rankingVisibleToStudents, e.target.checked)}
                />
                <span>Açık Sıralamada Tam İsimleri Göster</span>
              </label>
            </div>
          )}
        </div>

        {rankingData && rankingData.rankings.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Sıra</th>
                  <th className="py-2.5 pr-4 font-medium">Öğrenci</th>
                  <th className="py-2.5 pr-4 font-medium">Yazı Başlığı</th>
                  <th className="py-2.5 pr-4 text-right font-medium">AI</th>
                  <th className="py-2.5 pr-4 text-right font-medium">Öğretmen</th>
                  <th className="py-2.5 text-right font-medium">Nihai</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rankingData.rankings.map((r) => (
                  <tr key={r.submissionId}>
                    <td className="py-2.5 pr-4 font-mono-tabular font-semibold">{r.rank}.</td>
                    <td className="py-2.5 pr-4 font-medium">
                      <Link
                        to={`/ogretmen/ogrenciler/${r.studentId}`}
                        className="text-slate-900 hover:text-sky-700 hover:underline dark:text-slate-100 dark:hover:text-sky-400"
                      >
                        {r.displayName}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-400">{r.title}</td>
                    <td className="py-2.5 pr-4 text-right font-mono-tabular text-xs">{r.aiScore ?? '—'}</td>
                    <td className="py-2.5 pr-4 text-right font-mono-tabular text-xs">{r.teacherScore ?? '—'}</td>
                    <td className="py-2.5 text-right font-mono-tabular font-semibold">{r.finalScore}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-4 text-sm text-slate-500">Bu ödev için henüz sıralanmış çalışma bulunmuyor.</p>
        )}
      </div>
    </div>
  );
}

export function StudentProgressTeacherPage() {
  const [params] = useSearchParams();
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [classFilter, setClassFilter] = useState('');
  const [students, setStudents] = useState<
    Array<{ id: string; fullName: string; classId: string; className: string; studentNumber?: string | null }>
  >([]);
  const [selectedStudentId, setSelectedStudentId] = useState(params.get('studentId') || '');
  const [analytics, setAnalytics] = useState<{
    student: { fullName: string; className: string | null };
    stats: {
      totalAssigned: number;
      completedCount: number;
      submissionRate: number;
      averageScore: number | null;
    };
    history: Array<{
      assignmentTitle: string;
      writingType: WritingType;
      submissionId: string;
      finalScore: number | null;
      wordCount: number;
      thinkingMethodsUsedCount: number;
    }>;
  } | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<{ students: typeof students }>('/api/classes/students'),
      apiRequest<{ classes: ClassRoom[] }>('/api/classes'),
    ]).then(([sRes, cRes]) => {
      setStudents(sRes.students);
      setClasses(cRes.classes);
      if (!selectedStudentId && sRes.students[0]) {
        setSelectedStudentId(sRes.students[0].id);
      }
    });
  }, []);

  const visibleStudents = classFilter
    ? students.filter((s) => s.classId === classFilter)
    : students;

  useEffect(() => {
    if (visibleStudents.length > 0 && !visibleStudents.some((s) => s.id === selectedStudentId)) {
      setSelectedStudentId(visibleStudents[0].id);
    }
  }, [classFilter, students]);

  useEffect(() => {
    if (!selectedStudentId) return;
    apiRequest<typeof analytics>(`/api/reports/student/analytics?studentId=${encodeURIComponent(selectedStudentId)}`).then(
      setAnalytics
    );
  }, [selectedStudentId]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Öğrenci Bazlı Gelişim Analizi"
        subtitle="Her öğrencinin haftalık puan grafiği, teslim oranı ve kelime gelişimi"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {classes.length > 0 && (
              <select
                aria-label="Sınıf seçin"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="">Tüm Sınıflar</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Öğrenci seçin"
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {visibleStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} {s.studentNumber ? `(${s.studentNumber})` : ''} · {s.className}
                </option>
              ))}
            </select>
            {selectedStudentId && (
              <a
                href={`/api/reports/student/${selectedStudentId}/pdf`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white dark:bg-sky-600"
              >
                <Download className="h-3.5 w-3.5" />
                <span>PDF Rapor</span>
              </a>
            )}
          </div>
        }
      />

      {analytics ? (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <StatTile label="Öğrenci" value={analytics.student.fullName} hint={analytics.student.className || ''} />
            <StatTile label="Ortalama Puan" value={analytics.stats.averageScore ?? '—'} />
            <StatTile label="Tamamlanan" value={analytics.stats.completedCount} />
            <StatTile label="Teslim Oranı" value={`%${analytics.stats.submissionRate}`} />
          </div>
          <ProgressCharts data={analytics.history} />
        </>
      ) : (
        <EmptyState title="Öğrenci seçin" description="Gelişim verisini görüntülemek için yukarıdan bir öğrenci seçin." />
      )}
    </div>
  );
}

export function ReportsPage() {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [classFilter, setClassFilter] = useState('');
  const [students, setStudents] = useState<
    Array<{ id: string; fullName: string; classId: string; className: string; studentNumber?: string | null }>
  >([]);
  const [currentTable, setCurrentTable] = useState<CurrentTableReport | null>(null);
  const [refreshingTable, setRefreshingTable] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadCurrentTable = async (clsId: string) => {
    setRefreshingTable(true);
    try {
      const qs = clsId ? `?classId=${encodeURIComponent(clsId)}` : '';
      const res = await apiRequest<{ report: CurrentTableReport }>(`/api/reports/current-table${qs}`);
      setCurrentTable(res.report);
    } finally {
      setRefreshingTable(false);
    }
  };

  useEffect(() => {
    Promise.all([
      apiRequest<{ assignments: Assignment[] }>('/api/assignments'),
      apiRequest<{ students: typeof students }>('/api/classes/students'),
      apiRequest<{ classes: ClassRoom[] }>('/api/classes'),
      apiRequest<{ report: CurrentTableReport }>('/api/reports/current-table').catch(() => ({ report: null })),
    ])
      .then(([aRes, sRes, cRes, tRes]) => {
        setAssignments(aRes.assignments);
        setStudents(sRes.students);
        setClasses(cRes.classes);
        setCurrentTable(tRes.report);
      })
      .finally(() => setLoading(false));
  }, []);

  const handleClassFilterChange = (nextClassId: string) => {
    setClassFilter(nextClassId);
    void loadCurrentTable(nextClassId);
  };

  if (loading) return <LoadingState label="Rapor listesi yükleniyor..." />;

  const visibleAssignments = classFilter
    ? assignments.filter((a) => a.classId === classFilter)
    : assignments;
  const visibleStudents = classFilter
    ? students.filter((s) => s.classId === classFilter)
    : students;
  const pdfQuery = classFilter ? `?classId=${encodeURIComponent(classFilter)}` : '';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Raporlar ve Dışa Aktarım (PDF / CSV)"
        subtitle="Güncel öğrenci-ödev sonuç tablosu (ödev süresi bittiğinde otomatik yenilenir), PDF ve CSV çıktıları"
        action={
          <a
            href={`/api/reports/current-table/pdf${pdfQuery}`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>Güncel Tablo PDF İndir</span>
          </a>
        }
      />

      {classes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => handleClassFilterChange('')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              classFilter === ''
                ? 'bg-slate-900 text-white dark:bg-sky-600'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            Tüm Sınıflar
          </button>
          {classes.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => handleClassFilterChange(c.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                classFilter === c.id
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}

      {/* Live Tabular Preview & Auto-Refreshed PDF Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Güncel Öğrenci ve Ödev Sonuç Tablosu ({currentTable?.classFilterName || 'Tüm Sınıflar'})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Son Yenileme Tarihi:{' '}
              <strong>{currentTable ? formatTurkishDateTime(currentTable.lastRefreshedAt) : '—'}</strong> ·
              Her ödev süresi dolduğunda veya öğrenci girişinde otomatik güncellenir.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={refreshingTable}
              onClick={() => void loadCurrentTable(classFilter)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingTable ? 'animate-spin' : ''}`} />
              <span>Tabloyu Yenile</span>
            </button>
            <a
              href={`/api/reports/current-table/pdf${pdfQuery}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Tablo PDF İndir</span>
            </a>
          </div>
        </div>

        {currentTable && (
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            <StatTile label="Toplam Satır" value={currentTable.totalRows} />
            <StatTile label="Teslim Edilen" value={currentTable.submittedCount} />
            <StatTile label="Puanlanan" value={currentTable.evaluatedCount} />
            <StatTile label="Genel Ortalama" value={currentTable.averageScore ?? '—'} />
          </div>
        )}

        {currentTable && currentTable.rows.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Sıra</th>
                  <th className="px-3 py-2.5 font-medium">Öğrenci</th>
                  <th className="px-3 py-2.5 font-medium">Okul No</th>
                  <th className="px-3 py-2.5 font-medium">Sınıf</th>
                  <th className="px-3 py-2.5 font-medium">Ödev</th>
                  <th className="px-3 py-2.5 font-medium">Yazı Başlığı</th>
                  <th className="px-3 py-2.5 text-right font-medium">Kelime</th>
                  <th className="px-3 py-2.5 font-medium">Durum</th>
                  <th className="px-3 py-2.5 text-right font-medium">AI</th>
                  <th className="px-3 py-2.5 text-right font-medium">Öğretmen</th>
                  <th className="px-3 py-2.5 text-right font-medium">Nihai</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {currentTable.rows.slice(0, 25).map((r, idx) => (
                  <tr key={`${r.studentId}-${r.assignmentId}-${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2 font-mono-tabular font-semibold">{r.rank ? `${r.rank}.` : '—'}</td>
                    <td className="px-3 py-2 font-medium">
                      <Link
                        to={`/ogretmen/ogrenciler/${r.studentId}`}
                        className="text-slate-900 hover:text-sky-700 hover:underline dark:text-slate-100 dark:hover:text-sky-400"
                      >
                        {r.studentName}
                      </Link>
                    </td>
                    <td className="px-3 py-2 font-mono-tabular text-slate-500">{r.studentNumber || '—'}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{r.className}</td>
                    <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{r.assignmentTitle}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{r.submissionTitle}</td>
                    <td className="px-3 py-2 text-right font-mono-tabular">{r.wordCount}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{r.submissionStatusLabel}</td>
                    <td className="px-3 py-2 text-right font-mono-tabular">{r.aiScore ?? '—'}</td>
                    <td className="px-3 py-2 text-right font-mono-tabular">{r.teacherScore ?? '—'}</td>
                    <td className="px-3 py-2 text-right font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                      {r.finalScore ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {currentTable.rows.length > 25 && (
              <p className="mt-2 text-[11px] text-slate-500">
                Önizlemede ilk 25 satır gösterilmektedir; tamamı ({currentTable.rows.length} satır) PDF dosyasında yer alır.
              </p>
            )}
          </div>
        ) : (
          <p className="mt-4 text-xs text-slate-500">Henüz görüntülenecek tablo satırı bulunmuyor.</p>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Haftalık Ödev Raporları</h2>
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {visibleAssignments.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <div className="font-medium text-slate-900 dark:text-slate-100">{a.title}</div>
                  <div className="text-xs text-slate-500">{a.className}</div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <a
                    href={`/api/reports/assignment/${a.id}/pdf`}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>PDF</span>
                  </a>
                  <a
                    href={`/api/reports/assignment/${a.id}/csv`}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>CSV</span>
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Öğrenci Gelişim Raporları</h2>
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {visibleStudents.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <Link
                    to={`/ogretmen/ogrenciler/${s.id}`}
                    className="font-medium text-slate-900 hover:text-sky-700 hover:underline dark:text-slate-100 dark:hover:text-sky-400"
                  >
                    {s.fullName}
                  </Link>
                  <div className="text-xs text-slate-500">
                    {s.className} {s.studentNumber ? `· Okul No: ${s.studentNumber}` : ''}
                  </div>
                </div>
                <a
                  href={`/api/reports/student/${s.id}/pdf`}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>PDF İndir</span>
                </a>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
