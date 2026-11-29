import { z } from 'zod';
import type {
  Assignment,
  CurrentTableReportRow,
  FormattingRules,
  FormattingStatus,
  RankedSubmissionEntry,
  RubricCriterion,
  SubmissionStatus,
  ThinkingMethodDefinition,
  ThinkingMethodKey,
  UserRole,
  WritingType,
  WritingTypeCriteria,
} from './types';

export const ALLOWED_CLASS_NAMES = ['6-A', '6-B', '6-C'] as const;
export type AllowedClassName = (typeof ALLOWED_CLASS_NAMES)[number];
export const FIXED_GRADE_LEVEL = '6. Sınıf';

export function normalizeFixedClassName(value: string | null | undefined): AllowedClassName | null {
  if (!value || typeof value !== 'string') return null;
  const cleaned = value.trim().toUpperCase().replace(/\s+/g, '');
  if (cleaned === '6-A' || cleaned === '6A') return '6-A';
  if (cleaned === '6-B' || cleaned === '6B') return '6-B';
  if (cleaned === '6-C' || cleaned === '6C') return '6-C';
  return null;
}

export function isAllowedClassName(value: string | null | undefined): value is AllowedClassName {
  return normalizeFixedClassName(value) !== null && ALLOWED_CLASS_NAMES.includes(value?.trim().toUpperCase() as AllowedClassName);
}

/**
 * Determines if a student is allowed to see AI/Teacher evaluation results.
 * Results remain hidden until teacher explicitly publishes (`publishedAt !== null`)
 * OR assignment has `autoPublishAiOnDeadline === true` AND deadline has passed / closed.
 */
