import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Archive, CalendarPlus, Eye, FilePlus2, Lock, Send } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest } from '../../services/api';
import {
  ALL_THINKING_METHOD_KEYS,
  computeTargetDeadlineIso,
  DEFAULT_RUBRICS,
  DEFAULT_TYPE_CRITERIA,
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
  WritingTypeCriteria,
} from '../../shared/types';
import {
  AlertBanner,
  CountdownTimer,
  EmptyState,
  LoadingState,
  PageHeader,
} from '../../components/ui/Primitives';
import { WritingTypeCriteriaPanel } from '../../components/writing/WritingTypeCriteriaPanel';

export function AssignmentManagementPage() {
  const { systemStatus } = useAuth();
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [classFilter, setClassFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [aRes, cRes] = await Promise.all([
        apiRequest<{ assignments: Assignment[] }>('/api/assignments'),
        apiRequest<{ classes: ClassRoom[] }>('/api/classes'),
      ]);
      setAssignments(aRes.assignments);
      setClasses(cRes.classes);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const publishNow = async (a: Assignment) => {
    await apiRequest(`/api/assignments/${a.id}/publish`, { method: 'POST' });
    setMsg(`Ödev yayınlandı (${a.formattingRules.durationDays} günlük hedef teslim süresi başlatıldı).`);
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

  const visibleAssignments = classFilter
    ? assignments.filter((a) => a.classId === classFilter)
    : assignments;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ödev Yönetimi"
        subtitle="Haftalık yazı konularını oluşturun, hedef teslim gününü ve kalan süre kapanış kuralını yönetin"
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
            Tüm Sınıflar ({assignments.length})
          </button>
          {classes.map((c) => {
            const count = assignments.filter((a) => a.classId === c.id).length;
            return (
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
                {c.name} ({count})
              </button>
            );
          })}
        </div>
      )}

      {loading ? (
        <LoadingState label="Ödevler yükleniyor..." />
      ) : visibleAssignments.length === 0 ? (
        <EmptyState
          title="Bu görünümde ödev bulunamadı"
          description="Sınıflarınıza haftalık konu vermek için yeni ödev oluşturun veya farklı bir sınıf seçin."
          action={
            <Link to="/ogretmen/odevler/yeni" className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white dark:bg-sky-600">
              İlk Ödevi Oluştur
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {visibleAssignments.map((a) => (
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
                    {Number(a.formattingRules.closeBeforeMinutes || 0) > 0 && (
                      <span>
                        Otomatik Kapanış: Bitime {a.formattingRules.closeBeforeMinutes} dk kala
                      </span>
                    )}
                    {a.formattingRules.autoClosedAt && (
                      <span className="text-amber-700 dark:text-amber-400">
                        Otomatik Kapatıldı ({formatTurkishDateTime(a.formattingRules.autoClosedAt)})
                      </span>
                    )}
                    {a.status === 'published' && (
                      <CountdownTimer deadlineAt={a.deadlineAt} serverTimeUtc={systemStatus?.serverTimeUtc} />
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {a.status === 'draft' && (
                    <button
                      type="button"
                      onClick={() => publishNow(a)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-sky-600"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Yayınla ({a.formattingRules.durationDays} Gün)</span>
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

function addDaysDateInput(days: number): string {
  const target = new Date(Date.now() + Math.max(1, days) * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(target);
}

export function AssignmentFormPage({ mode }: { mode: 'create' | 'edit' }) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [classId, setClassId] = useState('');
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [extraNotes, setExtraNotes] = useState('');
  const [writingType, setWritingType] = useState<WritingType>('dusunce');
  const [typeCriteria, setTypeCriteria] = useState<WritingTypeCriteria>(DEFAULT_TYPE_CRITERIA.dusunce);
  const [minimumWords, setMinimumWords] = useState(250);
  const [minimumParagraphs, setMinimumParagraphs] = useState(3);
  const [requiredMethods, setRequiredMethods] = useState<ThinkingMethodKey[]>(ALL_THINKING_METHOD_KEYS);
  const [requireTitle, setRequireTitle] = useState(true);
  const [requireIndent, setRequireIndent] = useState(true);
  const [marginMm, setMarginMm] = useState(10);
  const [durationDays, setDurationDays] = useState(6);
  const [targetDateIso, setTargetDateIso] = useState(() => addDaysDateInput(6));
  const [closeBeforeMinutes, setCloseBeforeMinutes] = useState(0);
  const [rankingVisibleToStudents, setRankingVisibleToStudents] = useState(true);
  const [showStudentNamesInRanking, setShowStudentNamesInRanking] = useState(true);
  const [autoPublishAiOnDeadline, setAutoPublishAiOnDeadline] = useState(false);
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
          setSelectedClassIds([clsRes.classes[0].id]);
        }
        if (mode === 'edit' && results[1]) {
          const a = (results[1] as { assignment: Assignment }).assignment;
          setClassId(a.classId);
          setSelectedClassIds([a.classId]);
          setTitle(a.title);
          setDescription(a.description);
          setExtraNotes(a.extraNotes);
          setWritingType(a.writingType);
          setTypeCriteria({
            ...DEFAULT_TYPE_CRITERIA[a.writingType],
            ...(a.formattingRules.typeCriteria || {}),
          });
          setMinimumWords(a.minimumWords);
          setMinimumParagraphs(a.minimumParagraphs);
          setRequiredMethods(a.requiredMethods);
          setRequireTitle(a.formattingRules.requireTitle);
          setRequireIndent(a.formattingRules.requireIndent);
          setMarginMm(a.formattingRules.marginMm);
          setDurationDays(a.formattingRules.durationDays);
          setCloseBeforeMinutes(Number(a.formattingRules.closeBeforeMinutes ?? 0));
          if (a.formattingRules.targetDateIso) {
            setTargetDateIso(a.formattingRules.targetDateIso.slice(0, 10));
          } else if (a.deadlineAt) {
            setTargetDateIso(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date(a.deadlineAt)));
          } else {
            setTargetDateIso(addDaysDateInput(a.formattingRules.durationDays));
          }
          setRankingVisibleToStudents(a.rankingVisibleToStudents);
          setShowStudentNamesInRanking(a.showStudentNamesInRanking);
          setAutoPublishAiOnDeadline(Boolean(a.autoPublishAiOnDeadline));
          setRubric(a.rubric);
        }
      })
      .finally(() => setLoading(false));
  }, [id, mode]);

  const handleWritingTypeChange = (nextType: WritingType) => {
    setWritingType(nextType);
    setTypeCriteria({ ...DEFAULT_TYPE_CRITERIA[nextType] });
    if (nextType === 'siir') {
      setMinimumParagraphs(DEFAULT_TYPE_CRITERIA.siir.stanzaCount ?? 3);
    }
    if (mode === 'create') {
      setRubric(DEFAULT_RUBRICS[nextType]);
    }
  };

  const handleTypeCriteriaChange = (next: WritingTypeCriteria) => {
    setTypeCriteria(next);
    if (writingType === 'siir' && typeof next.stanzaCount === 'number' && next.stanzaCount >= 1) {
      setMinimumParagraphs(next.stanzaCount);
    }
  };

  const toggleMethod = (key: ThinkingMethodKey) => {
    setRequiredMethods((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleTargetClass = (cid: string) => {
    setSelectedClassIds((prev) =>
      prev.includes(cid) ? prev.filter((item) => item !== cid) : [...prev, cid]
    );
  };

  const rubricSum = rubric.reduce((acc, r) => acc + Number(r.maxScore || 0), 0);

  const submitForm = async (publishImmediately: boolean) => {
    setError(null);
    if (mode === 'create' && selectedClassIds.length === 0) {
      setError('En az bir hedef sınıf seçmelisiniz.');
      return;
    }
    if (!validateRubricTotal(rubric)) {
      setError(`Rubrik ölçüt puanlarının toplamı 100 olmalıdır (şu an ${rubricSum}).`);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        classId: mode === 'create' ? selectedClassIds[0] : classId,
        ...(mode === 'create' ? { classIds: selectedClassIds } : {}),
        title,
        description,
        extraNotes,
        writingType,
        minimumWords,
        minimumParagraphs,
        requiredMethods,
        formattingRules: {
          requireTitle,
          requireIndent,
          marginMm,
          durationDays,
          closeBeforeMinutes,
          targetDateIso: targetDateIso || undefined,
          typeCriteria,
        },
        rubric,
        publishImmediately,
        rankingVisibleToStudents,
        showStudentNamesInRanking,
        autoPublishAiOnDeadline,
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
            {writingType === 'siir' ? 'kıta' : 'paragraf'} · Teslim Süresi: {durationDays} gün (Hedef:{' '}
            {formatTurkishDateTime(
              computeTargetDeadlineIso({
                publishedAtIso: new Date().toISOString(),
                durationDays,
                targetDateIso,
              })
            )}
            )
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div>
            {mode === 'create' ? (
              <div>
                <div className="flex items-center justify-between">
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Hedef Sınıflar (Sınıf Ayrımı)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedClassIds(
                        selectedClassIds.length === classes.length ? [] : classes.map((c) => c.id)
                      )
                    }
                    className="text-[11px] font-medium text-sky-700 hover:underline dark:text-sky-400"
                  >
                    {selectedClassIds.length === classes.length ? 'Temizle' : 'Tümünü Seç'}
                  </button>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {classes.map((c) => {
                    const checked = selectedClassIds.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                          checked
                            ? 'border-sky-500 bg-sky-50 text-sky-900 dark:border-sky-500 dark:bg-sky-950/40 dark:text-sky-200'
                            : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTargetClass(c.id)}
                          className="rounded border-slate-300"
                        />
                        <span>{c.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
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
              </>
            )}
          </div>

          <WritingTypeCriteriaPanel
            writingType={writingType}
            onChangeWritingType={handleWritingTypeChange}
            criteria={typeCriteria}
            onChangeCriteria={handleTypeCriteriaChange}
            title="Yazı Türü Seçimi ve İstenen Kriterler (Şiir / Hikâye / Düşünce)"
          />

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
                Kaç Gün Sonra?
              </label>
              <input
                id="asg-days"
                type="number"
                min={1}
                max={30}
                value={durationDays}
                onChange={(e) => {
                  const nextDays = Math.max(1, Math.min(30, Number(e.target.value) || 1));
                  setDurationDays(nextDays);
                  setTargetDateIso(addDaysDateInput(nextDays));
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Hedef Teslim Tarihi & Öğrenci Etkinliğine Bağlı Otomatik Kapatma */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="asg-target-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Hedef Teslim Günü (Takvim)
                </label>
                <input
                  id="asg-target-date"
                  type="date"
                  value={targetDateIso}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTargetDateIso(val);
                    if (val) {
                      const diffDays = Math.max(
                        1,
                        Math.min(
                          30,
                          Math.ceil((Date.parse(`${val}T23:59:00+03:00`) - Date.now()) / (24 * 60 * 60 * 1000))
                        )
                      );
                      setDurationDays(diffDays);
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="asg-close-before" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Bitime Kalan Otomatik Kapatma Süresi (dk)
                </label>
                <input
                  id="asg-close-before"
                  type="number"
                  min={0}
                  max={1440}
                  value={closeBeforeMinutes}
                  onChange={(e) => setCloseBeforeMinutes(Math.max(0, Math.min(1440, Number(e.target.value) || 0)))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {[
                { val: 0, label: 'Tam bitişte (0 dk)' },
                { val: 15, label: '15 dk kala' },
                { val: 30, label: '30 dk kala' },
                { val: 60, label: '60 dk kala' },
                { val: 180, label: '180 dk kala' },
              ].map((preset) => (
                <button
                  key={preset.val}
                  type="button"
                  onClick={() => setCloseBeforeMinutes(preset.val)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                    closeBeforeMinutes === preset.val
                      ? 'border-sky-500 bg-sky-50 text-sky-900 dark:border-sky-500 dark:bg-sky-950/40 dark:text-sky-200'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <p className="mt-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              Planlanan Bitiş:{' '}
              <strong className="text-slate-900 dark:text-slate-100">
                {formatTurkishDateTime(
                  computeTargetDeadlineIso({
                    publishedAtIso: new Date().toISOString(),
                    durationDays,
                    targetDateIso,
                  })
                )}
              </strong>
              . Öğrenciler uygulamayı açtığında sistem kalan süreyi veritabanından kontrol eder; bitime{' '}
              <strong>{closeBeforeMinutes} dakika</strong> veya daha az kaldığında yüklemeyi otomatik kapatır.
            </p>
          </div>

          <div className="flex flex-wrap gap-5 pt-1 text-xs">
            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={requireTitle}
                onChange={(e) => setRequireTitle(e.target.checked)}
              />
              <span>Başlık Zorunlu (20 puan)</span>
            </label>
            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={requireIndent}
                onChange={(e) => setRequireIndent(e.target.checked)}
              />
              <span>Paragraf Girintisi (~1,25 cm)</span>
            </label>
            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={rankingVisibleToStudents}
                onChange={(e) => setRankingVisibleToStudents(e.target.checked)}
              />
              <span>Haftalık Derece Kürsüsünü Öğrencilere Göster</span>
            </label>
            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={showStudentNamesInRanking}
                onChange={(e) => setShowStudentNamesInRanking(e.target.checked)}
              />
              <span>1., 2. ve 3. Sıradaki Öğrenci İsimlerini Göster</span>
            </label>
            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={autoPublishAiOnDeadline}
                onChange={(e) => setAutoPublishAiOnDeadline(e.target.checked)}
              />
              <span>Son teslim tarihi dolduğunda AI ön değerlendirmesini öğrencilere otomatik aç</span>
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
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Her ölçüt 100 üzerinden puanlanır ve buradaki ağırlığa göre genel puana yansır.
            </p>
            <div className="mt-3 space-y-2">
              {rubric.map((r, idx) => (
                <div key={r.key} className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    aria-label={`Ölçüt adı ${idx + 1}`}
                    value={r.name}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setRubric((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, name: nextName } : item))
                      );
                    }}
                    className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50/70 px-2.5 py-1 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  />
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
                    className="w-16 rounded-md border border-slate-300 bg-white px-2 py-1 text-right font-mono-tabular text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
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
                <span>Ödevi Yayınla ({durationDays} Gün Başlat)</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
