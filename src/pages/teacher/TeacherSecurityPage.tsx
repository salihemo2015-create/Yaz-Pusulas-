import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Lock,
  Megaphone,
  PauseCircle,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  UserX,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { formatTurkishDateTime } from '../../shared/validation';
import type { ActivityLogEntry, Assignment, ClassRoom } from '../../shared/types';
import { AlertBanner, LoadingState, PageHeader } from '../../components/ui/Primitives';

interface StudentOption {
  id: string;
  fullName: string;
  studentNumber?: string | null;
  className: string;
  isActive: boolean;
}

export function TeacherSecurityPage() {
  const [logCategory, setLogCategory] = useState<'security' | 'all'>('security');
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Emergency Form States
  const [studentId, setStudentId] = useState('');
  const [studentTargetActive, setStudentTargetActive] = useState(false);
  const [studentReason, setStudentReason] = useState('');

  const [assignmentId, setAssignmentId] = useState('');
  const [assignmentLock, setAssignmentLock] = useState(true);
  const [assignmentReason, setAssignmentReason] = useState('');

  const [withdrawSubId, setWithdrawSubId] = useState('');
  const [withdrawReason, setWithdrawReason] = useState('');

  const [reopenSubId, setReopenSubId] = useState('');
  const [reopenHours, setReopenHours] = useState(24);
  const [reopenReason, setReopenReason] = useState('');

  const [announceClass, setAnnounceClass] = useState<'all' | '6-A' | '6-B' | '6-C'>('all');
  const [announceTitle, setAnnounceTitle] = useState('');
  const [announceMsg, setAnnounceMsg] = useState('');

  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadData = async (cat = logCategory) => {
    setLoading(true);
    try {
      const [logsRes, clsRes, stuRes, asgRes] = await Promise.all([
        apiRequest<{ logs: ActivityLogEntry[] }>(`/api/system/activity-logs?category=${cat}`),
        apiRequest<{ classes: ClassRoom[] }>('/api/classes'),
        apiRequest<{ students: StudentOption[] }>('/api/classes/students'),
        apiRequest<{ assignments: Assignment[] }>('/api/assignments'),
      ]);
      setLogs(logsRes.logs || []);
      setClasses(clsRes.classes || []);
      setStudents(stuRes.students || []);
      setAssignments(asgRes.assignments || []);
      if (!studentId && stuRes.students?.[0]) {
        setStudentId(stuRes.students[0].id);
        setStudentTargetActive(!stuRes.students[0].isActive);
      }
      if (!assignmentId && asgRes.assignments?.[0]) {
        setAssignmentId(asgRes.assignments[0].id);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Güvenlik verileri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData(logCategory);
  }, [logCategory]);

  const runAction = async (key: string, fn: () => Promise<string>) => {
    setErr(null);
    setMsg(null);
    setBusyAction(key);
    try {
      const successMsg = await fn();
      setMsg(successMsg);
      await loadData(logCategory);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Acil durum işlemi tamamlanamadı.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Güvenlik ve Acil Durum Kontrol Merkezi"
        subtitle="Yalnızca Ahmet Hoca erişimli denetim kayıtları, bütünlük koruması ve gerekçeli acil müdahale araçları"
        action={
          <button
            type="button"
            onClick={() => void loadData(logCategory)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Kayıtları Yenile</span>
          </button>
        }
      />

      {msg && (
        <AlertBanner variant="success" onClose={() => setMsg(null)}>
          {msg}
        </AlertBanner>
      )}
      {err && (
        <AlertBanner variant="error" onClose={() => setErr(null)}>
          {err}
        </AlertBanner>
      )}

      {/* Emergency Control Grid */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* 1. Suspend / Reactivate Student */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runAction('student', async () => {
              const res = await apiRequest<{ message?: string }>('/api/classes/emergency/student-status', {
                method: 'POST',
                body: JSON.stringify({
                  studentId,
                  isActive: studentTargetActive,
                  reason: studentReason.trim(),
                }),
              });
              setStudentReason('');
              return res.message || 'Öğrenci hesap durumu güncellendi.';
            });
          }}
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <UserX className="h-4 w-4 text-rose-600" />
            <span>Öğrenci Hesabını Askıya Al / Etkinleştir</span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <select
              aria-label="Öğrenci Seçin"
              value={studentId}
              onChange={(e) => {
                setStudentId(e.target.value);
                const found = students.find((s) => s.id === e.target.value);
                if (found) setStudentTargetActive(!found.isActive);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({s.className}) — {s.isActive ? 'Etkin' : 'Askıda'}
                </option>
              ))}
            </select>
            <select
              aria-label="Hedef Hesap Durumu"
              value={studentTargetActive ? 'activate' : 'suspend'}
              onChange={(e) => setStudentTargetActive(e.target.value === 'activate')}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="suspend">Hesabı Askıya Al</option>
              <option value="activate">Hesabı Yeniden Etkinleştir</option>
            </select>
          </div>
          <input
            type="text"
            required
            minLength={5}
            value={studentReason}
            onChange={(e) => setStudentReason(e.target.value)}
            placeholder="Zorunlu gerekçe (en az 5 karakter)..."
            className="mt-3 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={!studentId || busyAction === 'student'}
            className="mt-3 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
          >
            {busyAction === 'student' ? 'Uygulanıyor...' : 'Durumu Uygula'}
          </button>
        </form>

        {/* 2. Lock / Unlock Assignment */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runAction('lock', async () => {
              const res = await apiRequest<{ message?: string }>('/api/classes/emergency/assignment-lock', {
                method: 'POST',
                body: JSON.stringify({
                  assignmentId,
                  lock: assignmentLock,
                  reason: assignmentReason.trim(),
                }),
              });
              setAssignmentReason('');
              return res.message || 'Ödev teslim kilidi güncellendi.';
            });
          }}
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Lock className="h-4 w-4 text-amber-600" />
            <span>Ödev Teslimini Acil Kilitle / Aç</span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <select
              aria-label="Ödev Seçin"
              value={assignmentId}
              onChange={(e) => setAssignmentId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {assignments.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title} ({a.className || 'Sınıf'}) — {a.status}
                </option>
              ))}
            </select>
            <select
              aria-label="Kilitleme İşlemi"
              value={assignmentLock ? 'lock' : 'unlock'}
              onChange={(e) => setAssignmentLock(e.target.value === 'lock')}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="lock">Ödevi Kilitle (Kapat)</option>
              <option value="unlock">Ödevi Yeniden Aç</option>
            </select>
          </div>
          <input
            type="text"
            required
            minLength={5}
            value={assignmentReason}
            onChange={(e) => setAssignmentReason(e.target.value)}
            placeholder="Zorunlu gerekçe (en az 5 karakter)..."
            className="mt-3 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={!assignmentId || busyAction === 'lock'}
            className="mt-3 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
          >
            {busyAction === 'lock' ? 'Uygulanıyor...' : 'Ödev Kilidini Güncelle'}
          </button>
        </form>

        {/* 3. Withdraw Published Evaluation */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runAction('withdraw', async () => {
              const res = await apiRequest<{ message?: string }>('/api/classes/emergency/withdraw-evaluation', {
                method: 'POST',
                body: JSON.stringify({
                  submissionId: withdrawSubId.trim(),
                  reason: withdrawReason.trim(),
                }),
              });
              setWithdrawSubId('');
              setWithdrawReason('');
              return res.message || 'Yayımlanan değerlendirme geri çekildi.';
            });
          }}
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <RotateCcw className="h-4 w-4 text-rose-600" />
            <span>Yayımlanan Değerlendirmeyi Geri Çek</span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Teslim inceleme sayfasından da tek tıkla kullanılabilir; burada doğrudan Teslim UUID ile uygulanır.
          </p>
          <input
            type="text"
            required
            value={withdrawSubId}
            onChange={(e) => setWithdrawSubId(e.target.value)}
            placeholder="Teslim UUID"
            className="mt-3 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <input
            type="text"
            required
            minLength={5}
            value={withdrawReason}
            onChange={(e) => setWithdrawReason(e.target.value)}
            placeholder="Zorunlu gerekçe (en az 5 karakter)..."
            className="mt-2.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={busyAction === 'withdraw'}
            className="mt-3 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            {busyAction === 'withdraw' ? 'Geri Çekiliyor...' : 'Sonucu Yayından Kaldır'}
          </button>
        </form>

        {/* 4. Reopen Locked Submission */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runAction('reopen', async () => {
              const res = await apiRequest<{ message?: string }>('/api/classes/emergency/reopen-submission', {
                method: 'POST',
                body: JSON.stringify({
                  submissionId: reopenSubId.trim(),
                  extraHours: reopenHours,
                  reason: reopenReason.trim(),
                }),
              });
              setReopenSubId('');
              setReopenReason('');
              return res.message || 'Teslim yeniden açıldı.';
            });
          }}
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Clock className="h-4 w-4 text-sky-600" />
            <span>Kilitli Teslimi Süreli Yeniden Aç</span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              value={reopenSubId}
              onChange={(e) => setReopenSubId(e.target.value)}
              placeholder="Teslim UUID"
              className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <input
              type="number"
              min={1}
              max={72}
              value={reopenHours}
              onChange={(e) => setReopenHours(Math.max(1, Math.min(72, Number(e.target.value) || 24)))}
              aria-label="Ek süre (saat)"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <input
            type="text"
            required
            minLength={5}
            value={reopenReason}
            onChange={(e) => setReopenReason(e.target.value)}
            placeholder="Zorunlu gerekçe (en az 5 karakter)..."
            className="mt-2.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={busyAction === 'reopen'}
            className="mt-3 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
          >
            {busyAction === 'reopen' ? 'Açılıyor...' : `${reopenHours} Saatlik Ek Süre Ver`}
          </button>
        </form>
      </div>

      {/* 5. Pause/Resume Registrations + Emergency Announcement */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <PauseCircle className="h-4 w-4 text-amber-600" />
            <span>Sınıf Kayıtlarını Duraklat / Devam Ettir (6-A / 6-B / 6-C)</span>
          </div>
          <div className="mt-3 space-y-2.5">
            {classes.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 text-xs dark:border-slate-800"
              >
                <div>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{c.name}</span>
                  <span className="ml-2 text-slate-500">
                    {c.registrationsPaused ? 'Kayıtlar Duraklatıldı' : 'Kayıtlar Açık'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={busyAction === `cls-${c.id}`}
                  onClick={() =>
                    void runAction(`cls-${c.id}`, async () => {
                      const res = await apiRequest<{ message?: string; registrationsPaused: boolean }>(
                        `/api/classes/${c.id}/toggle-registrations`,
                        { method: 'POST' }
                      );
                      return (
                        res.message ||
                        `${c.name} kayıtları ${res.registrationsPaused ? 'duraklatıldı' : 'açıldı'}.`
                      );
                    })
                  }
                  className="rounded-md border border-slate-300 px-3 py-1 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  {c.registrationsPaused ? 'Kayıtları Aç' : 'Duraklat'}
                </button>
              </div>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runAction('announce', async () => {
              const res = await apiRequest<{ message: string }>('/api/notifications/announce', {
                method: 'POST',
                body: JSON.stringify({
                  targetClass: announceClass,
                  title: announceTitle.trim(),
                  message: announceMsg.trim(),
                }),
              });
              setAnnounceTitle('');
              setAnnounceMsg('');
              return res.message;
            });
          }}
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Megaphone className="h-4 w-4 text-sky-600" />
            <span>Acil Sınıf Duyurusu (Web Push + Bildirim)</span>
          </div>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
            <select
              aria-label="Hedef Sınıf"
              value={announceClass}
              onChange={(e) => setAnnounceClass(e.target.value as typeof announceClass)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="all">Tüm 6. Sınıflar</option>
              <option value="6-A">6-A</option>
              <option value="6-B">6-B</option>
              <option value="6-C">6-C</option>
            </select>
            <input
              type="text"
              required
              minLength={3}
              value={announceTitle}
              onChange={(e) => setAnnounceTitle(e.target.value)}
              placeholder="Acil duyuru başlığı"
              className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <textarea
            rows={2}
            required
            minLength={5}
            value={announceMsg}
            onChange={(e) => setAnnounceMsg(e.target.value)}
            placeholder="Duyuru içeriği..."
            className="mt-2.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={busyAction === 'announce'}
            className="mt-3 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
          >
            {busyAction === 'announce' ? 'Gönderiliyor...' : 'Duyuru Yayınla'}
          </button>
        </form>
      </div>

      {/* Security Audit Log Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-rose-600" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Güvenlik ve Denetim Kayıtları (Audit Log)
            </h2>
          </div>
          <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-xs dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setLogCategory('security')}
              className={`rounded-md px-3 py-1 font-medium ${
                logCategory === 'security'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Yalnızca Güvenlik Olayları
            </button>
            <button
              type="button"
              onClick={() => setLogCategory('all')}
              className={`rounded-md px-3 py-1 font-medium ${
                logCategory === 'all'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Tüm Sistem Kayıtları
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-6">
            <LoadingState label="Denetim kayıtları yükleniyor..." />
          </div>
        ) : logs.length === 0 ? (
          <div className="flex items-center gap-2 p-6 text-xs text-slate-500">
            <AlertTriangle className="h-4 w-4 text-slate-400" />
            <span>Seçilen kategoride henüz denetim kaydı bulunmuyor.</span>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {logs.map((l) => (
              <div key={l.id} className="flex flex-col gap-1 px-5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-slate-900 dark:text-slate-100">{l.actorName || 'Sistem'}</strong>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono-tabular text-[11px] text-sky-700 dark:bg-slate-800 dark:text-sky-400">
                      {l.action}
                    </span>
                    <span className="text-slate-500">
                      {l.entityType} · {l.entityId}
                    </span>
                  </div>
                  {l.metadata && Object.keys(l.metadata).length > 0 && (
                    <div className="mt-1 break-all font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                      {JSON.stringify(l.metadata)}
                    </div>
                  )}
                </div>
                <div className="shrink-0 text-slate-500">{formatTurkishDateTime(l.createdAt)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