export function isSubmissionResultVisibleToStudent(params: {
  publishedAt?: string | null;
  autoPublishAiOnDeadline?: boolean | null;
  assignmentStatus?: string | null;
  deadlineAt?: string | null;
  nowMs?: number;
}): boolean {
  if (params.publishedAt && String(params.publishedAt).trim().length > 0) {
    return true;
  }
  if (params.autoPublishAiOnDeadline === true) {
    if (params.assignmentStatus === 'closed') {
      return true;
    }
    if (params.deadlineAt) {
      const deadlineMs = Date.parse(params.deadlineAt);
      if (!Number.isNaN(deadlineMs) && (params.nowMs ?? Date.now()) >= deadlineMs) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Sanitizes Web Push notification payloads so lock-screen alerts never expose PII,
 * emails, student numbers, OTP codes, essays, or unpublished scores.
 */
export function sanitizePushPayload(input: {
  title: string;
  body: string;
  url?: string | null;
  tag?: string | null;
}): { title: string; body: string; url: string; tag: string } {
  const redact = (raw: string) =>
    raw
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[e-posta]')
      .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, '[gizli]')
      .replace(/\b\d{5,}\b/g, '[numara]')
      .replace(/\s+/g, ' ')
      .trim();

  const title = redact(input.title || 'YazıPusulası').slice(0, 80) || 'YazıPusulası';
  const body = redact(input.body || 'Yeni bir bildiriminiz var.').slice(0, 160) || 'Yeni bir bildiriminiz var.';
  const url = input.url && typeof input.url === 'string' && input.url.startsWith('/') ? input.url : '/bildirimler';
  const tag = (input.tag || 'yazipusulasi-notify').replace(/[^a-zA-Z0-9\-_:]/g, '').slice(0, 64) || 'yazipusulasi-notify';

  return { title, body, url, tag };
}

export const THINKING_METHODS: ThinkingMethodDefinition[] = [
  {
    key: 'tanimlama',
    label: 'Tanımlama',
    description: 'Bir kavramın veya varlığın ne olduğunu belirgin özellikleriyle açıklama.',
  },
  {
    key: 'orneklendirme',
    label: 'Örneklendirme',
    description: 'İleri sürülen düşünceyi somut ve konuyla ilişkili örneklerle destekleme.',
  },
  {
    key: 'karsilastirma',
    label: 'Karşılaştırma',
    description: 'İki kavram, durum veya varlık arasındaki benzerlik ya da farklılıkları ortaya koyma.',
  },
  {
    key: 'benzetme',
    label: 'Benzetme',
    description: 'Anlatımı güçlendirmek için aralarında ilgi bulunan iki unsurdan zayıf olanı güçlüye benzetme.',
  },
  {
    key: 'tanik_gosterme',
    label: 'Tanık Gösterme',
    description: 'Düşünceyi inandırıcı kılmak için alanında yetkin bir kişinin sözüne yer verme.',
  },
  {
    key: 'sayisal_veri',
    label: 'Sayısal Verilerden Yararlanma',
    description: 'Araştırma sonuçları, istatistikler veya somut sayısal değerlerle anlatımı kanıtlama.',
  },
];

export const ALL_THINKING_METHOD_KEYS: ThinkingMethodKey[] = THINKING_METHODS.map((m) => m.key);

export const WRITING_TYPE_LABELS: Record<WritingType, string> = {
  dusunce: 'Düşünce Yazısı',
  hikaye: 'Hikâye',
  siir: 'Şiir',
};

export const SUBMISSION_STATUS_LABELS: Record<SubmissionStatus, string> = {
  Draft: 'Taslak',
  Submitted: 'Teslim Edildi',
  'OCR Review': 'OCR İncelemesi Bekliyor',
  'Invalid Word Count': 'Kelime Sayısı Yetersiz',
  'Formatting Review': 'Biçim İncelemesi Gerekli',
  Eligible: 'Değerlendirmeye Uygun',
  'Waiting for Evaluation': 'Değerlendirme Bekliyor',
  'AI Evaluated': 'Yapay Zekâ Değerlendirdi',
  'Teacher Review': 'Öğretmen İncelemesinde',
  Published: 'Sonuç Yayımlandı',
  Reopened: 'Yeniden Açıldı',
};

export const DEFAULT_TYPE_CRITERIA: Record<WritingType, WritingTypeCriteria> = {
  dusunce: {
    thesisClarity: 'Açık ana düşünce ve mantıksal savunma',
    paragraphStructure: 'En az 3 paragraf (giriş, gelişme, sonuç dengesi)',
    paperLayoutExpectation: 'Başlık yazılmalı, minimum 250 kelime, kenar boşluğu ve paragraf girintisi düzenli olmalı',
    customNotes: '',
  },
  hikaye: {
    plotStructure: 'Belirgin serim, düğüm ve çözüm bölümleri',
    narrativePerspective: '1. veya 3. tekil şahıs tutarlı anlatıcı bakış açısı',
    characterSetting: 'Kahramanlar, zaman ve mekân betimlemesi',
    customNotes: '',
  },
  siir: {
    stanzaCount: 3,
    rhymeScheme: 'Çapraz veya sarma uyak (abab / abba) ya da tutarlı ses uyumu',
    syllableMeter: "11'li veya 8'li hece ölçüsü (dizeler arası ölçü uyumu)",
    customNotes: '',
  },
};

export const DEFAULT_RUBRICS: Record<WritingType, RubricCriterion[]> = {
  dusunce: [
    { key: 'baslik', name: 'Başlık Uygunluğu ve Etkisi', maxScore: 20, description: 'Başlığın yazının ana düşüncesini yansıtması ve ilgi çekiciliği.' },
    { key: 'kelime_ve_yapi', name: 'Kelime Sayısı (Min. 250) ve Paragraf Düzeni', maxScore: 15, description: 'En az 250 kelime şartı ve giriş-gelişme-sonuç paragraf bütünlüğü.' },
    { key: 'kagit_duzeni', name: 'Kâğıt Düzeni, Girinti ve Yazım-Noktalama', maxScore: 15, description: 'Kenar boşlukları, paragraf başı girintisi, okunaklılık ve Türkçe imla kuralları.' },
    { key: 'konuya_uygunluk', name: 'Konuya Uygunluk ve Özgünlük', maxScore: 25, description: 'Belirlenen haftalık konuya sadakat, klişelerden uzak derinlikli bakış açısı.' },
    { key: 'dusunceyi_gelistirme', name: 'Düşünceyi Geliştirme Yolları', maxScore: 25, description: 'İstenen düşünceyi geliştirme yollarının anlamlı ve yerinde kullanımı.' },
  ],
  hikaye: [
    { key: 'baslik', name: 'Başlık Uygunluğu ve Etkisi', maxScore: 20, description: 'Başlığın hikâyenin atmosferini ve ana olayını yansıtması.' },
    { key: 'kelime_ve_yapi', name: 'Kelime Sayısı (Min. 250) ve Paragraf Düzeni', maxScore: 15, description: 'En az 250 kelime şartı ve paragraflar arası akış.' },
    { key: 'kagit_duzeni', name: 'Kâğıt Düzeni ve Dil-İmla', maxScore: 10, description: 'Kenar boşluğu, paragraf girintisi, yazım ve noktalama doğruluğu.' },
    { key: 'olay_orgusu', name: 'Olay Örgüsü (Serim-Düğüm-Çözüm)', maxScore: 25, description: 'Olayların merak uyandıran ve tutarlı bir kurguyla ilerlemesi.' },
    { key: 'karakter_mekan', name: 'Karakter, Mekân ve Anlatıcı', maxScore: 15, description: 'Kahramanların, mekânın ve anlatıcı bakış açısının inandırıcı betimlenmesi.' },
    { key: 'dusunceyi_gelistirme', name: 'Özgünlük ve Düşünceyi Geliştirme Yolları', maxScore: 15, description: 'Kurgusal yaratıcılık, benzetme ve betimleme gücü.' },
  ],
  siir: [
    { key: 'baslik', name: 'Başlık Uygunluğu ve Etkisi', maxScore: 20, description: 'Başlığın şiirin duygu dünyasını ve temasını çağrıştırması.' },
    { key: 'kita_sayisi', name: 'Kıta Sayısı ve Dize Düzeni', maxScore: 15, description: 'İstenen kıta sayısına ve dize bütünlüğüne uyulması.' },
    { key: 'kafiye_hece', name: 'Kafiye (Uyak) ve Hece Ölçüsü', maxScore: 25, description: 'Belirlenen kafiye düzeni, redif/uyak ve hece ölçüsü tutarlılığı.' },
    { key: 'kagit_duzeni', name: 'Kâğıt Düzeni ve Yazım Kuralları', maxScore: 10, description: 'Sayfa yerleşimi, dize hizası, okunaklılık ve imla.' },
    { key: 'duygu_imge', name: 'Duygu Aktarımı, İmge ve Söz Sanatları', maxScore: 30, description: 'Şairane özgünlük, imgeler ve söz sanatlarının başarısı.' },
  ],
};

export function validateRubricTotal(rubric: RubricCriterion[]): boolean {
  if (!Array.isArray(rubric) || rubric.length === 0) return false;
  const total = rubric.reduce((acc, item) => acc + Number(item.maxScore || 0), 0);
  return total === 100 && rubric.every((item) => item.maxScore > 0 && item.name.trim().length > 0);
}

/**
 * Unicode-aware Turkish word counter.
 * Title is NOT counted (callers pass body plainText).
 * Handles Turkish characters (ç, ğ, ı, İ, ö, ş, ü), apostrophes (Türkiye'nin), and hyphenated tokens.
 */
export function countTurkishWords(bodyText: string): number {
  if (!bodyText || typeof bodyText !== 'string') return 0;
  const cleaned = bodyText
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
  if (!cleaned) return 0;

  const matches = cleaned.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu);
  return matches ? matches.length : 0;
}

/**
 * Counts meaningful paragraphs (for düşünce / hikâye) or stanzas/kıtalar (for şiir).
 */
export function countParagraphsOrStanzas(bodyText: string, writingType: WritingType): number {
  if (!bodyText || typeof bodyText !== 'string') return 0;
  const normalized = bodyText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return 0;

  if (writingType === 'siir') {
    const stanzas = normalized
      .split(/\n\s*\n+/)
      .map((s) => s.trim())
      .filter((s) => countTurkishWords(s) > 0);
    if (stanzas.length >= 1) {
      return stanzas.length;
    }
  }

  const paragraphs = normalized
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => countTurkishWords(p) > 0);
  return paragraphs.length;
}

