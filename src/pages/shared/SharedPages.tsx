import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  BellOff,
  CheckCheck,
  Lock,
  Megaphone,
  Monitor,
  Moon,
  Send,
  ShieldAlert,
  Sliders,
  Sun,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest } from '../../services/api';
import {
  getExistingPushSubscription,
  getNotificationPermissionState,
  isWebPushSupported,
  subscribeBrowserToPush,
  unsubscribeBrowserFromPush,
} from '../../services/pushClient';
import { formatTurkishDateShort, formatTurkishDateTime, WRITING_TYPE_LABELS } from '../../shared/validation';
import type { NotificationItem, PushConfig, ThemeMode, WritingType } from '../../shared/types';
import { AlertBanner, EmptyState, LoadingState, PageHeader, StatTile } from '../../components/ui/Primitives';
import { ProgressCharts } from '../../components/charts/ProgressCharts';

export function ProfilePage() {
  const { user, setUser, preferences, updatePreferences, setThemeMode } = useAuth();
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);

  // Web Push controls
  const [pushConfig, setPushConfig] = useState<PushConfig | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermissionState()
  );
  const [pushBusy, setPushBusy] = useState(false);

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
    apiRequest<PushConfig>('/api/notifications/push-config')
      .then(setPushConfig)
      .catch(() => setPushConfig({ configured: false, publicKey: null }));

    void (async () => {
      const sub = await getExistingPushSubscription();
      setPushSubscribed(Boolean(sub));
      setPushPermission(getNotificationPermissionState());
    })();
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

  const handleEnablePush = async () => {
    if (!pushConfig?.publicKey) {
      setErr('Sunucuda Web Push VAPID genel anahtarı henüz tanımlanmamış.');
      return;
    }
    setErr(null);
    setMsg(null);
    setPushBusy(true);
    try {
      const subscription = await subscribeBrowserToPush(pushConfig.publicKey);
      await apiRequest('/api/notifications/push-subscriptions', {
        method: 'POST',
        body: JSON.stringify(subscription),
      });
      await updatePreferences({ pushEnabled: true });
      setPushSubscribed(true);
      setPushPermission(getNotificationPermissionState());
      setMsg('Tarayıcı bildirimleri bu cihaz için etkinleştirildi.');
    } catch (e2) {
      setPushPermission(getNotificationPermissionState());
      setErr(e2 instanceof Error ? e2.message : 'Web Push etkinleştirilemedi.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setErr(null);
    setMsg(null);
    setPushBusy(true);
    try {
      const endpoint = await unsubscribeBrowserFromPush();
      await apiRequest('/api/notifications/push-subscriptions', {
        method: 'DELETE',
        body: JSON.stringify(endpoint ? { endpoint } : {}),
      });
      await updatePreferences({ pushEnabled: false });
      setPushSubscribed(false);
      setMsg('Tarayıcı bildirim aboneliği kapatıldı.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Bildirim aboneliği kapatılamadı.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestPush = async () => {
    setErr(null);
    setMsg(null);
    setPushBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/notifications/push-test', {
        method: 'POST',
      });
      setMsg(res.message);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Test bildirimi gönderilemedi.');
    } finally {
      setPushBusy(false);
    }
  };

  const themeOptions: Array<{ mode: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { mode: 'light', label: 'Açık', icon: Sun },
    { mode: 'dark', label: 'Koyu', icon: Moon },
    { mode: 'system', label: 'Sistem', icon: Monitor },
  ];

  const isTeacher = user?.role === 'teacher' || user?.role === 'admin';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profil ve Kişisel Ayarlar"
        subtitle="Kimlik güvenliği, tema, erişilebilirlik, anlık bildirim tercihleri ve güvenlik şifresi yenileme"
      />

      {msg && <AlertBanner variant="success">{msg}</AlertBanner>}
      {err && <AlertBanner variant="error">{err}</AlertBanner>}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          {/* Kimlik Bilgileri */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Kimlik Bilgileri</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {isTeacher
                ? 'Öğretmen hesap bilgileri sunucu tarafından korunur.'
                : 'Rol, e-posta, okul numarası ve sınıf alanları öğrenci tarafından değiştirilemez.'}
            </p>

            <form onSubmit={handleSave} className="mt-4 space-y-3.5">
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

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="prof-email-ro" className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <Lock className="h-3 w-3" />
                    <span>E-posta (Salt Okunur)</span>
                  </label>
                  <input
                    id="prof-email-ro"
                    type="text"
                    readOnly
                    value={user?.email || ''}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300"
                  />
                </div>
                <div>
                  <label htmlFor="prof-role-ro" className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <Lock className="h-3 w-3" />
                    <span>Yetki (Salt Okunur)</span>
                  </label>
                  <input
                    id="prof-role-ro"
                    type="text"
                    readOnly
                    value={isTeacher ? 'Öğretmen' : 'Öğrenci'}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300"
                  />
                </div>
              </div>

              {!isTeacher && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="prof-num-ro" className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <Lock className="h-3 w-3" />
                      <span>Okul Numarası</span>
                    </label>
                    <input
                      id="prof-num-ro"
                      type="text"
                      readOnly
                      value={user?.studentNumber || '—'}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-tabular text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300"
                    />
                  </div>
                  <div>
                    <label htmlFor="prof-class-ro" className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <Lock className="h-3 w-3" />
                      <span>Sınıf</span>
                    </label>
                    <input
                      id="prof-class-ro"
                      type="text"
                      readOnly
                      value={user?.className || user?.gradeLevel || '—'}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300"
                    />
                  </div>
                </div>
              )}

              <div className="text-xs text-slate-500 dark:text-slate-400">
                Hesap Oluşturma: {formatTurkishDateShort(user?.createdAt)}
              </div>

              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
              >
                {saving ? 'Kaydediliyor...' : 'Ad Soyad Bilgisini Güncelle'}
              </button>
            </form>
          </div>

          {/* Şifre Yenileme */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Güvenlik Şifresini Yenile</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Hesap şifrenizi mevcut şifrenizi doğrulayarak istediğiniz zaman güncelleyebilirsiniz.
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

        <div className="space-y-6 lg:col-span-7">
          {/* Görünüm ve Erişilebilirlik */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-sky-700 dark:text-sky-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Görünüm ve Erişilebilirlik</h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Tercihleriniz hesabınıza kaydedilir ve tüm cihazlarınızda uygulanır.
            </p>

            <div className="mt-4">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">Tema Seçimi</span>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {themeOptions.map((opt) => {
                  const Icon = opt.icon;
                  const active = preferences.theme === opt.mode;
                  return (
                    <button
                      key={opt.mode}
                      type="button"
                      onClick={() => void setThemeMode(opt.mode)}
                      className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                <span className="font-medium text-slate-800 dark:text-slate-200">Büyük Metin</span>
                <input
                  type="checkbox"
                  checked={preferences.fontScale === 'large'}
                  onChange={(e) =>
                    void updatePreferences({ fontScale: e.target.checked ? 'large' : 'normal' })
                  }
                  className="h-4 w-4 rounded border-slate-300"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                <span className="font-medium text-slate-800 dark:text-slate-200">Yüksek Kontrast</span>
                <input
                  type="checkbox"
                  checked={preferences.highContrast}
                  onChange={(e) => void updatePreferences({ highContrast: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                <span className="font-medium text-slate-800 dark:text-slate-200">Azaltılmış Hareket</span>
                <input
                  type="checkbox"
                  checked={preferences.reducedMotion}
                  onChange={(e) => void updatePreferences({ reducedMotion: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300"
                />
              </label>
            </div>
          </div>

          {/* Anlık Bildirimler (Web Push) */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-sky-700 dark:text-sky-400" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Arka Plan Web Push Bildirimleri
                </h2>
              </div>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {pushSubscribed ? 'Bu Cihaz Abone' : 'Abone Değil'}
              </span>
            </div>

            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Yeni ödev, son teslim hatırlatması, öğretmen duyuruları ve sonuç ilanlarında tarayıcı kapalıyken bile bildirim almak için açıkça onay verebilirsiniz.
            </p>

            {!isWebPushSupported() ? (
              <div className="mt-3">
                <AlertBanner variant="info">
                  Bu tarayıcı arka plan Web Push bildirimlerini desteklemiyor. Uygulama içi Bildirim Merkezi her zaman aktiftir.
                </AlertBanner>
              </div>
            ) : !pushConfig?.configured ? (
              <div className="mt-3">
                <AlertBanner variant="info">
                  Sunucu Web Push VAPID anahtarları henüz yapılandırılmamış. Uygulama içi bildirimler çalışmaya devam eder.
                </AlertBanner>
              </div>
            ) : (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {!pushSubscribed ? (
                  <button
                    type="button"
                    disabled={pushBusy || pushPermission === 'denied'}
                    onClick={handleEnablePush}
                    className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    <span>{pushBusy ? 'Etkinleştiriliyor...' : 'Tarayıcı Bildirimlerini Aç'}</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={handleSendTestPush}
                      className="inline-flex items-center gap-2 rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-50 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Test Bildirimi Gönder</span>
                    </button>
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={handleDisablePush}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
                    >
                      <BellOff className="h-3.5 w-3.5" />
                      <span>Aboneliği Kapat</span>
                    </button>
                  </>
                )}

                {pushPermission === 'denied' && (
                  <span className="text-xs text-rose-600 dark:text-rose-400">
                    Tarayıcı bildirim izni engellenmiş; adres çubuğundan izin verebilirsiniz.
                  </span>
                )}
              </div>
            )}

            <div className="mt-4 grid gap-2.5 border-t border-slate-100 pt-4 sm:grid-cols-3 dark:border-slate-800">
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                <span className="font-medium text-slate-800 dark:text-slate-200">Ödev Hatırlatmaları</span>
                <input
                  type="checkbox"
                  checked={preferences.assignmentReminders}
                  onChange={(e) => void updatePreferences({ assignmentReminders: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                <span className="font-medium text-slate-800 dark:text-slate-200">Sonuç Bildirimleri</span>
                <input
                  type="checkbox"
                  checked={preferences.resultNotifications}
                  onChange={(e) => void updatePreferences({ resultNotifications: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                <span className="font-medium text-slate-800 dark:text-slate-200">Öğretmen Duyuruları</span>
                <input
                  type="checkbox"
                  checked={preferences.teacherAnnouncements}
                  onChange={(e) => void updatePreferences({ teacherAnnouncements: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300"
                />
              </label>
            </div>
          </div>

          {user?.role === 'student' && analytics && (
            <div className="space-y-6">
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
    </div>
  );
}

export function NotificationsPage() {
  const { user, refreshNotifications } = useAuth();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Teacher announcement composer
  const isTeacher = user?.role === 'teacher' || user?.role === 'admin';
  const [targetClass, setTargetClass] = useState<'all' | '6-A' | '6-B' | '6-C'>('all');
  const [announceTitle, setAnnounceTitle] = useState('');
  const [announceMessage, setAnnounceMessage] = useState('');
  const [sendingAnnounce, setSendingAnnounce] = useState(false);
  const [announceFeedback, setAnnounceFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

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

  const handleSendAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setAnnounceFeedback(null);
    setSendingAnnounce(true);
    try {
      const res = await apiRequest<{ message: string; sentCount: number; pushDeliveredCount: number }>(
        '/api/notifications/announce',
        {
          method: 'POST',
          body: JSON.stringify({
            targetClass,
            title: announceTitle,
            message: announceMessage,
          }),
        }
      );
      setAnnounceFeedback({
        type: 'success',
        text: res.message || `${res.sentCount} öğrenciye duyuru gönderildi (${res.pushDeliveredCount} push).`,
      });
      setAnnounceTitle('');
      setAnnounceMessage('');
      await load();
    } catch (err) {
      setAnnounceFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Duyuru gönderilemedi.',
      });
    } finally {
      setSendingAnnounce(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bildirim Merkezi"
        subtitle="Ödev yayınları, son teslim hatırlatmaları ve öğretmen duyuruları"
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

      {isTeacher && (
        <form
          onSubmit={handleSendAnnouncement}
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-sky-700 dark:text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Sınıfa Toplu Duyuru ve Anlık Push Gönder
            </h2>
          </div>

          {announceFeedback && (
            <div className="mt-3">
              <AlertBanner variant={announceFeedback.type}>{announceFeedback.text}</AlertBanner>
            </div>
          )}

          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            <div>
              <label htmlFor="ann-target" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Hedef Sınıf
              </label>
              <select
                id="ann-target"
                value={targetClass}
                onChange={(e) => setTargetClass(e.target.value as typeof targetClass)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="all">Tüm 6. Sınıflar (6-A, 6-B, 6-C)</option>
                <option value="6-A">6-A</option>
                <option value="6-B">6-B</option>
                <option value="6-C">6-C</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="ann-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Duyuru Başlığı
              </label>
              <input
                id="ann-title"
                type="text"
                required
                minLength={3}
                maxLength={120}
                value={announceTitle}
                onChange={(e) => setAnnounceTitle(e.target.value)}
                placeholder="Örn. Cuma Günü Yazı Teslim Hatırlatması"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="mt-3">
            <label htmlFor="ann-msg" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Duyuru Metni
            </label>
            <textarea
              id="ann-msg"
              rows={2}
              required
              minLength={5}
              maxLength={800}
              value={announceMessage}
              onChange={(e) => setAnnounceMessage(e.target.value)}
              placeholder="Öğrencilere gönderilecek kısa ve net duyuru metni..."
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="mt-3 flex justify-end">
            <button
              type="submit"
              disabled={sendingAnnounce}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{sendingAnnounce ? 'Gönderiliyor...' : 'Duyuruyu Gönder'}</span>
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <LoadingState label="Bildirimler yükleniyor..." />
      ) : items.length === 0 ? (
        <EmptyState
          title="Henüz bildirim yok"
          description="Yeni bir ödev yayınlandığında veya öğretmeniniz sonuçları paylaştığında burada görünecektir."
        />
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
