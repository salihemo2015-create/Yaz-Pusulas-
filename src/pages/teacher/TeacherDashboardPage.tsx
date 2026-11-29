import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Copy,
  FilePlus2,
  FileSpreadsheet,
  RefreshCw,
  Search,
  ShieldBan,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest } from '../../services/api';
import { formatTurkishDateTime, WRITING_TYPE_LABELS } from '../../shared/validation';
import type { ClassRoom, WeeklyPodiumData, WritingType } from '../../shared/types';
import {
  AlertBanner,
  CountdownTimer,
  EmptyState,
  LoadingState,
  PageHeader,
  StatTile,
} from '../../components/ui/Primitives';
import { WeeklyPodiumSection } from '../../components/evaluation/WeeklyPodiumSection';

interface TeacherDashboardData {
  classes: Array<{ id: string; name: string; gradeLevel: string }>;
  selectedClassId: string | null;
  classBreakdown: Array<{
    classId: string;
    className: string;
    gradeLevel: string;
    studentCount: number;
    activeAssignmentsCount: number;
    submittedCount: number;
    missingCount: number;
    evaluatedCount: number;
    averageScore: number | null;
  }>;
  kpis: {
    totalStudents: number;
    activeAssignmentsCount: number;
    submittedCount: number;
    missingForActiveCount: number;
    waitingEvaluationCount: number;
    evaluatedCount: number;
    averageScore: number | null;
  };
  activeAssignments: Array<{
    id: string;
    classId: string;
    title: string;
    className: string;
    writingType: WritingType;
    deadlineAt: string | null;
  }>;
  recentActivities: Array<{
    id: string;
    action: string;
    entityType: string;
    actorName: string;
    createdAt: string;
  }>;
}