export interface SubmissionValidationInput {
  title: string;
  plainText: string;
  writingType: WritingType;
  minimumWords: number;
  minimumParagraphs: number;
  formattingRules: FormattingRules;
  isPhotoSubmission?: boolean;
  ocrConfidence?: number | null;
  ocrConfirmed?: boolean;
  hasIndentInEditor?: boolean;
}

export interface SubmissionValidationOutput {
  wordCount: number;
  missingWords: number;
  paragraphCount: number;
  hasTitle: boolean;
  formattingStatus: FormattingStatus;
  suggestedStatus: SubmissionStatus;
  issues: string[];
  eligible: boolean;
}

export function validateSubmissionRules(input: SubmissionValidationInput): SubmissionValidationOutput {
  const issues: string[] = [];
  const wordCount = countTurkishWords(input.plainText);
  const minWords = Math.max(250, input.minimumWords || 250);
  const missingWords = Math.max(0, minWords - wordCount);
  const paragraphCount = countParagraphsOrStanzas(input.plainText, input.writingType);
  const minParagraphs = Math.max(1, input.minimumParagraphs || 3);
  const hasTitle = input.title.trim().length >= 2;

  if (input.formattingRules.requireTitle && !hasTitle) {
    issues.push('Yazının başlığı bulunmalıdır.');
  }

  if (missingWords > 0) {
    issues.push(
      `Minimum kelime şartı karşılanmadı: ${wordCount} kelime yazıldı, ${minWords} kelime için ${missingWords} kelime eksik.`
    );
  }

  const unitName = input.writingType === 'siir' ? 'kıta' : 'paragraf';
  if (paragraphCount < minParagraphs) {
    issues.push(`En az ${minParagraphs} ${unitName} bulunmalıdır (şu an ${paragraphCount} ${unitName}).`);
  }

  if (input.formattingRules.requireIndent && input.writingType !== 'siir' && input.hasIndentInEditor === false) {
    issues.push('Paragraf başı girintisi uygulanmalıdır.');
  }

  if (input.isPhotoSubmission && !input.ocrConfirmed) {
    issues.push('Fotoğraftan çıkarılan metin öğrenci tarafından gözden geçirilip onaylanmalıdır.');
    return {
      wordCount,
      missingWords,
      paragraphCount,
      hasTitle,
      formattingStatus: 'needs_review',
      suggestedStatus: 'OCR Review',
      issues,
      eligible: false,
    };
  }

  if (missingWords > 0) {
    return {
      wordCount,
      missingWords,
      paragraphCount,
      hasTitle,
      formattingStatus: issues.length > 1 ? 'failed' : 'passed',
      suggestedStatus: 'Invalid Word Count',
      issues,
      eligible: false,
    };
  }

  if (issues.length > 0) {
    return {
      wordCount,
      missingWords,
      paragraphCount,
      hasTitle,
      formattingStatus: input.isPhotoSubmission ? 'needs_review' : 'failed',
      suggestedStatus: 'Formatting Review',
      issues,
      eligible: false,
    };
  }

  if (input.isPhotoSubmission && input.ocrConfidence !== null && input.ocrConfidence !== undefined && input.ocrConfidence < 0.72) {
    return {
      wordCount,
      missingWords,
      paragraphCount,
      hasTitle,
      formattingStatus: 'needs_review',
      suggestedStatus: 'Formatting Review',
      issues: ['El yazısı fotoğrafı perspektif/okunabilirlik açısından öğretmen kontrolüne yönlendirildi.'],
      eligible: true,
    };
  }

  return {
    wordCount,
    missingWords: 0,
    paragraphCount,
    hasTitle,
    formattingStatus: 'passed',
    suggestedStatus: 'Eligible',
    issues: [],
    eligible: true,
  };
}

