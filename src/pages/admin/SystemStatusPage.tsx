import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Copy, Database, Globe, RefreshCw, Server, Sparkles, Trash2, XCircle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest } from '../../services/api';
import { AlertBanner, PageHeader } from '../../components/ui/Primitives';

export function SystemStatusPage() {
  const { systemStatus, refreshSystemStatus, resetAllUsers, user } = useAuth();
  const [checking, setChecking] = useState(false);
  const [resetSecret, setResetSecret] = useState('');
  const [resetConfirm, setResetConfirm] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [resetErr, setResetErr] = useState<string | null>(null);
  const [sqlCopied, setSqlCopied] = useState(false);
  const [sqlErr, setSqlErr] = useState<string | null>(null);

  useEffect(() => {
    void refreshSystemStatus();
  }, [refreshSystemStatus]);

  const handleRecheck = async () => {
    setChecking(true);
    await refreshSystemStatus();
    setChecking(false);
  };

  const handleCopySchemaSql = async () => {
    setSqlErr(null);
    setSqlCopied(false);
    try {
      const res = await apiRequest<{ sql: string }>('/api/system/schema-sql');
      if (!res.sql) throw new Error('SQL içeriği alınamadı.');
      await navigator.clipboard.writeText(res.sql);
      setSqlCopied(true);
      setTimeout(() => setSqlCopied(false), 4000);
    } catch (err) {
      setSqlErr(err instanceof Error ? err.message : 'SQL panoya kopyalanamadı.');
    }
  };

  const handleResetAllUsers = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetMsg(null);
    setResetErr(null);
    if (!resetConfirm) {
      setResetErr('Sıfırlamayı onaylamak için onay kutusunu işaretleyin.');
      return;
    }
    setResetting(true);
    try {
      const res = await resetAllUsers(resetSecret);
      setResetMsg(res.message);
      setResetSecret('');
      setResetConfirm(false);
    } catch (err) {
      setResetErr(err instanceof Error ? err.message : 'Kullanıcılar sıfırlanamadı.');
    } finally {
      setResetting(false);
    }
  };

  const StatusRow = ({
    ok,
    label,
    detail,
    okText = 'Hazır',
    failText = 'Hazır Değil',
  }: {
    ok: boolean;
    label: string;
    detail: string;
    okText?: string;
    failText?: string;
  }) => (
    <div className="flex flex-col gap-2 border-b border-slate-100 py-3.5 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4 dark:border-slate-800">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{label}</div>
        <div className="mt-0.5 break-words text-xs text-slate-500 dark:text-slate-400">{detail}</div>
      </div>
      <span
        className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-medium ${
          ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
        }`}
      >
        {ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
        <span>{ok ? okText : failText}</span>
      </span>
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6 overflow-x-hidden px-4 py-6">
      <PageHeader
        title="Sistem Durumu ve Kurulum Rehberi"
        subtitle="Supabase Auth, PostgreSQL, Private Storage, Gemini API ve kalıcı değerlendirme kuyruğu denetimi"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRecheck}
              disabled={checking}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>Bağlantıyı Yeniden Kontrol Et</span>
            </button>
            <Link
              to={user ? (user.role === 'teacher' || user.role === 'admin' ? '/ogretmen' : '/ogrenci') : '/giris'}
              className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white dark:bg-sky-600"
            >
              {user ? 'Panele Dön' : 'Oturum Aç'}
            </Link>
          </div>
        }
      />

      {systemStatus && systemStatus.missingEnvVars.length > 0 && (
        <AlertBanner variant="warning" title="Eksik Ortam Değişkenleri Tespit Edildi">
          Aşağıdaki sunucu ortam değişkenleri henüz ayarlanmamıştır:{' '}
          <span className="break-words font-mono-tabular font-semibold">{systemStatus.missingEnvVars.join(', ')}</span>.
          Gerçek öğrenci ve öğretmen işlemleri için bu değişkenlerin AI Studio Secrets veya sunucu ortamından tanımlanması zorunludur.
        </AlertBanner>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
              <Server className="h-5 w-5 text-sky-600" />
              <span>Altyapı ve Servis Denetimi</span>
            </div>
            <span className="font-mono-tabular text-xs font-semibold text-slate-600 dark:text-slate-400">
              Kayıtlı Kişi: {systemStatus?.registeredUserCount ?? 0}
            </span>
          </div>

          <div className="mt-4">
            <StatusRow
              ok={Boolean(systemStatus?.supabaseAuthOk)}
              label="1. Supabase Auth"
              detail={systemStatus?.supabaseAuthDetail || 'Kontrol ediliyor...'}
              okText="Bağlı"
              failText="Yapılandırılmadı"
            />
            <StatusRow
              ok={Boolean(systemStatus?.postgresOk)}
              label="2. PostgreSQL Bağlantısı"
              detail={systemStatus?.postgresDetail || 'Kontrol ediliyor...'}
              okText="Bağlı"
              failText="Bağlantı Yok"
            />
            <StatusRow
              ok={systemStatus?.dataSource === 'supabase'}
              label="3. Gerçek Veri Kaynağı"
              detail={
                systemStatus?.dataSource === 'supabase'
                  ? 'Tüm kalıcı kullanıcı, ödev, teslim, puan ve bildirim verileri Supabase PostgreSQL üzerinde saklanmaktadır.'
                  : 'Supabase bağlantısı bulunmadığı için veri yazma/okuma işlemleri güvenlik gereği durdurulmuştur (yerel yedek kullanılmaz).'
              }
              okText="Supabase PostgreSQL"
              failText="Bağlantı Bekleniyor"
            />
            <StatusRow
              ok={Boolean(systemStatus?.supabaseStorageOk)}
              label="4. Supabase Storage (Private Kova)"
              detail={systemStatus?.supabaseStorageDetail || 'Kontrol ediliyor...'}
              okText="Private Aktif"
              failText="Hazır Değil"
            />
            <StatusRow
              ok={Boolean(systemStatus?.geminiConfigured && systemStatus?.geminiModelValid)}
              label="5. Gemini API ve Model"
              detail={
                !systemStatus?.geminiConfigured
                  ? 'GEMINI_API_KEY tanımlı değil. Sentetik test veya gerçek AI değerlendirmesi için Secrets paneline ekleyin.'
                  : !systemStatus.geminiModelValid
                    ? systemStatus.geminiModelError || 'Geçersiz GEMINI_MODEL ayarı.'
                    : `Model: ${systemStatus.geminiModel} · Anahtar yalnızca sunucu tarafında güvenli biçimde kullanılıyor.`
              }
              okText="Hazır"
              failText={!systemStatus?.geminiModelValid ? 'Geçersiz Model' : 'Anahtar Eksik'}
            />
            <StatusRow
              ok={Boolean(systemStatus?.aiDataProcessingApproved)}
              label="6. AI Veri İşleme İzni"
              detail={
                systemStatus?.aiDataProcessingApproved
                  ? 'AI_DATA_PROCESSING_APPROVED=true aktif. Anonimleştirilmiş öğrenci yazıları değerlendirilebilir.'
                  : 'Ortam ayarında kapalı (AI_DATA_PROCESSING_APPROVED=false). Secrets panelinden true yapabilir veya Ahmet Hoca ile Öğretmen → Yapay Zekâ Ayarları ekranından tek tıkla aktifleştirebilirsiniz; Canlı Demo (/demo) her zaman açıktır.'
              }
              okText="Onaylı"
              failText="Beklemede"
            />
            <StatusRow
              ok={Boolean(systemStatus?.teacherBootstrapped)}
              label="7. Öğretmen Kurulum Durumu"
              detail={
                systemStatus?.teacherBootstrapped
                  ? 'Ahmet Hoca öğretmen hesabı kurulmuş ve giriş ekranındaki öğretmen girişi kısayolu gizlenmiştir.'
                  : systemStatus?.initialTeacherEmailConfigured
                    ? 'İlk öğretmen hesabı henüz oluşturulmamış. /ogretmen-girisi ekranından Gmail ve şifre ile tek adımda açılabilir.'
                    : 'İlk öğretmen girişi için INITIAL_TEACHER_EMAIL ortam değişkeni bekleniyor.'
              }
              okText="Kuruldu"
              failText={systemStatus?.bootstrapSecretConfigured ? 'Kurulum Bekliyor' : 'Kurulum Kapalı'}
            />
            <StatusRow
              ok={Boolean(systemStatus?.queueStatus?.ready)}
              label="8. Değerlendirme Kuyruğu"
              detail={systemStatus?.queueStatus?.detail || 'Kuyruk durumu kontrol ediliyor...'}
              okText="Aktif"
              failText="Pasif"
            />
          </div>

          <div className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            <div>Sunucu Saati (Europe/Istanbul): <strong>{systemStatus?.serverTimeIstanbul || '—'}</strong></div>
            <div className="mt-0.5 font-mono-tabular text-[11px] text-slate-500">UTC: {systemStatus?.serverTimeUtc || '—'}</div>
          </div>
        </div>

        <div className="space-y-6">
          <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
              <Database className="h-5 w-5 shrink-0 text-teal-600" />
              <span>Supabase Veritabanı Kurulum Kılavuzu</span>
            </div>
            <ol className="mt-4 list-decimal space-y-2.5 pl-4 text-sm text-slate-700 break-words dark:text-slate-300">
              <li>
                Supabase projenizin <strong>SQL Editor</strong> bölümünde önce{' '}
                <code className="break-all rounded bg-slate-100 px-1.5 py-0.5 font-mono-tabular text-xs dark:bg-slate-800">
                  supabase/migrations/001_initial_schema.sql
                </code>
                , ardından{' '}
                <code className="break-all rounded bg-slate-100 px-1.5 py-0.5 font-mono-tabular text-xs dark:bg-slate-800">
                  002_pg_cron_schedule.sql
                </code>
                ,{' '}
                <code className="break-all rounded bg-slate-100 px-1.5 py-0.5 font-mono-tabular text-xs dark:bg-slate-800">
                  003_student_number_and_helpers.sql
                </code>{' '}
                ve{' '}
                <code className="break-all rounded bg-slate-100 px-1.5 py-0.5 font-mono-tabular text-xs dark:bg-slate-800">
                  004_security_push_prefs_6abc.sql
                </code>{' '}
                dosyalarını çalıştırın.
              </li>
              <li>
                <code className="break-all rounded bg-slate-100 px-1.5 py-0.5 font-mono-tabular text-xs dark:bg-slate-800">
                  supabase/functions/process-evaluation-queue
                </code>{' '}
                Edge Function&apos;ını dağıtın ve <code className="break-all font-mono-tabular text-xs">CRON_SECRET</code>,{' '}
                <code className="break-all font-mono-tabular text-xs">GEMINI_API_KEY</code>,{' '}
                <code className="break-all font-mono-tabular text-xs">GEMINI_MODEL</code> değişkenlerini ayarlayın.
              </li>
              <li>
                Sunucu ortam değişkenlerine <code className="break-all font-mono-tabular text-xs">SUPABASE_URL</code>,{' '}
                <code className="break-all font-mono-tabular text-xs">SUPABASE_ANON_KEY</code>,{' '}
                <code className="break-all font-mono-tabular text-xs">SUPABASE_SERVICE_ROLE_KEY</code>,{' '}
                <code className="break-all font-mono-tabular text-xs">TEACHER_BOOTSTRAP_SECRET</code> ve tercihen{' '}
                <code className="break-all font-mono-tabular text-xs">INITIAL_TEACHER_EMAIL</code> ekleyin.
              </li>
              <li>
                Kurum onayını aldıktan sonra gerçek öğrenci yazılarını değerlendirmek için{' '}
                <code className="break-all font-mono-tabular text-xs">AI_DATA_PROCESSING_APPROVED</code> değerini{' '}
                <code className="break-all font-mono-tabular text-xs">true</code> olarak ayarlayın.
              </li>
            </ol>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleCopySchemaSql}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{sqlCopied ? 'SQL Panoya Kopyalandı ✓' : "Tüm Kurulum SQL'ini Kopyala"}</span>
              </button>
              <Link
                to="/demo"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                Canlı Demo &amp; Anlık Okuma →
              </Link>
            </div>

            {sqlErr && (
              <div className="mt-3">
                <AlertBanner variant="error">{sqlErr}</AlertBanner>
              </div>
            )}

            <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-slate-200 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
              <span className="min-w-0 break-words">
                &ldquo;Could not find the table &apos;public.profiles&apos; / &apos;public.evaluation_jobs&apos; in the schema cache&rdquo; hatası alırsanız yukarıdaki butonla SQL&apos;i kopyalayıp Supabase Dashboard → SQL Editor → Run adımıyla çalıştırın; sonundaki <code className="font-mono-tabular">NOTIFY pgrst, &apos;reload schema&apos;;</code> komutu tabloları anında aktif eder.
              </span>
            </div>
          </div>

          {/* 7/24 Free Web Hosting Guide */}
          <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
              <Globe className="h-5 w-5 shrink-0 text-sky-600" />
              <span>7/24 Ücretsiz İnternete Açma ve Sunucu Rehberi</span>
            </div>
            <ol className="mt-3 list-decimal space-y-2 pl-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              <li>
                <strong>Veritabanı:</strong> Supabase Free plan 7/24 kesintisiz PostgreSQL + Auth + Storage sağlar. Yukarıdaki kurulum SQL&apos;ini bir kez çalıştırmanız yeterlidir.
              </li>
              <li>
                <strong>7/24 Ücretsiz Node Sunucusu (Koyeb veya Render):</strong> Kodları ücretsiz bir GitHub deposuna yükleyin.{' '}
                <strong>Koyeb (Free Hobby Web Service)</strong> veya <strong>Render (Free Web Service)</strong> üzerinde yeni bir Web Service açıp Build komutuna{' '}
                <code className="rounded bg-slate-100 px-1 font-mono-tabular dark:bg-slate-800">npm install &amp;&amp; npm run build</code>, Start komutuna{' '}
                <code className="rounded bg-slate-100 px-1 font-mono-tabular dark:bg-slate-800">npm start</code> yazın.
              </li>
              <li>
                <strong>Ortam Değişkenleri:</strong> Hosting panelinin Environment sekmesine <code className="font-mono-tabular">SUPABASE_URL</code>, <code className="font-mono-tabular">SUPABASE_ANON_KEY</code>, <code className="font-mono-tabular">SUPABASE_SERVICE_ROLE_KEY</code>, <code className="font-mono-tabular">GEMINI_API_KEY</code>, <code className="font-mono-tabular">GEMINI_MODEL</code>, <code className="font-mono-tabular">TEACHER_BOOTSTRAP_SECRET</code>, <code className="font-mono-tabular">INITIAL_TEACHER_EMAIL</code>, <code className="font-mono-tabular">CRON_SECRET</code>, <code className="font-mono-tabular">APP_URL</code> ve <code className="font-mono-tabular">AI_DATA_PROCESSING_APPROVED</code> değerlerini ekleyin.
              </li>
              <li>
                <strong>Kesintisiz 7/24 Açık Tutma:</strong> Render Free seçerseniz 15 dakika hareketsizlikte uyumaması için <strong>UptimeRobot (Ücretsiz)</strong> üzerinden sitenizin <code className="font-mono-tabular">/api/health</code> adresine 5 dakikada bir otomatik HTTP ping tanımlayın (Koyeb Free zaten kesintisiz kalır).
              </li>
            </ol>
          </div>

          {/* Secret-Gated Test Users & Data Reset Panel */}
          <div className="min-w-0 rounded-xl border border-rose-200 bg-white p-5 sm:p-6 dark:border-rose-900/50 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                <Trash2 className="h-5 w-5 shrink-0 text-rose-600" />
                <span>Test Kişilerini ve Verileri Sıfırla</span>
              </div>
              <span className="font-mono-tabular text-xs text-slate-500">
                Mevcut: {systemStatus?.registeredUserCount ?? 0} kişi
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Deneme amaçlı eklenen tüm öğrenci ve öğretmen hesaplarını, sınıfları ve test kayıtlarını sıfırlamak için kurulum gizli anahtarını (<code className="font-mono-tabular">TEACHER_BOOTSTRAP_SECRET</code>) girin.
            </p>

            {resetMsg && (
              <div className="mt-3">
                <AlertBanner variant="success" onClose={() => setResetMsg(null)}>
                  {resetMsg}
                </AlertBanner>
              </div>
            )}
            {resetErr && (
              <div className="mt-3">
                <AlertBanner variant="error" onClose={() => setResetErr(null)}>
                  {resetErr}
                </AlertBanner>
              </div>
            )}

            <form onSubmit={handleResetAllUsers} className="mt-4 space-y-3">
              <div>
                <label htmlFor="reset-secret" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  TEACHER_BOOTSTRAP_SECRET
                </label>
                <input
                  id="reset-secret"
                  type="password"
                  required
                  value={resetSecret}
                  onChange={(e) => setResetSecret(e.target.value)}
                  placeholder="Kurulum gizli anahtarını girin"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={resetConfirm}
                  onChange={(e) => setResetConfirm(e.target.checked)}
                  className="mt-0.5"
                />
                <span>Tüm kayıtlı kişileri, sınıfları ve test teslimlerini kalıcı olarak silmeyi onaylıyorum.</span>
              </label>

              <button
                type="submit"
                disabled={resetting || !systemStatus?.bootstrapSecretConfigured}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{resetting ? 'Sıfırlanıyor...' : 'Tüm Kişileri Sıfırla'}</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
