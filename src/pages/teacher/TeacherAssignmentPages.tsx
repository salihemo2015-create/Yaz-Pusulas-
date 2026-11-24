import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Archive, CalendarPlus, Eye, FilePlus2, Lock, Send } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest } from '../../services/api';
import {
  ALL_THINKING_METHOD_KEYS,
  DEFAULT_RUBRICS,
  formatTurkishDateTime,
  THINKING_METHODS,
  validateRubricTotal,
  WRITING_TYPE_LABELS,
} from '../../shared/validation';
import type {
  Assignment,
  ClassRoom,
  RubricCriterion,
  ThinkingMethodKey,
  WritingType,
} from '../../shared/types';
import {
  AlertBanner,
  CountdownTimer,
  EmptyState,
  LoadingState,
  PageHeader,
} from '../../components/ui/Primitives';

export function AssignmentManagementPage() {
  const { systemStatus } = useAuth();
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ assignments: Assignment[] }>('/api/assignments');
      setAssignments(res.assignments);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const publishNow = async (id: string) => {
    await apiRequest(`/api/assignments/${id}/publish`, { method: 'POST' });
    setMsg('Ödev yayınlandı ve 6 günlük teslim sayacı başlatıldı.');
    await load();
  };

  const extendDeadline = async (id: string, extraDays: number) => {
    await apiRequest(`/api/assignments/${id}/extend-deadline`, {
      method: 'POST',
      body: JSON.stringify({ extraDays }),
    });
    setMsg(`Teslim süresi ${extraDays} gün uzatıldı.`);
    await load();
  };

  const changeStatus = async (id: string, status: 'closed' | 'archived') => {
    await apiRequest(`/api/assignments/${id}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    setMsg(status === 'closed' ? 'Ödev teslimlere kapatıldı.' : 'Ödev arşivlendi.');
    await load();
  };

  const statusLabels: Record<Assignment['status'], string> = {
    draft: 'Taslak',
    published: 'Yayında',
    closed: 'Süre Doldu / Kapalı',
    archived: 'Arşiv',
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ödev Yönetimi"
        subtitle="Haftalık yazı konularını oluşturun, 6 günlük teslim süresini başlatın, uzatın veya arşivleyin"
        action={
          <Link
            to="/ogretmen/odevler/yeni"
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
          >
            <FilePlus2 className="h-4 w-4" />
            <span>Yeni Ödev Oluştur</span>
          </Link>
        }
      />

      {msg && <AlertBanner variant="success" onClose={() => setMsg(null)}>{msg}</AlertBanner>}

      {loading ? (
        <LoadingState label="Ödevler yükleniyor..." />
      ) : assignments.length === 0 ? (
        <EmptyState
          title="Henüz ödev oluşturulmamış"
          description="Sınıflarınıza haftalık konu vermek için yeni ödev oluşturun."
          action={
            <Link to="/ogretmen/odevler/yeni" className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white dark:bg-sky-600">
              İlk Ödevi Oluştur
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {assignments.map((a) => (
            <div key={a.id} className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{statusLabels[a.status]}</span>
                    <span>·</span>
                    <span>{a.className}</span>
                    <span>·</span>
                    <span>{WRITING_TYPE_LABELS[a.writingType]}</span>
                    <span>·</span>
                    <span>Min. {a.minimumWords} kelime</span>
                  </div>
                  <h2 className="mt-1 font-editorial text-xl font-semibold text-slate-900 dark:text-slate-50">
                    {a.title}
                  </h2>
                  <p className="mt-1 line-clamp-2 text-sm text-slate-600 dark:text-slate-400">{a.description}</p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-4 text-xs text-slate-500">
                    <span>Yayın: {formatTurkishDateTime(a.publishedAt)}</span>
                    <span>Son Teslim: {formatTurkishDateTime(a.deadlineAt)}</span>
                    {a.status === 'published' && (
                      <CountdownTimer deadlineAt={a.deadlineAt} serverTimeUtc={systemStatus?.serverTimeUtc} />
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {a.status === 'draft' && (
                    <button
                      type="button"
                      onClick={() => publishNow(a.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-sky-600"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Yayınla (6 Gün)</span>
                    </button>
                  )}
                  <Link
                    to={`/ogretmen/odevler/${a.id}/sonuclar`}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    Teslimler ve Sonuçlar
                  </Link>
                  <Link
                    to={`/ogretmen/odevler/${a.id}/duzenle`}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    Düzenle
                  </Link>
                  {a.status !== 'archived' && (
                    <button
                      type="button"
                      onClick={() => extendDeadline(a.id, 2)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                      <span>+2 Gün Uzat</span>
                    </button>
                  )}
                  {a.status === 'published' && (
                    <button
                      type="button"
                      onClick={() => changeStatus(a.id, 'closed')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      <span>Kapat</span>
                    </button>
                  )}
                  {a.status !== 'archived' && (
                    <button
                      type="button"
                      onClick={() => changeStatus(a.id, 'archived')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      <span>Arşivle</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AssignmentFormPage({ mode }: { mode: 'create' | 'edit' }) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [classId, setClassId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [extraNotes, setExtraNotes] = useState('');
  const [writingType, setWritingType] = useState<WritingType>('dusunce');
  const [minimumWords, setMinimumWords] = useState(250);
  const [minimumParagraphs, setMinimumParagraphs] = useState(3);
  const [requiredMethods, setRequiredMethods] = useState<ThinkingMethodKey[]>(ALL_THINKING_METHOD_KEYS);
  const [requireTitle, setRequireTitle] = useState(true);
  const [requireIndent, setRequireIndent] = useState(true);
  const [marginMm, setMarginMm] = useState(10);
  const [durationDays, setDurationDays] = useState(6);
  const [rubric, setRubric] = useState<RubricCriterion[]>(DEFAULT_RUBRICS.dusunce);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loaders: Promise<unknown>[] = [apiRequest<{ classes: ClassRoom[] }>('/api/classes')];
    if (mode === 'edit' && id) {
      loaders.push(apiRequest<{ assignment: Assignment }>(`/api/assignments/${id}`));
    }

    Promise.all(loaders)
      .then((results) => {
        const clsRes = results[0] as { classes: ClassRoom[] };
        setClasses(clsRes.classes);
        if (clsRes.classes[0] && mode === 'create') {
          setClassId(clsRes.classes[0].id);
        }
        if (mode === 'edit' && results[1]) {
          const a = (results[1] as { assignment: Assignment }).assignment;
          setClassId(a.classId);
          setTitle(a.title);
          setDescription(a.description);
          setExtraNotes(a.extraNotes);
          setWritingType(a.writingType);
          setMinimumWords(a.minimumWords);
          setMinimumParagraphs(a.minimumParagraphs);
          setRequiredMethods(a.requiredMethods);
          setRequireTitle(a.formattingRules.requireTitle);
          setRequireIndent(a.formattingRules.requireIndent);
          setMarginMm(a.formattingRules.marginMm);
          setDurationDays(a.formattingRules.durationDays);
          setRubric(a.rubric);
        }
      })
      .finally(() => setLoading(false));
  }, [id, mode]);

  const handleWritingTypeChange = (nextType: WritingType) => {
    setWritingType(nextType);
    if (mode === 'create') {
      setRubric(DEFAULT_RUBRICS[nextType]);
    }
  };

  const toggleMethod = (key: ThinkingMethodKey) => {
    setRequiredMethods((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const rubricSum = rubric.reduce((acc, r) => acc + Number(r.maxScore || 0), 0);

  const submitForm = async (publishImmediately: boolean) => {
    setError(null);
    if (!validateRubricTotal(rubric)) {
      setError(`Rubrik ölçüt puanlarının toplamı 100 olmalıdır (şu an ${rubricSum}).`);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        classId,
        title,
        description,
        extraNotes,
        writingType,
        minimumWords,
        minimumParagraphs,
        requiredMethods,
        formattingRules: { requireTitle, requireIndent, marginMm, durationDays },
        rubric,
        publishImmediately,
      };
      if (mode === 'create') {
        await apiRequest('/api/assignments', { method: 'POST', body: JSON.stringify(payload) });
      } else {
        await apiRequest(`/api/assignments/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      }
      navigate('/ogretmen/odevler');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ödev kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState label="Ödev formu hazırlanıyor..." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={mode === 'create' ? 'Yeni Haftalık Ödev Oluştur' : 'Ödevi Düzenle'}
        subtitle="Konu, yazı türü, minimum 250 kelime sınırı, 6 düşünceyi geliştirme yolu ve rubrik ağırlıkları"
        action={
          <button
            type="button"
            onClick={() => setPreviewOpen((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <Eye className="h-4 w-4" />
            <span>{previewOpen ? 'Önizlemeyi Kapat' : 'Yayın Önizlemesi'}</span>
          </button>
        }
      />

      {error && <AlertBanner variant="error">{error}</AlertBanner>}

      {previewOpen && (
        <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-6 dark:border-sky-900/50 dark:bg-sky-950/20">
          <div className="text-xs font-semibold text-sky-700 dark:text-sky-400">Öğrenci Görünümü Önizlemesi</div>
          <h2 className="mt-1 font-editorial text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {title || 'Konu Başlığı'}
          </h2>
          <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">{description || 'Ödev açıklaması...'}</p>
          <div className="mt-3 text-xs text-slate-600 dark:text-slate-400">
            Tür: {WRITING_TYPE_LABELS[writingType]} · Min. {minimumWords} kelime · Min. {minimumParagraphs}{' '}
            {writingType === 'siir' ? 'kıta' : 'paragraf'} · Teslim Süresi: {durationDays} gün
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="asg-class" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Sınıf Seçimi
              </label>
              <select
                id="asg-class"
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="asg-type" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Yazı Türü
              </label>
              <select
                id="asg-type"
                value={writingType}
                onChange={(e) => handleWritingTypeChange(e.target.value as WritingType)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="dusunce">Düşünce Yazısı</option>
                <option value="hikaye">Hikâye</option>
                <option value="siir">Şiir</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="asg-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Konu Başlığı
            </label>
            <input
              id="asg-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Örn. Okumanın Düşünce Dünyamıza Katkıları"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="asg-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Açıklama ve Yönerge
            </label>
            <textarea
              id="asg-desc"
              rows={4}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Öğrencilerden beklenen kapsamı ve dikkat edilecek noktaları açıklayın..."
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="asg-extra" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Ek Açıklamalar (İsteğe Bağlı)
            </label>
            <input
              id="asg-extra"
              type="text"
              value={extraNotes}
              onChange={(e) => setExtraNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label htmlFor="asg-minw" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Min. Kelime
              </label>
              <input
                id="asg-minw"
                type="number"
                min={250}
                value={minimumWords}
                onChange={(e) => setMinimumWords(Math.max(250, Number(e.target.value)))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="asg-minp" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Min. {writingType === 'siir' ? 'Kıta' : 'Paragraf'}
              </label>
              <input
                id="asg-minp"
                type="number"
                min={1}
                value={minimumParagraphs}
                onChange={(e) => setMinimumParagraphs(Math.max(1, Number(e.target.value)))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="asg-margin" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Kenar (mm)
              </label>
              <input
                id="asg-margin"
                type="number"
                min={10}
                max={40}
                value={marginMm}
                onChange={(e) => setMarginMm(Math.max(10, Number(e.target.value)))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="asg-days" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Süre (Gün)
              </label>
              <input
                id="asg-days"
                type="number"
                min={1}
                max={30}
                value={durationDays}
                onChange={(e) => setDurationDays(Math.max(1, Number(e.target.value)))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-5 pt-1 text-xs">
            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={requireTitle}
                onChange={(e) => setRequireTitle(e.target.checked)}
              />
              <span>Başlık Zorunlu</span>
            </label>
            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={requireIndent}
                onChange={(e) => setRequireIndent(e.target.checked)}
              />
              <span>Paragraf Girintisi (~1,25 cm)</span>
            </label>
          </div>
        </div>

        <div className="space-y-5 lg:col-span-5">
          {/* 6 Thinking Methods */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Zorunlu Düşünceyi Geliştirme Yolları
            </h2>
            <div className="mt-3 space-y-2">
              {THINKING_METHODS.map((m) => (
                <label key={m.key} className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={requiredMethods.includes(m.key)}
                    onChange={() => toggleMethod(m.key)}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="text-slate-900 dark:text-slate-100">{m.label}:</strong> {m.description}
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Rubric Weights */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Rubrik Puan Dağılımı</h2>
              <span
                className={`font-mono-tabular text-xs font-semibold ${
                  rubricSum === 100 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                Toplam: {rubricSum} / 100
              </span>
            </div>
            <div className="mt-3 space-y-2">
              {rubric.map((r, idx) => (
                <div key={r.key} className="flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-700 dark:text-slate-300">{r.name}</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    aria-label={`${r.name} puanı`}
                    value={r.maxScore}
                    onChange={(e) => {
                      const nextVal = Math.max(0, Number(e.target.value));
                      setRubric((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, maxScore: nextVal } : item))
                      );
                    }}
                    className="w-20 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-right font-mono-tabular text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              disabled={saving}
              onClick={() => submitForm(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {mode === 'create' ? 'Taslak Olarak Kaydet' : 'Değişiklikleri Kaydet'}
            </button>
            {mode === 'create' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => submitForm(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Ödevi Yayınla (6 Gün Başlat)</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