/**
 * Calculates UTC deadline exactly `durationDays` (default 6) days after publishedAt.
 */
export function calculateDeadlineIso(publishedAtIso: string, durationDays = 6): string {
  const startMs = Date.parse(publishedAtIso);
  if (Number.isNaN(startMs)) {
    throw new Error('Geçersiz yayınlanma tarihi.');
  }
  const deadlineMs = startMs + durationDays * 24 * 60 * 60 * 1000;
  return new Date(deadlineMs).toISOString();
}

/**
 * Calculates exact target deadline ISO from either explicit targetDateIso (e.g. YYYY-MM-DD or ISO string)
 * or durationDays ahead of publishedAtIso. When targetDateIso is date-only (YYYY-MM-DD), sets end-of-day
 * 23:59:00 Europe/Istanbul (+03:00).
 */
export function computeTargetDeadlineIso(params: {
  publishedAtIso: string;
  durationDays?: number;
  targetDateIso?: string | null;
}): string {
  const startMs = Date.parse(params.publishedAtIso);
  if (Number.isNaN(startMs)) {
    throw new Error('Geçersiz yayınlanma tarihi.');
  }
  const rawTarget = params.targetDateIso?.trim();
  if (rawTarget) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawTarget)) {
      const targetMs = Date.parse(`${rawTarget}T23:59:00+03:00`);
      if (!Number.isNaN(targetMs) && targetMs > startMs) {
        return new Date(targetMs).toISOString();
      }
    } else {
      const parsedMs = Date.parse(rawTarget);
      if (!Number.isNaN(parsedMs) && parsedMs > startMs) {
        return new Date(parsedMs).toISOString();
      }
    }
  }
  const safeDays = Math.max(1, Math.min(30, Math.round(params.durationDays || 6)));
  return calculateDeadlineIso(params.publishedAtIso, safeDays);
}

/**
 * Determines whether an active assignment should close automatically based on remaining time
 * vs closeBeforeMinutes buffer (evaluated when students activate/use the app).
 */
export function shouldAutoCloseAssignment(params: {
  status: string;
  deadlineAt: string | null | undefined;
  closeBeforeMinutes?: number | null;
  nowMs?: number;
}): { shouldClose: boolean; remainingMs: number; cutoffMs: number } {
  if (params.status !== 'published' || !params.deadlineAt) {
    return { shouldClose: false, remainingMs: Number.POSITIVE_INFINITY, cutoffMs: 0 };
  }
  const deadlineMs = Date.parse(params.deadlineAt);
  if (Number.isNaN(deadlineMs)) {
    return { shouldClose: false, remainingMs: Number.POSITIVE_INFINITY, cutoffMs: 0 };
  }
  const nowMs = params.nowMs ?? Date.now();
  const safeMinutes = Math.max(0, Math.min(1440, Number(params.closeBeforeMinutes ?? 0) || 0));
  const cutoffMs = safeMinutes * 60_000;
  const remainingMs = deadlineMs - nowMs;
  return {
    shouldClose: remainingMs <= cutoffMs,
    remainingMs,
    cutoffMs,
  };
}

