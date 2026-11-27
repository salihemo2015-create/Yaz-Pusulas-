import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCheck, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest } from '../../services/api';
import { formatTurkishDateShort, formatTurkishDateTime, WRITING_TYPE_LABELS } from '../../shared/validation';
import type { NotificationItem, WritingType } from '../../shared/types';
import { AlertBanner, EmptyState, LoadingState, PageHeader, StatTile } from '../../components/ui/Primitives';
import { ProgressCharts } from '../../components/charts/ProgressCharts';

export function ProfilePage() {
  const { user, setUser } = useAuth();
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [analytics, setAnalytics] = useState<{
    stats: {
      totalAssigned: number;
      completedCount: number;
      pendingCount: number;
      averageScore: number | null;
    };
    history: Array<{
      assignmentId: string;
      assignmentTitle: string;
      writingType: WritingType;
      submissionId: string;
      submissionStatus: string;
      finalScore: number | null;
      wordCount: number;
      thinkingMethodsUsedCount: number;
    }>;
  } | null>(null);

  useEffect(() => {
    setFullName(user?.fullName || '');
    if (user?.role === 'student') {
      apiRequest<typeof analytics>('/api/reports/student/analytics')
        .then(setAnalytics)
        .catch(() => {});
    }
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    setSaving(true);
    try {
      const res = await apiRequest<{ user: typeof user }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName }),
      });
      if (res.user) setUser(res.user);
      setMsg('Profil bilgileriniz güncellendi.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Profil güncellenemedi.');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    setPwSaving(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setMsg(res.message);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Güvenlik şifresi yenilenemedi.');
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profilim"
        subtitle="Hesap bilgileriniz, güvenlik şifresi yenileme ve kişisel yazı istatistikleriniz"
      />

      {msg && <AlertBanner variant="success">{msg}</AlertBanner>}
      {err && <AlertBanner variant="error">{err}</AlertBanner>}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Kimlik Bilgileri</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Gizlilik ilkesi gereği telefon, açık adres veya doğum tarihi gibi kişisel veriler toplanmaz.
            </p>

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div>
                <label htmlFor="prof-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Ad ve Soyad
                </label>
                <input
                  id="prof-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                <div>E-posta: <strong className="text-slate-900 dark:text-slate-100">{user?.email}</strong></div>
                <div>Yetki: <strong className="text-slate-900 dark:text-slate-100">{user?.role === 'teacher' ? 'Öğretmen' : 'Öğrenci'}</strong></div>
                {user?.studentNumber && (
                  <div>Okul Numarası: <strong className="font-mono-tabular text-slate-900 dark:text-slate-100">{user.studentNumber}</strong></div>
                )}
                {user?.className && (
                  <div>Sınıf: <strong className="text-slate-900 dark:text-slate-100">{user.className}</strong></div>
                )}
                <div>Hesap Oluşturma: {formatTurkishDateShort(user?.createdAt)}</div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
              >
                {saving ? 'Kaydediliyor...' : 'Bilgileri Güncelle'}
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Güvenlik Şifresini Yenile</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Hesap şifrenizi istediğiniz zaman mevcut şifrenizi doğrulayarak güncelleyebilirsiniz.
            </p>
            <form onSubmit={handleChangePassword} className="mt-4 space-y-3">
              <div>
                <label htmlFor="pw-current" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Mevcut Şifre
                </label>
                <input
                  id="pw-current"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="pw-new" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Yeni Şifre (En az 8 karakter)
                </label>
                <input
                  id="pw-new"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={pwSaving}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {pwSaving ? 'Güncelleniyor...' : 'Yeni Şifreyi Kaydet'}
              </button>
            </form>
          </div>
        </div>

        {user?.role === 'student' && analytics && (
          <div className="space-y-6 lg:col-span-7">
            <div className="grid gap-4 sm:grid-cols-4">
              <StatTile label="Tamamlanan" value={analytics.stats.completedCount} />
              <StatTile label="Bekleyen" value={analytics.stats.pendingCount} />
              <StatTile
                label="Ortalama Puan"
                value={analytics.stats.averageScore !== null ? analytics.stats.averageScore : '—'}
              />
              <StatTile label="Toplam Ödev" value={analytics.stats.totalAssigned} />
            </div>

            <ProgressCharts data={analytics.history} />

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Ödev Özeti</h3>
              <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                {analytics.history.map((item) => (
                  <div key={item.submissionId} className="flex items-center justify-between py-2.5 text-sm">
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">{item.assignmentTitle}</div>
                      <div className="text-xs text-slate-500">
                        {WRITING_TYPE_LABELS[item.writingType]} · {item.wordCount} kelime
                      </div>
                    </div>
                    <Link
                      to={`/ogrenci/teslim/${item.submissionId}`}
                      className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
                    >
                      İncele
                    </Link>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function NotificationsPage() {
  const { refreshNotifications } = useAuth();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ notifications: NotificationItem[] }>('/api/notifications');
      setItems(data.notifications);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const markRead = async (id: string) => {
    await apiRequest(`/api/notifications/${id}/read`, { method: 'POST' });
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    await refreshNotifications();
  };

  const markAllRead = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    await refreshNotifications();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bildirim Merkezi"
        subtitle="Ödev yayınları, son teslim hatırlatmaları ve değerlendirme duyuruları"
        action={
          items.some((i) => !i.isRead) ? (
            <button
              type="button"
              onClick={markAllRead}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <CheckCheck className="h-4 w-4" />
              <span>Tümünü Okundu İşaretle</span>
            </button>
          ) : null
        }
      />

      {loading ? (
        <LoadingState label="Bildirimler yükleniyor..." />
      ) : items.length === 0 ? (
        <EmptyState title="Henüz bildirim yok" description="Yeni bir ödev yayınlandığında veya yazınız değerlendirildiğinde burada görünecektir." />
      ) : (
        <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {items.map((n) => (
            <div
              key={n.id}
              className={`flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between ${
                n.isRead ? 'opacity-75' : 'bg-sky-50/40 dark:bg-sky-950/20'
              }`}
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{n.title}</span>
                  {!n.isRead && (
                    <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">· Yeni</span>
                  )}
                </div>
                <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{n.message}</p>
                <div className="mt-1 text-xs text-slate-500">{formatTurkishDateTime(n.createdAt)}</div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {n.linkUrl && (
                  <Link
                    to={n.linkUrl}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Aç
                  </Link>
                )}
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => markRead(n.id)}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-950/40"
                  >
                    Okundu
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function UnauthorizedPage() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center">
      <ShieldAlert className="h-12 w-12 text-rose-600" />
      <h1 className="mt-4 font-editorial text-2xl font-semibold text-slate-900 dark:text-slate-100">
        Yetkisiz Erişim
      </h1>
      <p className="mt-2 max-w-md text-sm text-slate-600 dark:text-slate-400">
        Bu sayfayı görüntülemek için gerekli kullanıcı yetkisine sahip değilsiniz.
      </p>
      <Link
        to="/giris"
        className="mt-6 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white dark:bg-sky-600"
      >
        Ana Sayfaya Dön
      </Link>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center">
      <div className="font-mono-tabular text-4xl font-bold text-slate-300 dark:text-slate-700">404</div>
      <h1 className="mt-2 font-editorial text-2xl font-semibold text-slate-900 dark:text-slate-100">
        Sayfa Bulunamadı
      </h1>
      <p className="mt-2 max-w-md text-sm text-slate-600 dark:text-slate-400">
        Aradığınız sayfa taşınmış veya kaldırılmış olabilir.
      </p>
      <Link
        to="/"
        className="mt-6 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white dark:bg-sky-600"
      >
        Ana Panele Dön
      </Link>
    </div>
  );
}
