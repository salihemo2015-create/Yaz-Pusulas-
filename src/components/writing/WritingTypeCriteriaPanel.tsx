import React from 'react';
import { BookOpen, Feather, FileText } from 'lucide-react';
import type { WritingType, WritingTypeCriteria } from '../../shared/types';
import { DEFAULT_TYPE_CRITERIA, WRITING_TYPE_LABELS } from '../../shared/validation';

const WRITING_TYPE_META: Record<
  WritingType,
  { subtitle: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  dusunce: {
    subtitle: 'Ana düşünce, paragraf düzeni, kâğıt tertibi ve min. 250 kelime',
    Icon: FileText,
  },
  hikaye: {
    subtitle: 'Serim-düğüm-çözüm, anlatıcı bakış açısı, karakter ve mekân',
    Icon: BookOpen,
  },
  siir: {
    subtitle: 'Kıta sayısı, kafiye / uyak düzeni ve hece ölçüsü kriterleri',
    Icon: Feather,
  },
};

export function WritingTypeCriteriaPanel({
  writingType,
  onChangeWritingType,
  criteria,
  onChangeCriteria,
  readOnly = false,
  title = 'Yazı Türü ve Türe Özel Ölçütler',
}: {
  writingType: WritingType;
  onChangeWritingType?: (type: WritingType) => void;
  criteria?: WritingTypeCriteria;
  onChangeCriteria?: (next: WritingTypeCriteria) => void;
  readOnly?: boolean;
  title?: string;
}) {
  const merged: WritingTypeCriteria = {
    ...DEFAULT_TYPE_CRITERIA[writingType],
    ...(criteria || {}),
  };

  const updateField = <K extends keyof WritingTypeCriteria>(key: K, val: WritingTypeCriteria[K]) => {
    if (!onChangeCriteria) return;
    onChangeCriteria({
      ...merged,
      [key]: val,
    });
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
        <span className="text-xs font-medium text-sky-700 dark:text-sky-400">
          {WRITING_TYPE_LABELS[writingType]}
        </span>
      </div>

      {/* Type Selector (if editable) */}
      {!readOnly && onChangeWritingType && (
        <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
          {(['dusunce', 'hikaye', 'siir'] as const).map((typeKey) => {
            const meta = WRITING_TYPE_META[typeKey];
            const Icon = meta.Icon;
            const active = writingType === typeKey;
            return (
              <button
                key={typeKey}
                type="button"
                onClick={() => onChangeWritingType(typeKey)}
                aria-pressed={active}
                className={`rounded-lg border p-3 text-left transition ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600'
                    : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{WRITING_TYPE_LABELS[typeKey]}</span>
                </div>
                <p
                  className={`mt-1 text-[11px] leading-snug ${
                    active ? 'text-slate-200 dark:text-sky-100' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {meta.subtitle}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {/* Type-Specific Criteria Body */}
      {readOnly ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {writingType === 'siir' && (
            <>
              <ReadOnlyItem label="İstenen Kıta Sayısı" value={`${merged.stanzaCount ?? 3} kıta`} />
              <ReadOnlyItem label="Kafiye / Uyak Düzeni" value={merged.rhymeScheme} />
              <ReadOnlyItem label="Hece Ölçüsü" value={merged.syllableMeter} />
            </>
          )}
          {writingType === 'hikaye' && (
            <>
              <ReadOnlyItem label="Olay Örgüsü" value={merged.plotStructure} />
              <ReadOnlyItem label="Anlatıcı Bakış Açısı" value={merged.narrativePerspective} />
              <ReadOnlyItem label="Karakter ve Mekân" value={merged.characterSetting} />
            </>
          )}
          {writingType === 'dusunce' && (
            <>
              <ReadOnlyItem label="Ana Düşünce / Tez" value={merged.thesisClarity} />
              <ReadOnlyItem label="Paragraf Düzeni" value={merged.paragraphStructure} />
              <ReadOnlyItem label="Kâğıt Düzeni ve Kelime" value={merged.paperLayoutExpectation} />
            </>
          )}
          {merged.customNotes && <ReadOnlyItem label="Ek Ölçüt Notu" value={merged.customNotes} />}
        </div>
      ) : (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          {writingType === 'siir' && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="tc-stanza" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  İstenen Kıta Sayısı
                </label>
                <input
                  id="tc-stanza"
                  type="number"
                  min={1}
                  max={30}
                  value={merged.stanzaCount ?? 3}
                  onChange={(e) => updateField('stanzaCount', Math.max(1, Number(e.target.value) || 1))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="tc-rhyme" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Kafiye / Uyak Düzeni
                </label>
                <input
                  id="tc-rhyme"
                  type="text"
                  value={merged.rhymeScheme || ''}
                  onChange={(e) => updateField('rhymeScheme', e.target.value)}
                  placeholder="Örn. Çapraz (abab) veya Sarma (abba)"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {['Çapraz (abab)', 'Sarma (abba)', 'Düz (aaab)'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => updateField('rhymeScheme', preset)}
                      className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="tc-meter" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Hece Ölçüsü
                </label>
                <input
                  id="tc-meter"
                  type="text"
                  value={merged.syllableMeter || ''}
                  onChange={(e) => updateField('syllableMeter', e.target.value)}
                  placeholder="Örn. 11'li hece ölçüsü"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {["11'li hece", "8'li hece", "7'li hece", 'Serbest ölçü'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => updateField('syllableMeter', preset)}
                      className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {writingType === 'hikaye' && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="tc-plot" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Olay Örgüsü Beklentisi
                </label>
                <input
                  id="tc-plot"
                  type="text"
                  value={merged.plotStructure || ''}
                  onChange={(e) => updateField('plotStructure', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="tc-persp" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Anlatıcı Bakış Açısı
                </label>
                <input
                  id="tc-persp"
                  type="text"
                  value={merged.narrativePerspective || ''}
                  onChange={(e) => updateField('narrativePerspective', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="tc-char" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Karakter ve Mekân
                </label>
                <input
                  id="tc-char"
                  type="text"
                  value={merged.characterSetting || ''}
                  onChange={(e) => updateField('characterSetting', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          {writingType === 'dusunce' && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="tc-thesis" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Ana Düşünce / Tez
                </label>
                <input
                  id="tc-thesis"
                  type="text"
                  value={merged.thesisClarity || ''}
                  onChange={(e) => updateField('thesisClarity', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="tc-para" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Paragraf Düzeni
                </label>
                <input
                  id="tc-para"
                  type="text"
                  value={merged.paragraphStructure || ''}
                  onChange={(e) => updateField('paragraphStructure', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="tc-layout" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Kâğıt Düzeni ve Kelime Şartı
                </label>
                <input
                  id="tc-layout"
                  type="text"
                  value={merged.paperLayoutExpectation || ''}
                  onChange={(e) => updateField('paperLayoutExpectation', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="tc-custom" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              İstenen Özel Ölçüt / Ek Not (İsteğe Bağlı)
            </label>
            <input
              id="tc-custom"
              type="text"
              value={merged.customNotes || ''}
              onChange={(e) => updateField('customNotes', e.target.value)}
              placeholder="Örn. Başlık 20 puan değerindedir, en az 250 kelime ve temiz kâğıt düzeni zorunludur."
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function ReadOnlyItem({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-0.5 text-xs font-medium text-slate-900 dark:text-slate-100">{value}</div>
    </div>
  );
}