export interface RawCurrentTableEntry {
  studentId: string;
  studentName: string;
  studentNumber: string | null;
  className: string;
  assignmentId: string;
  assignmentTitle: string;
  writingType: WritingType;
  submissionId: string | null;
  submissionTitle: string;
  wordCount: number;
  submissionStatus: SubmissionStatus | null;
  aiScore: number | null;
  teacherScore: number | null;
  submittedAt: string | null;
}

export function buildCurrentTableReportRows(entries: RawCurrentTableEntry[]): CurrentTableReportRow[] {
  const mapped = entries.map((e) => {
    const finalScore =
      e.teacherScore !== null && e.teacherScore !== undefined
        ? e.teacherScore
        : e.aiScore !== null && e.aiScore !== undefined
          ? e.aiScore
          : null;
    const submissionStatusLabel = e.submissionStatus
      ? SUBMISSION_STATUS_LABELS[e.submissionStatus] || e.submissionStatus
      : 'Teslim Edilmedi';
    return {
      studentId: e.studentId,
      studentName: e.studentName,
      studentNumber: e.studentNumber,
      className: e.className,
      assignmentId: e.assignmentId,
      assignmentTitle: e.assignmentTitle,
      writingType: e.writingType,
      submissionId: e.submissionId,
      submissionTitle: e.submissionTitle || (e.submissionId ? 'Başlıksız' : '—'),
      wordCount: e.wordCount,
      submissionStatusLabel,
      aiScore: e.aiScore,
      teacherScore: e.teacherScore,
      finalScore,
      submittedAt: e.submittedAt,
    };
  });

  mapped.sort((a, b) => {
    const clsCmp = a.className.localeCompare(b.className, 'tr');
    if (clsCmp !== 0) return clsCmp;
    const asgCmp = a.assignmentTitle.localeCompare(b.assignmentTitle, 'tr');
    if (asgCmp !== 0) return asgCmp;
    const sa = a.finalScore ?? -1;
    const sb = b.finalScore ?? -1;
    if (sb !== sa) return sb - sa;
    return a.studentName.localeCompare(b.studentName, 'tr');
  });

  let currentAssignmentKey = '';
  let scoredCountInAssignment = 0;
  let lastScore: number | null = null;
  let currentRank = 0;

  return mapped.map((row) => {
    const key = `${row.className}::${row.assignmentId}`;
    if (key !== currentAssignmentKey) {
      currentAssignmentKey = key;
      scoredCountInAssignment = 0;
      lastScore = null;
      currentRank = 0;
    }

    if (row.finalScore === null) {
      return { ...row, rank: null };
    }

    scoredCountInAssignment += 1;
    if (lastScore === null || row.finalScore !== lastScore) {
      currentRank = scoredCountInAssignment;
      lastScore = row.finalScore;
    }
    return { ...row, rank: currentRank };
  });
}

export function isPastDeadline(
  deadlineAtIso: string | null | undefined,
  reopenedUntilIso?: string | null,
  nowMs: number = Date.now()
): boolean {
  if (reopenedUntilIso) {
    const reopenedMs = Date.parse(reopenedUntilIso);
    if (!Number.isNaN(reopenedMs) && nowMs <= reopenedMs) {
      return false;
    }
  }
  if (!deadlineAtIso) return false;
  const deadlineMs = Date.parse(deadlineAtIso);
  if (Number.isNaN(deadlineMs)) return false;
  return nowMs > deadlineMs;
}

