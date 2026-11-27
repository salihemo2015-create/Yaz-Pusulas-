import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest } from '../../services/api';
import { DEFAULT_RUBRICS, formatTurkishDateTime, WRITING_TYPE_LABELS } from '../../shared/validation';
import type { AiEvaluationResult, WritingType } from '../../shared/types';
import { AlertBanner, PageHeader } from '../../components/ui/Primitives';

export function RubricSettingsPage() {
  const [selectedType, setSelectedType] = useState<WritingType>('dusunce');
  const rubric = DEFAULT_RUBRICS[selectedType];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Varsayılan Rubrik Şablonları"
        subtitle="Her yazı türü için ayrı değerlendirme ölçütleri kullanılır; toplam ağırlık daima 100 puandır"
        action={
          <Link
            to="/ogretmen/odevler/yeni"
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white dark:bg-sky-600"
          >
            Özelleştirilmiş Ödev Oluştur
          </Link>
        }
      />

      <div className="flex gap-1 rounded-lg bg-slate-100 p-1 w-fit dark:bg-slate-800">
        {(['dusunce', 'hikaye', 'siir'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setSelectedType(t)}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
              selectedType === t
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {WRITING_TYPE_LABELS[t]}
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {rubric.map((r) => (
            <div key={r.key} className="flex items-center justify-between gap-4 px-5 py-4">
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{r.name}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">{r.description}</div>
              </div>
              <div className="font-mono-tabular text-sm font-bold text-slate-900 dark:text-slate-100">
                {r.maxScore} puan
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AiSettingsPage() {
  const { systemStatus, refreshSystemStatus } = useAuth();
  const [testing, setTesting] = useState(false);
  const [togglingConsent, setTogglingConsent] = useState(false);
  const [consentMsg, setConsentMsg] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    anonymousEvalId: string;
    modelId: string;
    result: AiEvaluationResult;
  } | null>(null);
  const [testErr, setTestErr] = useState<string | null>(null);

  const toggleConsent = async (approved: boolean) => {
    setTogglingConsent(true);
    setConsentMsg(null);
    setTestErr(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/evaluations/ai-consent', {
        method: 'POST',
        body: JSON.stringify({ approved }),
      });
      await refreshSystemStatus();
      setConsentMsg(res.message);
    } catch (err) {
      setTestErr(err instanceof Error ? err.message : 'Veri işleme izni güncellenemedi.');
    } finally {
      setTogglingConsent(false);
    }
  };

  const runSyntheticTest = async () => {
    setTesting(true);
    setTestErr(null);
    setTestResult(null);
    try {
      const res = await apiRequest<typeof testResult>('/api/evaluations/synthetic-test', {
        method: 'POST',
      });
      setTestResult(res);
    } catch (err) {
      setTestErr(err instanceof Error ? err.message : 'Sentetik bağlantı testi başarısız oldu.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Yapay Zekâ Gizlilik ve Değerlendirme Ayarları"
        subtitle="Gemini API sunucu bağlantısı, KVKK/veri işleme kilidi ve sentetik bağlantı testi"
      />

      {consentMsg && (
        <AlertBanner variant="success" onClose={() => setConsentMsg(null)}>
          {consentMsg}
        </AlertBanner>
      )}

      {!systemStatus?.aiDataProcessingApproved ? (
        <AlertBanner variant="warning" title="Öğrenci Yazıları İçin Yapay Zekâ Gönderimi Kapalı">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              Gerçek öğrenci yazılarının değerlendirilmesi şu anda duraklatılmış durumdadır.
            </span>
            <button
              type="button"
              disabled={togglingConsent}
              onClick={() => toggleConsent(true)}
              className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
            >
              {togglingConsent ? 'Açılıyor...' : 'Veri İşlemeyi Şimdi Aktif Et'}
            </button>
          </div>
        </AlertBanner>
      ) : (
        <AlertBanner variant="success" title="Veri İşleme Onayı Etkin">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              Gerçek öğrenci yazıları yalnızca anonim değerlendirme kimliğiyle (öğrenci adı ve e-posta olmadan) sunucu üzerinden Gemini API’ye gönderilir.
            </span>
            <button
              type="button"
              disabled={togglingConsent}
              onClick={() => toggleConsent(false)}
              className="rounded-lg border border-emerald-700/30 bg-white/70 px-3 py-1 text-xs font-medium text-emerald-900 hover:bg-white dark:border-emerald-500/40 dark:bg-slate-900/60 dark:text-emerald-200"
            >
              {togglingConsent ? 'Güncelleniyor...' : 'Geçici Olarak Duraklat'}
            </button>
          </div>
        </AlertBanner>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Sentetik Metinle Gemini Bağlantı Testi
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Model: <strong className="font-mono-tabular">{systemStatus?.geminiModel || 'gemini-3.8-flash'}</strong> ·
              Gerçek öğrenci verisi gönderilmez.
              {systemStatus && !systemStatus.geminiModelValid && systemStatus.geminiModelError && (
                <span className="mt-1 block text-rose-600 dark:text-rose-400">
                  {systemStatus.geminiModelError}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={testing}
            onClick={runSyntheticTest}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
          >
            <Sparkles className="h-4 w-4" />
            <span>{testing ? 'Test Çalıştırılıyor...' : 'Sentetik Testi Çalıştır'}</span>
          </button>
        </div>

        {testErr && (
          <div className="mt-4">
            <AlertBanner variant="error">{testErr}</AlertBanner>
          </div>
        )}

        {testResult && (
          <div className="mt-5 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-950">
            <div className="font-semibold text-emerald-700 dark:text-emerald-400">
              Bağlantı Başarılı · Puan: {testResult.result.totalScore}/100 · Güven: %{Math.round(testResult.result.confidence * 100)} · Kimlik: {testResult.anonymousEvalId}
            </div>
            <p className="text-slate-700 dark:text-slate-300">{testResult.result.overallFeedback}</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function GeneralSettingsPage() {
  const { systemStatus } = useAuth();
  const [logs, setLogs] = useState<
    Array<{
      id: string;
      actorName: string;
      action: string;
      entityType: string;
      entityId: string;
      createdAt: string;
    }>
  >([]);

  useEffect(() => {
    apiRequest<{ logs: typeof logs }>('/api/system/activity-logs')
      .then((res) => setLogs(res.logs))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Genel Ayarlar ve Denetim Kayıtları"
        subtitle="Saat dilimi (Europe/Istanbul), güvenlik şifresi ve öğretmen/öğrenci işlem kayıtları"
        action={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/profil"
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              Güvenlik Şifresini Yenile
            </Link>
            <Link
              to="/sistem-durumu"
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              Bağlantı ve Kurulum Durumu
            </Link>
          </div>
        }
      />

      <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <div className="text-xs text-slate-500">Yerel Saat Dilimi</div>
            <div className="mt-1 font-medium">Europe/Istanbul (tr-TR)</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Sunucu Saati</div>
            <div className="mt-1 font-medium">{systemStatus?.serverTimeIstanbul || '—'}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Veri Depolama Modu</div>
            <div className="mt-1 font-medium">
              {systemStatus?.dataSourceLabel || 'Supabase PostgreSQL'}
            </div>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Son Denetim Kayıtları (Audit Log)</h2>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {logs.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs">
              <div>
                <strong className="text-slate-900 dark:text-slate-100">{l.actorName}</strong> ·{' '}
                <span className="font-mono-tabular text-sky-700 dark:text-sky-400">{l.action}</span> ·{' '}
                <span className="text-slate-500">{l.entityType}</span>
              </div>
              <div className="text-slate-500">{formatTurkishDateTime(l.createdAt)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
