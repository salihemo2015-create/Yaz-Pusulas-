import { z } from 'zod';
import type {
  Assignment,
  FormattingRules,
  FormattingStatus,
  RubricCriterion,
  SubmissionStatus,
  ThinkingMethodDefinition,
  ThinkingMethodKey,
  UserRole,
  WritingType,
} from './types';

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

export const DEFAULT_RUBRICS: Record<WritingType, RubricCriterion[]> = {
  dusunce: [
    { key: 'konuya_uygunluk', name: 'Konuya uygunluk', maxScore: 20, description: 'Belirlenen haftalık konuya sadakat ve odaklanma.' },
    { key: 'dusunceyi_gelistirme', name: 'Düşünceyi geliştirme yolları', maxScore: 25, description: 'İstenen düşünceyi geliştirme yollarının anlamlı ve yerinde kullanımı.' },
    { key: 'anlatim_akicilik', name: 'Anlatım ve akıcılık', maxScore: 20, description: 'Türkçe dil bilgisi, yazım kuralları ve cümle akıcılığı.' },
    { key: 'ozgunluk', name: 'Özgünlük', maxScore: 20, description: 'Klişelerden uzak, kişisel ve derinlikli bakış açısı.' },
    { key: 'paragraf_duzeni', name: 'Paragraf düzeni ve bütünlük', maxScore: 15, description: 'Giriş-gelişme-sonuç dengesi ve paragraflar arası geçiş.' },
  ],
  hikaye: [
    { key: 'konuya_uygunluk', name: 'Konuya uygunluk', maxScore: 15, description: 'Hikâyenin verilen temayla bağlantısı.' },
    { key: 'olay_orgusu', name: 'Olay örgüsü', maxScore: 20, description: 'Serim, düğüm ve çözüm bölümlerinin tutarlı kurgusu.' },
    { key: 'karakter_mekan', name: 'Karakter ve mekân', maxScore: 10, description: 'Kahramanların ve ortamın inandırıcı betimlenmesi.' },
    { key: 'ozgunluk_yaraticilik', name: 'Özgünlük ve yaratıcılık', maxScore: 15, description: 'Kurgusal özgünlük ve hayal gücü.' },
    { key: 'anlatim_butunlugu', name: 'Anlatım bütünlüğü', maxScore: 15, description: 'Bakış açısı tutarlılığı ve anlatım düzeni.' },
    { key: 'dil_akicilik', name: 'Dil ve akıcılık', maxScore: 15, description: 'Kelime seçimi, yazım ve noktalama doğruluğu.' },
    { key: 'dusunceyi_gelistirme', name: 'Düşünceyi geliştirme yolları', maxScore: 10, description: 'Anlatım içinde düşünceyi geliştirme yollarının kullanımı.' },
  ],
  siir: [
    { key: 'konuya_uygunluk', name: 'Konuya uygunluk', maxScore: 15, description: 'Şiirin haftalık temayla uyumu.' },
    { key: 'duygu_aktarimi', name: 'Duygu aktarımı', maxScore: 15, description: 'Okuyucuya duygu ve atmosfer hissettirme gücü.' },
    { key: 'ozgunluk', name: 'Özgünlük', maxScore: 15, description: 'Şairane özgünlük ve taze söyleyiş.' },
    { key: 'imge_soz_sanatlari', name: 'İmge ve söz sanatları', maxScore: 15, description: 'İmgeler, benzetmeler ve edebi sanatların başarısı.' },
    { key: 'ahenk_ses_uyumu', name: 'Ahenk ve ses uyumu', maxScore: 15, description: 'Ritim, ölçü, ses tekrarı ve dize akışı.' },
    { key: 'anlam_butunlugu', name: 'Anlam bütünlüğü', maxScore: 15, description: 'Kıtalar arası anlamsal tutarlılık.' },
    { key: 'dusunceyi_gelistirme', name: 'Düşünceyi geliştirme yolları', maxScore: 10, description: 'Şiir dokusu içinde istenen yolların yaratıcı kullanımı.' },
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

// Zod Schemas for AI & API Validation
export const AiCriterionSchema = z.object({
  name: z.string().min(1),
  score: z.number().min(0).max(100),
  maxScore: z.number().min(1).max(100),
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

export const RegisterStudentSchema = z.object({
  fullName: z.string().trim().min(3, 'Gerçek ad ve soyad en az 3 karakter olmalıdır.').max(80),
  email: z.string().trim().email('Geçerli bir e-posta (Gmail) adresi giriniz.'),
  password: z.string().min(8, 'Şifre en az 8 karakter olmalıdır.').max(128),
  studentNumber: z
    .string()
    .trim()
    .min(1, 'Okul numarası giriniz.')
    .max(20, 'Okul numarası en fazla 20 karakter olabilir.'),
  gradeLevel: z.string().trim().min(1, 'Sınıf bilgisi giriniz.').max(30),
  classId: z.string().trim().optional(),
  joinCode: z.string().trim().max(24).optional().default(''),
});

export const LoginSchema = z.object({
  email: z.string().trim().email('Geçerli bir e-posta adresi giriniz.'),
  password: z.string().min(1, 'Şifre giriniz.'),
});

export const BootstrapTeacherSchema = z.object({
  fullName: z.string().trim().min(3, 'Ad ve soyad en az 3 karakter olmalıdır.').max(80),
  email: z.string().trim().email('Geçerli bir e-posta adresi giriniz.'),
  password: z.string().min(8, 'Parola en az 8 karakter olmalıdır.').max(128),
  className: z.string().trim().min(2, 'İlk sınıf adı giriniz.').max(60),
  gradeLevel: z.string().trim().min(1, 'Sınıf seviyesi giriniz.').max(20),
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
});