export function getCountdownParts(deadlineAtIso: string | null | undefined, nowMs: number = Date.now()) {
  if (!deadlineAtIso) {
    return { expired: true, days: 0, hours: 0, minutes: 0, seconds: 0, totalMs: 0 };
  }
  const diff = Math.max(0, Date.parse(deadlineAtIso) - nowMs);
  if (diff <= 0) {
    return { expired: true, days: 0, hours: 0, minutes: 0, seconds: 0, totalMs: 0 };
  }
  const days = Math.floor(diff / (24 * 60 * 60 * 1000));
  const hours = Math.floor((diff % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  const minutes = Math.floor((diff % (60 * 60 * 1000)) / (60 * 1000));
  const seconds = Math.floor((diff % (60 * 1000)) / 1000);
  return { expired: false, days, hours, minutes, seconds, totalMs: diff };
}

export function formatTurkishDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatTurkishDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/**
 * Standard competition ranking: equal scores ALWAYS receive equal rank (e.g. 1, 2, 2, 4).
 */
export interface RankableItem {
  submissionId: string;
  studentId: string;
  studentName: string;
  title: string;
  wordCount: number;
  aiScore: number | null;
  teacherScore: number | null;
  approved: boolean;
  published: boolean;
}

export function buildRankings(
  items: RankableItem[],
  options: { showStudentNames: boolean; currentUserId?: string; includeUnapproved?: boolean }
) {
  const eligibleItems = items
    .filter((item) => (options.includeUnapproved ? true : item.approved))
    .map((item) => ({
      ...item,
      finalScore: item.teacherScore !== null && item.teacherScore !== undefined ? item.teacherScore : item.aiScore ?? 0,
    }))
    .sort((a, b) => b.finalScore - a.finalScore || a.title.localeCompare(b.title, 'tr'));

  let currentRank = 0;
  let lastScore: number | null = null;

  return eligibleItems.map((item, idx) => {
    if (lastScore === null || item.finalScore !== lastScore) {
      currentRank = idx + 1;
      lastScore = item.finalScore;
    }
    const isCurrentUser = Boolean(options.currentUserId && item.studentId === options.currentUserId);
    const displayName =
      options.showStudentNames || isCurrentUser ? item.studentName : `Öğrenci #${idx + 1}`;
    return {
      rank: currentRank,
      submissionId: item.submissionId,
      studentId: item.studentId,
      displayName,
      title: item.title,
      wordCount: item.wordCount,
      aiScore: item.aiScore,
      teacherScore: item.teacherScore,
      finalScore: item.finalScore,
      approved: item.approved,
      published: item.published,
      isCurrentUser,
    };
  });
}

export function canUserAccessAssignment(
  role: UserRole,
  userId: string,
  userClassIds: string[],
  assignment: Pick<Assignment, 'teacherId' | 'classId' | 'status'>
): boolean {
  if (role === 'admin') return true;
  if (role === 'teacher') return assignment.teacherId === userId;
  return (
    (assignment.status === 'published' || assignment.status === 'closed') &&
    userClassIds.includes(assignment.classId)
  );
}

export type ScoreBandKey = 'bad' | 'medium' | 'good';

export function getScoreBand(scoreOutOf100: number): {
  key: ScoreBandKey;
  label: 'Kötü' | 'Orta' | 'İyi';
  range: string;
  description: string;
} {
  const safe = Math.max(0, Math.min(100, Math.round(Number(scoreOutOf100) || 0)));
  if (safe < 50) {
    return {
      key: 'bad',
      label: 'Kötü',
      range: '0 – 50',
      description: 'Temel ölçütler, başlık, kelime sayısı veya kâğıt düzeni geliştirilmeli.',
    };
  }
  if (safe < 70) {
    return {
      key: 'medium',
      label: 'Orta',
      range: '50 – 70',
      description: 'Ana yapı mevcut; ancak derinlik, düzen veya teknik kullanım güçlendirilmeli.',
    };
  }
  return {
    key: 'good',
    label: 'İyi',
    range: '70 – 100',
    description: 'Başlık, kâğıt düzeni, tür ölçütleri ve anlatım başarıyla karşılandı.',
  };
}

export function buildWeeklyPodium(entries: RankedSubmissionEntry[]): {
  firsts: RankedSubmissionEntry[];
  seconds: RankedSubmissionEntry[];
  thirds: RankedSubmissionEntry[];
} {
  return {
    firsts: entries.filter((e) => e.rank === 1),
    seconds: entries.filter((e) => e.rank === 2),
    thirds: entries.filter((e) => e.rank === 3),
  };
}

export const WritingTypeCriteriaSchema = z
  .object({
    stanzaCount: z.number().int().min(1).max(30).optional(),
    rhymeScheme: z.string().trim().max(240).optional(),
    syllableMeter: z.string().trim().max(240).optional(),
    plotStructure: z.string().trim().max(240).optional(),
    narrativePerspective: z.string().trim().max(240).optional(),
    characterSetting: z.string().trim().max(240).optional(),
    thesisClarity: z.string().trim().max(240).optional(),
    paragraphStructure: z.string().trim().max(240).optional(),
    paperLayoutExpectation: z.string().trim().max(240).optional(),
    customNotes: z.string().trim().max(1000).optional(),
  })
  .optional();

// Zod Schemas for AI & API Validation
export const AiCriterionSchema = z.object({
  name: z.string().min(1),
  score: z.number().min(0).max(100),
  maxScore: z.number().min(1).max(100),
  percentScore: z.number().min(0).max(100).optional(),
  deductionReason: z.string().optional(),
  reason: z.string().min(1),
  evidence: z.string(),
});

export const AiThinkingMethodSchema = z.object({
  name: z.string().min(1),
  found: z.boolean(),
  quality: z.enum(['good', 'partial', 'weak', 'missing']),
  evidence: z.string(),
  explanation: z.string().min(1),
  confidence: z.number().min(0).max(1).optional(),
});

export const AiEvaluationSchema = z.object({
  eligible: z.boolean(),
  totalScore: z.number().min(0).max(100),
  confidence: z.number().min(0).max(1),
  criteria: z.array(AiCriterionSchema).min(1),
  thinkingMethods: z.array(AiThinkingMethodSchema),
  strengths: z.array(z.string()),
  improvements: z.array(z.string()),
  overallFeedback: z.string().min(1),
});

export const OcrResultSchema = z.object({
  readable: z.boolean(),
  confidence: z.number().min(0).max(1),
  extractedTitle: z.string(),
  paragraphs: z.array(z.string()),
  rawText: z.string(),
  readabilityIssues: z.array(z.string()),
  formattingObservation: z.object({
    hasTitle: z.boolean(),
    estimatedMarginOk: z.boolean(),
    estimatedIndentOk: z.boolean(),
    perspectiveWarning: z.boolean(),
    note: z.string(),
  }),
});

export const AiVisionCombinedEvaluationSchema = AiEvaluationSchema.extend({
  readable: z.boolean().optional().default(true),
  extractedTitle: z.string().optional().default(''),
  paragraphs: z.array(z.string()).optional().default([]),
  rawText: z.string().optional().default(''),
  readabilityIssues: z.array(z.string()).optional().default([]),
  formattingObservation: z
    .object({
      hasTitle: z.boolean(),
      estimatedMarginOk: z.boolean(),
      estimatedIndentOk: z.boolean(),
      perspectiveWarning: z.boolean(),
      note: z.string(),
    })
    .optional(),
});

export const RegisterStudentSchema = z.object({
  fullName: z.string().trim().min(3, 'Gerçek ad ve soyad en az 3 karakter olmalıdır.').max(80),
  email: z.string().trim().email('Geçerli bir e-posta (Gmail) adresi giriniz.'),
  password: z.string().min(8, 'Şifre en az 8 karakter olmalıdır.').max(128),
  studentNumber: z
    .string()
    .trim()
    .min(1, 'Okul numarası giriniz.')
    .max(20, 'Okul numarası en fazla 20 karakter olabilir.'),
  gradeLevel: z.enum(ALLOWED_CLASS_NAMES, {
    message: 'Kayıt yalnızca 6-A, 6-B veya 6-C sınıfına yapılabilir.',
  }),
  classId: z.string().trim().optional(),
  joinCode: z.string().trim().max(24).optional().default(''),
});

export const LoginSchema = z.object({
  email: z.string().trim().email('Geçerli bir e-posta adresi giriniz.'),
  password: z.string().min(1, 'Şifre giriniz.'),
  classId: z.string().trim().optional(),
});

export const BootstrapTeacherSchema = z.object({
  fullName: z.string().trim().min(3, 'Ad ve soyad en az 3 karakter olmalıdır.').max(80),
  email: z.string().trim().email('Geçerli bir e-posta adresi giriniz.'),
  password: z.string().min(8, 'Parola en az 8 karakter olmalıdır.').max(128),
  className: z.enum(ALLOWED_CLASS_NAMES).optional().default('6-A'),
  gradeLevel: z.string().trim().max(20).optional().default(FIXED_GRADE_LEVEL),
  bootstrapSecret: z.string().trim().min(1, 'Kurulum gizli anahtarı (TEACHER_BOOTSTRAP_SECRET) zorunludur.'),
});

export const CreateAssignmentSchema = z.object({
  classId: z.string().min(1, 'Sınıf seçimi zorunludur.'),
  classIds: z.array(z.string().min(1)).optional(),
  title: z.string().trim().min(4, 'Konu başlığı en az 4 karakter olmalıdır.').max(160),
  description: z.string().trim().min(10, 'Açıklama en az 10 karakter olmalıdır.').max(4000),
  extraNotes: z.string().max(2000).optional().default(''),
  writingType: z.enum(['dusunce', 'hikaye', 'siir']),
  minimumWords: z.number().int().min(250, 'Minimum kelime sayısı 250 altındaysa kabul edilemez.').max(5000),
  minimumParagraphs: z.number().int().min(1).max(30),
  requiredMethods: z.array(z.enum(['tanimlama', 'orneklendirme', 'karsilastirma', 'benzetme', 'tanik_gosterme', 'sayisal_veri'])),
  formattingRules: z.object({
    requireTitle: z.boolean(),
    requireIndent: z.boolean(),
    marginMm: z.number().int().min(10).max(40),
    durationDays: z.number().int().min(1).max(30).default(6),
    closeBeforeMinutes: z.number().int().min(0).max(1440).optional().default(0),
    targetDateIso: z.string().trim().max(40).optional(),
    typeCriteria: WritingTypeCriteriaSchema,
  }),
  rubric: z.array(
    z.object({
      key: z.string().min(1),
      name: z.string().min(1),
      maxScore: z.number().int().min(1).max(100),
      description: z.string(),
    })
  ),
  publishImmediately: z.boolean().optional().default(false),
  rankingVisibleToStudents: z.boolean().optional().default(true),
  showStudentNamesInRanking: z.boolean().optional().default(true),
  autoPublishAiOnDeadline: z.boolean().optional().default(false),
});

export const TeacherLoginSchema = z.object({
  email: z.string().trim().email('Geçerli bir Gmail / e-posta adresi giriniz.'),
  password: z.string().min(8, 'Şifre en az 8 karakter olmalıdır.').max(128),
});

export const TeacherResetPasswordSchema = z.object({
  email: z.string().trim().email('Geçerli bir Gmail / e-posta adresi giriniz.'),
  bootstrapSecret: z.string().trim().min(1, 'Öğretmen güvenlik anahtarı (TEACHER_BOOTSTRAP_SECRET) zorunludur.'),
  newPassword: z.string().min(8, 'Yeni şifre en az 8 karakter olmalıdır.').max(128),
});

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Mevcut şifrenizi giriniz.'),
  newPassword: z.string().min(8, 'Yeni şifre en az 8 karakter olmalıdır.').max(128),
});

