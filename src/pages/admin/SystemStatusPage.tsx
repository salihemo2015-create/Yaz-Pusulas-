import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Database, RefreshCw, Server, Sparkles, XCircle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { AlertBanner, PageHeader } from '../../components/ui/Primitives';

export function SystemStatusPage() {
  const { systemStatus, refreshSystemStatus, user } = useAuth();
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    void refreshSystemStatus();
  }, [refreshSystemStatus]);

  const handleRecheck = async () => {
    setChecking(true);
    await refreshSystemStatus();
    setChecking(false);
  };

  const StatusRow = ({ ok, label, detail }: { ok: boolean; label: string; detail: string }) => (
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
        <span>{ok ? 'Hazır' : 'Yapılandırılmadı'}</span>
      </span>
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6">
      <PageHeader
        title="Sistem Durumu ve Kurulum Rehberi"
        subtitle="Supabase PostgreSQL, Gemini Developer API ve ilk öğretmen kurulumu denetimi"
        action={
          <div className="flex items-center gap-2">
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
              to={user ? (user.role === 'teacher' ? '/ogretmen' : '/ogrenci') : '/giris'}
              className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white dark:bg-sky-600"
            >
              {user ? 'Panele Dön' : 'Giriş Ekranı'}
            </Link>
          </div>
        }
      />

      {systemStatus && systemStatus.missingEnvVars.length > 0 && (
        <AlertBanner variant="warning" title="Eksik Ortam Değişkenleri Tespit Edildi">
          Aşağıdaki sunucu ortam değişkenleri henüz ayarlanmamıştır:{' '}
          <span className="font-mono-tabular font-semibold">{systemStatus.missingEnvVars.join(', ')}</span>.
          Uygulama şu an yerel kalıcı SQLite veritabanı ile çalışmaktadır; tam bulut entegrasyonu için Secrets panelinden tanımlayın.
        </AlertBanner>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            <Server className="h-5 w-5 text-sky-600" />
            <span>Bağlantı ve API Yapılandırma Durumu</span>
          </div>

          <div className="mt-4">
            <StatusRow
              ok={Boolean(systemStatus?.supabaseConfigured && systemStatus?.supabaseReachable)}
              label="Supabase PostgreSQL, Auth ve Storage"
              detail={
                systemStatus?.supabaseConfigured
                  ? systemStatus.supabaseReachable
                    ? 'Supabase bağlantısı aktif.'
                    : 'Supabase anahtarları girilmiş ancak veritabanına ulaşılamadı (SQL migration çalıştırın).'
                  : 'SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY henüz girilmemiş. Yerel kalıcı SQLite yedeği devrede.'
              }
            />
            <StatusRow
              ok={Boolean(systemStatus?.geminiConfigured)}
              label="Gemini Developer API (Sunucu Tarafı)"
              detail={
                systemStatus?.geminiConfigured
                  ? `Model: ${systemStatus.geminiModel} · Anahtar sunucu tarafında güvenli biçimde hazır.`
                  : 'GEMINI_API_KEY tanımlı değil. Sentetik test veya gerçek AI değerlendirmesi için Secrets paneline ekleyin.'
              }
            />
            <StatusRow
              ok={Boolean(systemStatus?.aiDataProcessingApproved)}
              label="Öğrenci Verisi AI İşleme İzni"
              detail={
                systemStatus?.aiDataProcessingApproved
                  ? 'AI_DATA_PROCESSING_APPROVED=true aktif. Anonimleştirilmiş öğrenci yazıları değerlendirilebilir.'
                  : 'Varsayılan olarak kapalı (AI_DATA_PROCESSING_APPROVED=false). Yalnızca sentetik test metinleri gönderilebilir.'
              }
            />
            <StatusRow
              ok={Boolean(systemStatus?.teacherBootstrapped)}
              label="İlk Öğretmen Hesabı"
              detail={
                systemStatus?.teacherBootstrapped
                  ? 'Gerçek öğretmen hesabı oluşturulmuş.'
                  : 'Henüz gerçek öğretmen hesabı yok. /kurulum ekranından ilk öğretmen hesabını oluşturabilirsiniz.'
              }
            />
          </div>

          <div className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            <div>Sunucu Saati (Europe/Istanbul): <strong>{systemStatus?.serverTimeIstanbul || '—'}</strong></div>
            <div className="mt-0.5 font-mono-tabular text-[11px] text-slate-500">UTC: {systemStatus?.serverTimeUtc || '—'}</div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            <Database className="h-5 w-5 text-teal-600" />
            <span>Supabase Veritabanı Kurulum Kılavuzu</span>
          </div>
          <ol className="mt-4 list-decimal space-y-2.5 pl-4 text-sm text-slate-700 dark:text-slate-300">
            <li>Supabase projenizde <strong>SQL Editor</strong> bölümünü açın.</li>
            <li>
              Projedeki <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono-tabular text-xs dark:bg-slate-800">supabase/migrations/001_initial_schema.sql</code> dosyasını çalıştırın. Bu dosya 11 tabloyu, RLS politikalarını ve özel <code className="font-mono-tabular text-xs">submission-files</code> Storage kovasını oluşturur.
            </li>
            <li>
              AI Studio <strong>Secrets</strong> panelinden <code className="font-mono-tabular text-xs">SUPABASE_URL</code>, <code className="font-mono-tabular text-xs">SUPABASE_ANON_KEY</code>, <code className="font-mono-tabular text-xs">SUPABASE_SERVICE_ROLE_KEY</code> ve <code className="font-mono-tabular text-xs">GEMINI_API_KEY</code> değişkenlerini ekleyin.
            </li>
            <li>
              Kurum onayını aldıktan sonra gerçek öğrenci yazılarını değerlendirmek için <code className="font-mono-tabular text-xs">AI_DATA_PROCESSING_APPROVED=true</code> değerini ayarlayın.
            </li>
            <li>
              <Link to="/kurulum" className="font-semibold text-sky-700 underline dark:text-sky-400">
                İlk Öğretmen Kurulumu (/kurulum)
              </Link>{' '}
              sayfasından Ahmet Hoca hesabını güvenle oluşturun.
            </li>
          </ol>

          <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-slate-200 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
            <span>
              Hiçbir gizli anahtar (GEMINI_API_KEY, SUPABASE_SERVICE_ROLE_KEY) tarayıcı koduna veya public değişkenlere aktarılmaz.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