export function TeacherDashboardPage() {
  const { user, systemStatus } = useAuth();
  const [data, setData] = useState<TeacherDashboardData | null>(null);
  const [podium, setPodium] = useState<WeeklyPodiumData | null>(null);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const qs = selectedClassId ? `?classId=${encodeURIComponent(selectedClassId)}` : '';
    Promise.all([
      apiRequest<TeacherDashboardData>(`/api/reports/teacher/dashboard${qs}`),
      apiRequest<{ podium: WeeklyPodiumData | null }>(`/api/reports/weekly-podium${qs}`).catch(() => ({
        podium: null,
      })),
    ])
      .then(([dashRes, podRes]) => {
        setData(dashRes);
        setPodium(podRes.podium);
      })
      .finally(() => setLoading(false));
  }, [selectedClassId]);

  if (loading && !data) return <LoadingState label="Öğretmen paneli yükleniyor..." />;

  const classes = data?.classes ?? [];
  const breakdown = data?.classBreakdown ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Hoş Geldiniz, ${user?.fullName || 'Ahmet Hoca'}`}
        subtitle="Sınıflarınızın haftalık yazı teslimleri, yapay zekâ değerlendirme durumu ve son etkinlikler"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/reports/current-table/pdf${selectedClassId ? `?classId=${encodeURIComponent(selectedClassId)}` : ''}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>Güncel Tablo PDF</span>
            </a>
            <Link
              to="/ogretmen/odevler/yeni"
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <FilePlus2 className="h-4 w-4" />
              <span>Yeni Haftalık Ödev Oluştur</span>
            </Link>
          </div>
        }
      />

      {!systemStatus?.aiDataProcessingApproved && (
        <AlertBanner variant="warning" title="Yapay Zekâ Gizlilik Koruması Etkin">
          <span className="font-mono-tabular">AI_DATA_PROCESSING_APPROVED</span> ayarı şu an kapalı olduğu için gerçek öğrenci yazıları Gemini API’ye gönderilmez.{' '}
          <Link to="/ogretmen/yapay-zeka" className="font-semibold underline">
            Yapay Zekâ Ayarları ve Sentetik Test
          </Link>
        </AlertBanner>
      )}

      {/* Sınıf Ayrımı Filtre Sekmeleri */}
      {classes.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Sınıf Ayrımı:</div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedClassId('')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                selectedClassId === ''
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              Tüm Sınıflar
            </button>
            {classes.map((cls) => (
              <button
                key={cls.id}
                type="button"
                onClick={() => setSelectedClassId(cls.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  selectedClassId === cls.id
                    ? 'bg-slate-900 text-white dark:bg-sky-600'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {cls.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 7 Core Teacher KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Toplam Öğrenci" value={data?.kpis.totalStudents ?? 0} />
        <StatTile label="Aktif Ödev" value={data?.kpis.activeAssignmentsCount ?? 0} />
        <StatTile label="Teslim Edilen Yazı" value={data?.kpis.submittedCount ?? 0} />
        <StatTile label="Teslim Etmeyen (Aktif)" value={data?.kpis.missingForActiveCount ?? 0} />
        <StatTile label="Değerlendirme Bekleyen" value={data?.kpis.waitingEvaluationCount ?? 0} />
        <StatTile label="AI Değerlendirmesi Biten" value={data?.kpis.evaluatedCount ?? 0} />
        <StatTile
          label="Sınıf Başarı Ortalaması"
          value={data?.kpis.averageScore !== null && data?.kpis.averageScore !== undefined ? data.kpis.averageScore : '—'}
          hint="100 puan üzerinden"
        />
      </div>

      {/* Sınıf Bazlı Özet Kartları */}
      {breakdown.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Sınıflara Göre Özet Durum</h2>
            <Link to="/ogretmen/siniflar" className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-400">
              Sınıfları Yönet
            </Link>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {breakdown.map((b) => {
              const isSelected = selectedClassId === b.classId;
              return (
                <button
                  key={b.classId}
                  type="button"
                  onClick={() => setSelectedClassId(isSelected ? '' : b.classId)}
                  className={`rounded-lg border p-3.5 text-left transition ${
                    isSelected
                      ? 'border-sky-500 bg-sky-50/70 dark:border-sky-500 dark:bg-sky-950/30'
                      : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{b.className}</span>
                    <span className="font-mono-tabular text-xs font-semibold text-sky-700 dark:text-sky-400">
                      Ort: {b.averageScore ?? '—'}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                    <span>Öğrenci: {b.studentCount}</span>
                    <span>Aktif Ödev: {b.activeAssignmentsCount}</span>
                    <span>Teslim: {b.submittedCount}</span>
                    <span>Eksik: {b.missingCount}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Aktif Haftalık Ödevler</h2>
            <Link to="/ogretmen/odevler" className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-400">
              Tüm Ödevler
            </Link>
          </div>
          {!data || data.activeAssignments.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">Şu anda yayında olan aktif ödev yok.</p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {data.activeAssignments.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{a.title}</div>
                    <div className="text-xs text-slate-500">
                      {a.className} · {WRITING_TYPE_LABELS[a.writingType]}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <CountdownTimer deadlineAt={a.deadlineAt} serverTimeUtc={systemStatus?.serverTimeUtc} />
                    <Link
                      to={`/ogretmen/odevler/${a.id}/sonuclar`}
                      className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      İncele
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Son Etkinlikler</h2>
            <Link to="/ogretmen/ayarlar" className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-400">
              Denetim Kayıtları
            </Link>
          </div>
          {!data || data.recentActivities.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">Henüz kayıtlı etkinlik yok.</p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {data.recentActivities.map((act) => (
                <div key={act.id} className="py-2.5 text-xs">
                  <div className="font-medium text-slate-800 dark:text-slate-200">
                    {act.actorName} · <span className="font-mono-tabular text-slate-500">{act.action}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">{formatTurkishDateTime(act.createdAt)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Haftanın Birincileri, İkincileri ve Üçüncüleri */}
      <WeeklyPodiumSection
        podium={podium}
        getStudentHref={(entry) => `/ogretmen/ogrenciler/${entry.studentId}`}
      />
    </div>
  );
}

export function ClassManagementPage() {
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ classes: ClassRoom[] }>('/api/classes');
      setClasses(res.classes);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const rotateCode = async (classId: string) => {
    setErr(null);
    const res = await apiRequest<{ joinCode: string; joinCodeActive: boolean }>(
      `/api/classes/${classId}/rotate-code`,
      { method: 'POST' }
    );
    setClasses((prev) =>
      prev.map((c) => (c.id === classId ? { ...c, joinCode: res.joinCode, joinCodeActive: res.joinCodeActive } : c))
    );
    setMsg(`Davet kodu yenilendi: ${res.joinCode}`);
  };

  const toggleCode = async (classId: string) => {
    setErr(null);
    const res = await apiRequest<{ joinCodeActive: boolean }>(`/api/classes/${classId}/toggle-code`, {
      method: 'POST',
    });
    setClasses((prev) => prev.map((c) => (c.id === classId ? { ...c, joinCodeActive: res.joinCodeActive } : c)));
  };

  const toggleRegistrations = async (classRoom: ClassRoom) => {
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{ registrationsPaused: boolean; message?: string }>(
        `/api/classes/${classRoom.id}/toggle-registrations`,
        { method: 'POST' }
      );
      setClasses((prev) =>
        prev.map((c) => (c.id === classRoom.id ? { ...c, registrationsPaused: res.registrationsPaused } : c))
      );
      setMsg(
        res.message ||
          `${classRoom.name} için yeni öğrenci kayıtları ${
            res.registrationsPaused ? 'duraklatıldı' : 'yeniden açıldı'
          }.`
      );
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Kayıt durumu değiştirilemedi.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sınıflar ve Davet Kodları (Sabit 6-A / 6-B / 6-C)"
        subtitle="Sistem güvenliği gereği sınıflar 6. Sınıf düzeyinde 6-A, 6-B ve 6-C olarak sabitlenmiştir; davet kodlarını yönetebilir veya yeni kayıtları duraklatabilirsiniz."
      />

      {msg && <AlertBanner variant="success" onClose={() => setMsg(null)}>{msg}</AlertBanner>}
      {err && <AlertBanner variant="error" onClose={() => setErr(null)}>{err}</AlertBanner>}

      <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
        <strong className="text-slate-900 dark:text-slate-100">Sabit Sınıf Mimarisi:</strong> Platform yalnızca{' '}
        <span className="font-semibold">6-A</span>, <span className="font-semibold">6-B</span> ve{' '}
        <span className="font-semibold">6-C</span> (6. Sınıf) şubelerini destekler. Öğrenciler başka bir sınıf oluşturamaz veya seçemez.
      </div>

      {loading ? (
        <LoadingState label="Sınıflar yükleniyor..." />
      ) : classes.length === 0 ? (
        <EmptyState title="Sınıf bulunamadı" description="Sabit sınıflar otomatik olarak hazırlanmaktadır." />
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {classes.map((c) => (
            <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{c.name}</h2>
                  <p className="text-xs text-slate-500">
                    {c.gradeLevel} · {c.studentCount ?? 0} öğrenci
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1 text-[11px] font-medium">
                  <span className={c.joinCodeActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}>
                    {c.joinCodeActive ? 'Kod Etkin' : 'Kod İptal Edildi'}
                  </span>
                  <span className={c.registrationsPaused ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500'}>
                    {c.registrationsPaused ? 'Kayıtlar Duraklatıldı' : 'Kayıtlar Açık'}
                  </span>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950">
                <div>
                  <div className="text-[11px] text-slate-500">Öğrenci Davet Kodu</div>
                  <div className="font-mono-tabular text-base font-bold text-slate-900 dark:text-slate-50">
                    {c.joinCode}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(c.joinCode);
                    setMsg(`Davet kodu kopyalandı: ${c.joinCode}`);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Kopyala</span>
                </button>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => rotateCode(c.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Kodu Değiştir</span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleCode(c.id)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  {c.joinCodeActive ? 'Kodu İptal Et' : 'Kodu Etkinleştir'}
                </button>
                <button
                  type="button"
                  onClick={() => void toggleRegistrations(c)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                    c.registrationsPaused
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300'
                      : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300'
                  }`}
                >
                  {c.registrationsPaused ? 'Kayıtları Aç' : 'Kayıtları Duraklat'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface StudentRow {
  id: string;
  fullName: string;
  email: string;
  studentNumber?: string | null;
  isActive: boolean;
  classId: string;
  className: string;
  gradeLevel: string;
  totalSubmissions: number;
  averageScore: number | null;
}

export function StudentManagementPage() {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [query, setQuery] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvClassId, setCsvClassId] = useState('');
  const [csvText, setCsvText] = useState('Ad Soyad;E-posta\n');
  const [importResult, setImportResult] = useState<{
    imported: number;
    skipped: number;
    activationTokens: Array<{ fullName: string; email: string; resetToken: string }>;
  } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async (qVal = query, clsVal = classFilter) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (qVal) params.set('q', qVal);
      if (clsVal) params.set('classId', clsVal);
      const [sRes, cRes] = await Promise.all([
        apiRequest<{ students: StudentRow[] }>(`/api/classes/students?${params.toString()}`),
        apiRequest<{ classes: ClassRoom[] }>('/api/classes'),
      ]);
      setStudents(sRes.students);
      setClasses(cRes.classes);
      if (!csvClassId && cRes.classes[0]) setCsvClassId(cRes.classes[0].id);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const toggleStatus = async (student: StudentRow) => {
    await apiRequest(`/api/classes/students/${student.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !student.isActive }),
    });
    setStudents((prev) =>
      prev.map((s) => (s.id === student.id ? { ...s, isActive: !s.isActive } : s))
    );
  };

  const assignClass = async (student: StudentRow, nextClassId: string) => {
    if (!nextClassId || nextClassId === student.classId) return;
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{ ok: boolean; classId: string; className: string }>(
        `/api/classes/students/${student.id}/assign-class`,
        {
          method: 'POST',
          body: JSON.stringify({ classId: nextClassId }),
        }
      );
      setMsg(`${student.fullName} öğrencisi "${res.className}" sınıfına taşındı.`);
      await load(query, classFilter);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Öğrenci sınıfı değiştirilemedi.');
    }
  };

  const handleCsvImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csvClassId) return;
    const res = await apiRequest<typeof importResult>(`/api/classes/${csvClassId}/import-csv`, {
      method: 'POST',
      body: JSON.stringify({ csvText }),
    });
    setImportResult(res);
    await load();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Öğrenci Yönetimi"
        subtitle="Sınıf ayrımı, okul numarası takibi, öğrenci arama, sınıf değiştirme ve CSV içe aktarma"
        action={
          <button
            type="button"
            onClick={() => setCsvOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <Upload className="h-4 w-4" />
            <span>CSV ile Öğrenci İçe Aktar</span>
          </button>
        }
      />

      {msg && <AlertBanner variant="success" onClose={() => setMsg(null)}>{msg}</AlertBanner>}
      {err && <AlertBanner variant="error" onClose={() => setErr(null)}>{err}</AlertBanner>}

      {csvOpen && (
        <form
          onSubmit={handleCsvImport}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">CSV Öğrenci Listesi İçe Aktarma</h2>
            <select
              aria-label="Hedef Sınıf"
              value={csvClassId}
              onChange={(e) => setCsvClassId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <p className="text-xs text-slate-500">Her satıra “Ad Soyad;E-posta” biçiminde öğrenci bilgilerini yapıştırın.</p>
          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white p-3 font-mono-tabular text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white dark:bg-sky-600"
          >
            İçe Aktarmayı Başlat
          </button>

          {importResult && (
            <AlertBanner variant="success">
              {importResult.imported} öğrenci eklendi, {importResult.skipped} satır atlandı. Yeni öğrenciler parola sıfırlama kodu ile giriş şifrelerini kendileri belirleyebilir.
            </AlertBanner>
          )}
        </form>
      )}

      {/* Sınıf Ayrımı Sekmeleri */}
      {classes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => {
              setClassFilter('');
              void load(query, '');
            }}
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
              onClick={() => {
                setClassFilter(c.id);
                void load(query, c.id);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                classFilter === c.id
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {c.name} {c.studentCount !== undefined ? `(${c.studentCount})` : ''}
            </button>
          ))}
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              void load(e.target.value, classFilter);
            }}
            placeholder="Öğrenci adı, e-posta veya okul no ara..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
        <select
          aria-label="Sınıfa göre filtrele"
          value={classFilter}
          onChange={(e) => {
            setClassFilter(e.target.value);
            void load(query, e.target.value);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <option value="">Tüm Sınıflar</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <LoadingState label="Öğrenciler listeleniyor..." />
      ) : students.length === 0 ? (
        <EmptyState title="Kayıtlı öğrenci bulunamadı" description="Davet kodunuzu öğrencilerle paylaşarak sınıfa katılmalarını sağlayabilirsiniz." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Öğrenci</th>
                <th className="px-4 py-3 font-medium">Okul No</th>
                <th className="px-4 py-3 font-medium">Sınıf (Taşı)</th>
                <th className="px-4 py-3 text-right font-medium">Teslim</th>
                <th className="px-4 py-3 text-right font-medium">Ortalama</th>
                <th className="px-4 py-3 font-medium">Durum</th>
                <th className="px-4 py-3 text-right font-medium">İşlemler</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {students.map((st) => (
                <tr key={st.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <Link
                      to={`/ogretmen/ogrenciler/${st.id}`}
                      className="font-medium text-slate-900 hover:text-sky-700 hover:underline dark:text-slate-100 dark:hover:text-sky-400"
                    >
                      {st.fullName}
                    </Link>
                    <div className="text-xs text-slate-500">{st.email}</div>
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-xs text-slate-700 dark:text-slate-300">
                    {st.studentNumber || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={`${st.fullName} sınıfı`}
                      value={st.classId}
                      onChange={(e) => void assignClass(st, e.target.value)}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-xs">{st.totalSubmissions}</td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-xs font-semibold">
                    {st.averageScore ?? '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`text-xs font-medium ${st.isActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                      {st.isActive ? 'Etkin' : 'Askıda'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-3 text-xs font-medium">
                      <Link
                        to={`/ogretmen/ogrenciler/${st.id}`}
                        className="text-sky-700 hover:underline dark:text-sky-400"
                      >
                        Detay
                      </Link>
                      <Link
                        to={`/ogretmen/ogrenci-gelisimi?studentId=${st.id}`}
                        className="text-slate-700 hover:underline dark:text-slate-300"
                      >
                        Gelişim
                      </Link>
                      <a
                        href={`/api/reports/student/${st.id}/pdf`}
                        className="text-slate-700 hover:underline dark:text-slate-300"
                      >
                        PDF
                      </a>
                      <button
                        type="button"
                        onClick={() => toggleStatus(st)}
                        className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 dark:text-slate-400"
                      >
                        {st.isActive ? <ShieldBan className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                        <span>{st.isActive ? 'Askıya Al' : 'Etkinleştir'}</span>
                      </button>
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