export const DemoEvaluateSchema = z.object({
  writingType: z.enum(['dusunce', 'hikaye', 'siir']).default('dusunce'),
  assignmentTitle: z.string().trim().min(2).max(160).optional().default('Serbest Anlık Okuma ve Değerlendirme'),
  assignmentDescription: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .default('Yazının başlığı, kâğıt düzeni, kelime/kıta şartı, tür ölçütleri ve düşünceyi geliştirme yolları açısından 100 üzerinden değerlendirmesi.'),
  essayTitle: z.string().trim().min(2, 'Yazı başlığı en az 2 karakter olmalıdır.').max(160),
  essayBody: z.string().trim().min(30, 'Anlık AI değerlendirmesi için en az 30 karakterlik bir metin giriniz.').max(25000),
  typeCriteria: WritingTypeCriteriaSchema,
  paperLayoutNote: z.string().trim().max(500).optional(),
  rubric: z
    .array(
      z.object({
        key: z.string().min(1),
        name: z.string().min(1),
        maxScore: z.number().int().min(1).max(100),
        description: z.string(),
      })
    )
    .optional(),
});

export const AiChatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'model']),
        text: z.string().trim().min(1).max(6000),
      })
    )
    .min(1, 'Lütfen bir mesaj yazınız.')
    .max(30),
  writingType: z.enum(['dusunce', 'hikaye', 'siir']).optional(),
  assignmentTitle: z.string().trim().max(200).optional(),
  typeCriteria: WritingTypeCriteriaSchema,
  currentDraftSnippet: z.string().trim().max(4000).optional(),
});

export const ForgotPasswordOtpSchema = z.object({
  email: z.string().trim().email('Geçerli bir e-posta (Gmail) adresi giriniz.'),
});

export const VerifyOtpResetPasswordSchema = z.object({
  email: z.string().trim().email('Geçerli bir e-posta adresi giriniz.'),
  token: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'E-posta ile gelen 6 haneli doğrulama kodunu giriniz.'),
  password: z.string().min(8, 'Yeni şifre en az 8 karakter olmalıdır.').max(128),
});

export const UserPreferencesSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  pushEnabled: z.boolean().optional(),
  assignmentReminders: z.boolean().optional(),
  resultNotifications: z.boolean().optional(),
  teacherAnnouncements: z.boolean().optional(),
  fontScale: z.enum(['normal', 'large']).optional(),
  highContrast: z.boolean().optional(),
  reducedMotion: z.boolean().optional(),
});

export const PushSubscriptionSchema = z.object({
  endpoint: z.string().url('Geçersiz push uç noktası.').max(2048),
  keys: z.object({
    p256dh: z.string().min(10).max(512),
    auth: z.string().min(6).max(256),
  }),
});

export const TeacherAnnouncementSchema = z.object({
  targetClass: z.enum(['all', '6-A', '6-B', '6-C']),
  title: z.string().trim().min(3, 'Duyuru başlığı en az 3 karakter olmalıdır.').max(120),
  message: z.string().trim().min(5, 'Duyuru metni en az 5 karakter olmalıdır.').max(1000),
});

export const EmergencyReasonSchema = z
  .string()
  .trim()
  .min(5, 'Güvenlik işlemi için en az 5 karakterlik gerekçe girmelisiniz.')
  .max(500);


