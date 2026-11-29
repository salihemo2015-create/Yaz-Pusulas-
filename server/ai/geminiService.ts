import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import {
  AiEvaluationSchema,
  AiVisionCombinedEvaluationSchema,
  OcrResultSchema,
  THINKING_METHODS,
  WRITING_TYPE_LABELS,
} from '../../src/shared/validation';
import type {
  AiEvaluationResult,
  RubricCriterion,
  ThinkingMethodKey,
  WritingType,
  WritingTypeCriteria,
} from '../../src/shared/types';

export const EVALUATION_PROMPT_VERSION = 'v1.2-tr';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

export const ALLOWED_GEMINI_MODELS = [
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-4-carbon',
] as const;

const ALLOWED_MODEL_SET = new Set<string>(ALLOWED_GEMINI_MODELS);

export function getGeminiModelConfig(): {
  modelId: string;
  valid: boolean;
  error: string | null;
} {
  const raw = process.env.GEMINI_MODEL?.trim();
  if (!raw) {
    return { modelId: DEFAULT_GEMINI_MODEL, valid: true, error: null };
  }
  if (!ALLOWED_MODEL_SET.has(raw)) {
    return {
      modelId: raw,
      valid: false,
      error: `Geçersiz GEMINI_MODEL ayarı: "${raw}". Desteklenen modeller: ${ALLOWED_GEMINI_MODELS.join(', ')}.`,
    };
  }
  return { modelId: raw, valid: true, error: null };
}

export function getConfiguredGeminiModel(): string {
  return getGeminiModelConfig().modelId;
}

const FALLBACK_GEMINI_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;
let runtimeAiConsentOverride: boolean | null = null;

export function setAiDataProcessingOverride(value: boolean | null): void {
  runtimeAiConsentOverride = value;
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function isAiDataProcessingApproved(): boolean {
  if (runtimeAiConsentOverride !== null) {
    return runtimeAiConsentOverride;
  }
  const raw = process.env.AI_DATA_PROCESSING_APPROVED?.trim().toLowerCase();
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return false;
}

function isModelUnavailableError(err: unknown): boolean {
  const rawMsg = err instanceof Error ? err.message : String(err || '');
  const lower = rawMsg.toLowerCase();
  return (
    lower.includes('not found') ||
    lower.includes('404') ||
    lower.includes('is not supported')
  );
}

function isTransientGeminiError(err: unknown): boolean {
  const rawMsg = err instanceof Error ? err.message : String(err || '');
  const lower = rawMsg.toLowerCase();
  return (
    lower.includes('429') ||
    lower.includes('500') ||
    lower.includes('502') ||
    lower.includes('503') ||
    lower.includes('504') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('resource_exhausted') ||
    lower.includes('timeout') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed')
  );
}

export async function withGeminiRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts && isTransientGeminiError(err)) {
        const delayMs = 800 * Math.pow(2, attempt - 1);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY tanımlı değil. Lütfen sunucu ortam değişkenlerinden API anahtarını ekleyin.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiErrorMessage(err: unknown, modelId: string): string {
  const rawMsg = err instanceof Error ? err.message : String(err || 'Bilinmeyen hata');
  const lower = rawMsg.toLowerCase();

  if (lower.includes('not found') || lower.includes('404') || lower.includes('is not supported')) {
    return `Seçili Gemini modeli (${modelId}) şu anda kullanılamıyor veya API hesabınızda desteklenmiyor. Lütfen GEMINI_MODEL ayarını kontrol edin.`;
  }
  if (lower.includes('api key') || lower.includes('permission') || lower.includes('401') || lower.includes('403')) {
    return `Gemini API anahtarı geçersiz veya yetkisiz (${modelId}). Lütfen sunucu GEMINI_API_KEY ayarını doğrulayın.`;
  }
  if (lower.includes('quota') || lower.includes('429') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return `Gemini API kullanım kotası veya hız sınırı aşıldı (${modelId}). Kısa süre sonra yeniden deneyin.`;
  }
  return `Yapay zekâ yanıtı alınamadı (${modelId}): ${rawMsg}`;
}

function buildSystemInstruction(writingType: WritingType): string {
  const typeGuidance: Record<WritingType, string> = {
    dusunce:
      'Bu metin bir DÜŞÜNCE YAZISIDIR. Tez-antitez tutarlılığı, kanıtların ikna ediciliği, paragraflar arası mantıksal geçiş ve bilgi/düşünce derinliği esas alınmalıdır.',
    hikaye:
      'Bu metin bir HİKÂYE (öykü) çalışmasıdır. Olay örgüsü (serim-düğüm-çözüm), karakter ve mekân betimlemesi, anlatım bütünlüğü ve kurgusal özgünlük esas alınmalıdır.',
    siir:
      'Bu metin bir ŞİİR çalışmasıdır. Duygu aktarımı, imge ve söz sanatları, ses uyumu/ahenk, kıta bütünlüğü ve söyleyiş özgünlüğü esas alınmalıdır.',
  };

  return [
    'Sen kıdemli bir Türk Dili ve Edebiyatı değerlendirme uzmanısın.',
    typeGuidance[writingType],
    'Değerlendirme ilkelerin:',
    '1. Adalet ve tarafsızlık: Öğrencinin kimliğini bilmiyorsun ve yalnızca metnin niteliğini değerlendiriyorsun.',
    '2. Uzunluk veya süslü kelime önyargısı yok: Sırf uzun olduğu veya süslü kelimeler içerdiği için yüksek puan verme.',
    '3. Kanıt zorunluluğu: Kanıt (evidence) alanına YALNIZCA öğrencinin metninde birebir geçen kısa bir alıntı yaz. Metinde olmayan tek bir kelime veya cümle dahi uydurma.',
    '4. Altı düşünceyi geliştirme yolunu tek tek analiz et: Sadece anahtar kelime geçmesi yetmez; yöntemin anlamlı biçimde işlenip işlenmediğini kontrol et.',
    '5. Emin olmadığın durumlarda confidence değerini düşük bildir (ör. 0.45 - 0.65).',
    '6. Yanıtını yalnızca belirtilen JSON şemasında ver; thinkingMethods[*].quality alanı mutlaka "good", "partial", "weak" veya "missing" değerlerinden biri olmalıdır.',
  ].join('\n');
}

function formatTypeCriteriaSpec(writingType: WritingType, criteria?: WritingTypeCriteria): string {
  if (!criteria) return 'Standart tür ölçütleri uygulanacaktır.';
  const lines: string[] = [];
  if (writingType === 'siir') {
    if (criteria.stanzaCount) lines.push(`- İstenen Kıta Sayısı: En az ${criteria.stanzaCount} kıta`);
    if (criteria.rhymeScheme) lines.push(`- Kafiye / Uyak Ölçütü: ${criteria.rhymeScheme}`);
    if (criteria.syllableMeter) lines.push(`- Hece Ölçüsü: ${criteria.syllableMeter}`);
  } else if (writingType === 'hikaye') {
    if (criteria.plotStructure) lines.push(`- Olay Örgüsü: ${criteria.plotStructure}`);
    if (criteria.narrativePerspective) lines.push(`- Anlatıcı Bakış Açısı: ${criteria.narrativePerspective}`);
    if (criteria.characterSetting) lines.push(`- Karakter ve Mekân: ${criteria.characterSetting}`);
  } else {
    if (criteria.thesisClarity) lines.push(`- Ana Düşünce / Tez: ${criteria.thesisClarity}`);
    if (criteria.paragraphStructure) lines.push(`- Paragraf Düzeni: ${criteria.paragraphStructure}`);
    if (criteria.paperLayoutExpectation) lines.push(`- Kâğıt ve Biçim Beklentisi: ${criteria.paperLayoutExpectation}`);
  }
  if (criteria.customNotes) lines.push(`- Öğretmen Özel Notu: ${criteria.customNotes}`);
  return lines.length > 0 ? lines.join('\n') : 'Standart tür ölçütleri uygulanacaktır.';
}

export async function evaluateEssayWithGemini(params: {
  assignmentTitle: string;
  assignmentDescription: string;
  writingType: WritingType;
  requiredMethods: ThinkingMethodKey[];
  rubric: RubricCriterion[];
  essayTitle: string;
  essayBody: string;
  typeCriteria?: WritingTypeCriteria;
  paperLayoutNote?: string;
  isSyntheticTest?: boolean;
}): Promise<{
  anonymousEvalId: string;
  modelId: string;
  result: AiEvaluationResult;
}> {
  if (!params.isSyntheticTest && !isAiDataProcessingApproved()) {
    throw new Error(
      'Yapay zekâ veri işleme izni (AI_DATA_PROCESSING_APPROVED=true) etkin değil. Gerçek öğrenci yazıları gizlilik gereği Gemini API’ye gönderilmedi.'
    );
  }

  const modelConfig = getGeminiModelConfig();
  if (!modelConfig.valid) {
    throw new Error(modelConfig.error!);
  }

  const ai = getAiClient();
  const anonymousEvalId = `eval-${crypto.randomUUID().slice(0, 12)}`;

  const methodLabels = params.requiredMethods
    .map((key) => THINKING_METHODS.find((m) => m.key === key))
    .filter(Boolean)
    .map((m) => `- ${m!.label}: ${m!.description}`)
    .join('\n');

  const rubricSpec = params.rubric
    .map((r) => `- ${r.name} (Ağırlık / Azami Puan: ${r.maxScore}): ${r.description}`)
    .join('\n');

  const prompt = [
    `Değerlendirme Kimliği (Anonim): ${anonymousEvalId}`,
    `Yazı Türü: ${WRITING_TYPE_LABELS[params.writingType]}`,
    `Haftalık Konu Başlığı: ${params.assignmentTitle}`,
    `Öğretmen Yönergesi: ${params.assignmentDescription}`,
    '',
    'Seçili Yazı Türüne Özel Ölçütler:',
    formatTypeCriteriaSpec(params.writingType, params.typeCriteria),
    ...(params.paperLayoutNote ? ['', `Kâğıt / Biçim Notu: ${params.paperLayoutNote}`] : []),
    '',
    'Değerlendirme Ölçütleri (Her ölçüt için 0-100 arası percentScore ver ve ağırlıklı score hesapla; puan kırma sebebini deductionReason alanında açıkça yaz):',
    rubricSpec,
    '',
    'Puan Cetveli Referansı: 0-50 Kötü | 50-70 Orta | 70-100 İyi',
    '',
    'İncelenecek Düşünceyi Geliştirme Yolları:',
    methodLabels,
    '',
    '--- ÖĞRENCİ YAZISI BAŞLANGIÇ ---',
    `Başlık: ${params.essayTitle}`,
    '',
    params.essayBody,
    '--- ÖĞRENCİ YAZISI BİTİŞ ---',
  ].join('\n');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      eligible: { type: Type.BOOLEAN },
      totalScore: { type: Type.INTEGER },
      confidence: { type: Type.NUMBER },
      criteria: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            score: { type: Type.INTEGER },
            maxScore: { type: Type.INTEGER },
            percentScore: { type: Type.INTEGER },
            deductionReason: { type: Type.STRING },
            reason: { type: Type.STRING },
            evidence: { type: Type.STRING },
          },
          required: ['name', 'score', 'maxScore', 'percentScore', 'deductionReason', 'reason', 'evidence'],
        },
      },
      thinkingMethods: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            found: { type: Type.BOOLEAN },
            quality: { type: Type.STRING, enum: ['good', 'partial', 'weak', 'missing'] },
            evidence: { type: Type.STRING },
            explanation: { type: Type.STRING },
            confidence: { type: Type.NUMBER },
          },
          required: ['name', 'found', 'quality', 'evidence', 'explanation'],
        },
      },
      strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
      improvements: { type: Type.ARRAY, items: { type: Type.STRING } },
      overallFeedback: { type: Type.STRING },
    },
    required: [
      'eligible',
      'totalScore',
      'confidence',
      'criteria',
      'thinkingMethods',
      'strengths',
      'improvements',
      'overallFeedback',
    ],
  };

  const candidateModels = [
    modelConfig.modelId,
    ...FALLBACK_GEMINI_MODELS.filter((m) => m !== modelConfig.modelId),
  ];

  let lastError: unknown = null;
  let lastModelId = modelConfig.modelId;

  for (let i = 0; i < candidateModels.length; i++) {
    const activeModelId = candidateModels[i];
    lastModelId = activeModelId;
    try {
      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: activeModelId,
          contents: prompt,
          config: {
            systemInstruction: buildSystemInstruction(params.writingType),
            responseMimeType: 'application/json',
            responseSchema,
          },
        })
      );

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('Gemini boş yanıt döndürdü.');
      }

      const parsedJson = JSON.parse(rawText) as Record<string, unknown>;
      if (Array.isArray(parsedJson?.thinkingMethods)) {
        parsedJson.thinkingMethods = parsedJson.thinkingMethods.map((item) => {
          if (!item || typeof item !== 'object') return item;
          const m = item as Record<string, unknown>;
          const rawQ = String(m.quality ?? '').trim().toLowerCase();
          let normalizedQuality: 'good' | 'partial' | 'weak' | 'missing' = m.found ? 'partial' : 'missing';
          if (['good', 'iyi', 'güçlü', 'guclu', 'başarılı', 'basarili', 'yeterli', 'strong', 'high'].includes(rawQ)) {
            normalizedQuality = 'good';
          } else if (['partial', 'kısmi', 'kismi', 'orta', 'medium', 'moderate'].includes(rawQ)) {
            normalizedQuality = 'partial';
          } else if (['weak', 'zayıf', 'zayif', 'düşük', 'dusuk', 'low'].includes(rawQ)) {
            normalizedQuality = 'weak';
          } else if (['missing', 'yok', 'eksik', 'bulunamadı', 'bulunamadi', 'none'].includes(rawQ)) {
            normalizedQuality = 'missing';
          }
          return {
            ...m,
            quality: normalizedQuality,
            explanation: String(m.explanation || '').trim() || 'Değerlendirme notu sağlandı.',
          };
        });
      }
      const validated = AiEvaluationSchema.parse(parsedJson);

      const boundedCriteria = validated.criteria.map((c, idx) => {
        const expectedMax = params.rubric[idx]?.maxScore ?? c.maxScore;
        const rawPct =
          c.percentScore !== undefined && !Number.isNaN(c.percentScore)
            ? Math.max(0, Math.min(100, Math.round(c.percentScore)))
            : Math.max(0, Math.min(100, Math.round((c.score / Math.max(1, expectedMax)) * 100)));
        const weightedScore = Math.max(0, Math.min(expectedMax, Math.round((rawPct / 100) * expectedMax)));
        const deduction =
          (c.deductionReason || '').trim() ||
          (rawPct < 100 ? c.reason : 'Ölçüt eksiksiz karşılandığı için puan kırılmadı.');
        return {
          ...c,
          maxScore: expectedMax,
          score: weightedScore,
          percentScore: rawPct,
          deductionReason: deduction,
        };
      });
      const sumScore = Math.min(
        100,
        Math.max(
          0,
          boundedCriteria.reduce((acc, c) => acc + c.score, 0)
        )
      );

      return {
        anonymousEvalId,
        modelId: activeModelId,
        result: {
          ...validated,
          totalScore: sumScore,
          criteria: boundedCriteria,
        },
      };
    } catch (err) {
      lastError = err;
      if (i < candidateModels.length - 1 && isModelUnavailableError(err)) {
        continue;
      }
      break;
    }
  }

  throw new Error(formatGeminiErrorMessage(lastError, lastModelId));
}

export async function extractHandwritingOcr(params: {
  images: Array<{ buffer: Buffer; mimeType: 'image/jpeg' | 'image/png'; pageNumber: 1 | 2 }>;
  isSyntheticTest?: boolean;
}) {
  if (!params.isSyntheticTest && !isAiDataProcessingApproved()) {
    throw new Error(
      'Yapay zekâ veri işleme izni (AI_DATA_PROCESSING_APPROVED=true) etkin değil. Fotoğraf OCR için onay gereklidir veya metni doğrudan düzenleyebilirsiniz.'
    );
  }

  const modelConfig = getGeminiModelConfig();
  if (!modelConfig.valid) {
    throw new Error(modelConfig.error!);
  }

  const ai = getAiClient();

  const parts = [
    ...params.images.map((img) => ({
      inlineData: {
        mimeType: img.mimeType,
        data: img.buffer.toString('base64'),
      },
    })),
    {
      text: [
        'Bu el yazısı veya kâğıt sayfası fotoğraflarını sırayla (1. sayfa, varsa 2. sayfa) Türkçe metne dönüştür.',
        'Kesin kurallar:',
        '1. Okuyamadığın kelimeleri ASLA uydurma; yerine [okunamadı] yaz ve readabilityIssues listesine ekle.',
        '2. Başlığı (varsa) extractedTitle alanına yaz, paragrafları paragraphs dizisinde ayır.',
        '3. Sayfa kenar boşlukları (~1 cm), paragraf girintisi ve perspektif/kırpma durumunu formattingObservation içinde değerlendir.',
        '4. Düşük okunabilirlik varsa confidence değerini 0.70 altında ver.',
      ].join('\n'),
    },
  ];

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      readable: { type: Type.BOOLEAN },
      confidence: { type: Type.NUMBER },
      extractedTitle: { type: Type.STRING },
      paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
      rawText: { type: Type.STRING },
      readabilityIssues: { type: Type.ARRAY, items: { type: Type.STRING } },
      formattingObservation: {
        type: Type.OBJECT,
        properties: {
          hasTitle: { type: Type.BOOLEAN },
          estimatedMarginOk: { type: Type.BOOLEAN },
          estimatedIndentOk: { type: Type.BOOLEAN },
          perspectiveWarning: { type: Type.BOOLEAN },
          note: { type: Type.STRING },
        },
        required: ['hasTitle', 'estimatedMarginOk', 'estimatedIndentOk', 'perspectiveWarning', 'note'],
      },
    },
    required: ['readable', 'confidence', 'extractedTitle', 'paragraphs', 'rawText', 'readabilityIssues', 'formattingObservation'],
  };

  const candidateModels = [
    modelConfig.modelId,
    ...FALLBACK_GEMINI_MODELS.filter((m) => m !== modelConfig.modelId),
  ];

  let lastError: unknown = null;
  let lastModelId = modelConfig.modelId;

  for (let i = 0; i < candidateModels.length; i++) {
    const activeModelId = candidateModels[i];
    lastModelId = activeModelId;
    try {
      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: activeModelId,
          contents: { parts },
          config: {
            responseMimeType: 'application/json',
            responseSchema,
          },
        })
      );

      const raw = (response.text ?? '').trim();
      const parsed = JSON.parse(raw) as unknown;
      return {
        modelId: activeModelId,
        ocr: OcrResultSchema.parse(parsed),
      };
    } catch (err) {
      lastError = err;
      if (i < candidateModels.length - 1 && (isModelUnavailableError(err) || isTransientGeminiError(err))) {
        continue;
      }
      break;
    }
  }

  throw new Error(formatGeminiErrorMessage(lastError, lastModelId));
}

/**
 * Single multimodal Gemini Vision request that reads 1-2 handwritten essay photos
 * AND evaluates them directly against the assignment rubric and 6 thinking methods.
 */
export async function evaluateHandwrittenPhotosWithGemini(params: {
  images: Array<{ buffer: Buffer; mimeType: 'image/jpeg' | 'image/png'; pageNumber: 1 | 2 }>;
  assignmentTitle: string;
  assignmentDescription: string;
  writingType: WritingType;
  requiredMethods: ThinkingMethodKey[];
  rubric: RubricCriterion[];
  studentTitle?: string;
  typeCriteria?: WritingTypeCriteria;
  paperLayoutNote?: string;
  isSyntheticTest?: boolean;
}): Promise<{
  anonymousEvalId: string;
  modelId: string;
  ocr: import('../../src/shared/types').OcrResult;
  result: AiEvaluationResult;
}> {
  if (!params.isSyntheticTest && !isAiDataProcessingApproved()) {
    throw new Error(
      'Yapay zekâ veri işleme izni (AI_DATA_PROCESSING_APPROVED=true) etkin değil. Gerçek öğrenci fotoğrafları Gemini Vision API’ye gönderilmedi.'
    );
  }
  if (params.images.length === 0 || params.images.length > 2) {
    throw new Error('Değerlendirme için 1 veya 2 sayfa fotoğrafı gereklidir.');
  }

  const modelConfig = getGeminiModelConfig();
  if (!modelConfig.valid) {
    throw new Error(modelConfig.error!);
  }

  const ai = getAiClient();
  const anonymousEvalId = `eval-${crypto.randomUUID().slice(0, 12)}`;

  const methodLabels = params.requiredMethods
    .map((key) => THINKING_METHODS.find((m) => m.key === key))
    .filter(Boolean)
    .map((m) => `- ${m!.label}: ${m!.description}`)
    .join('\n');

  const rubricSpec = params.rubric
    .map((r) => `- ${r.name} (Ağırlık / Azami Puan: ${r.maxScore}): ${r.description}`)
    .join('\n');

  const parts = [
    ...params.images.map((img) => ({
      inlineData: {
        mimeType: img.mimeType,
        data: img.buffer.toString('base64'),
      },
    })),
    {
      text: [
        `Değerlendirme Kimliği (Anonim): ${anonymousEvalId}`,
        `GÖREV: Ekteki el yazısı kâğıt fotoğraflarını (1. ve varsa 2. sayfa) doğrudan okuyup TEK SEFERDE hem OCR metnini hem de rubrik değerlendirmesini üret.`,
        `Yazı Türü: ${WRITING_TYPE_LABELS[params.writingType]}`,
        `Haftalık Konu Başlığı: ${params.assignmentTitle}`,
        `Öğretmen Yönergesi: ${params.assignmentDescription}`,
        ...(params.studentTitle ? [`Öğrencinin Girdiği Başlık: ${params.studentTitle}`] : []),
        '',
        'Seçili Yazı Türüne Özel Ölçütler:',
        formatTypeCriteriaSpec(params.writingType, params.typeCriteria),
        ...(params.paperLayoutNote ? ['', `Kâğıt / Biçim Notu: ${params.paperLayoutNote}`] : []),
        '',
        'Değerlendirme Ölçütleri (Her ölçüt için 0-100 percentScore ver, ağırlıklı score hesapla ve puan kırma nedenini deductionReason içinde yaz):',
        rubricSpec,
        '',
        'Puan Cetveli Referansı: 0-50 Kötü | 50-70 Orta | 70-100 İyi',
        '',
        'İncelenecek Düşünceyi Geliştirme Yolları:',
        methodLabels,
        '',
        'OCR Kuralları: Okuyamadığın kelimeleri ASLA uydurma ([okunamadı] yaz). Başlığı extractedTitle, paragrafları paragraphs ve tüm gövdeyi rawText içine aktar; formattingObservation içinde başlık, kenar boşluğu ve girinti düzenini gözlemle.',
      ].join('\n'),
    },
  ];

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      readable: { type: Type.BOOLEAN },
      confidence: { type: Type.NUMBER },
      extractedTitle: { type: Type.STRING },
      paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
      rawText: { type: Type.STRING },
      readabilityIssues: { type: Type.ARRAY, items: { type: Type.STRING } },
      formattingObservation: {
        type: Type.OBJECT,
        properties: {
          hasTitle: { type: Type.BOOLEAN },
          estimatedMarginOk: { type: Type.BOOLEAN },
          estimatedIndentOk: { type: Type.BOOLEAN },
          perspectiveWarning: { type: Type.BOOLEAN },
          note: { type: Type.STRING },
        },
        required: ['hasTitle', 'estimatedMarginOk', 'estimatedIndentOk', 'perspectiveWarning', 'note'],
      },
      eligible: { type: Type.BOOLEAN },
      totalScore: { type: Type.INTEGER },
      criteria: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            score: { type: Type.INTEGER },
            maxScore: { type: Type.INTEGER },
            percentScore: { type: Type.INTEGER },
            deductionReason: { type: Type.STRING },
            reason: { type: Type.STRING },
            evidence: { type: Type.STRING },
          },
          required: ['name', 'score', 'maxScore', 'percentScore', 'deductionReason', 'reason', 'evidence'],
        },
      },
      thinkingMethods: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            found: { type: Type.BOOLEAN },
            quality: { type: Type.STRING, enum: ['good', 'partial', 'weak', 'missing'] },
            evidence: { type: Type.STRING },
            explanation: { type: Type.STRING },
            confidence: { type: Type.NUMBER },
          },
          required: ['name', 'found', 'quality', 'evidence', 'explanation'],
        },
      },
      strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
      improvements: { type: Type.ARRAY, items: { type: Type.STRING } },
      overallFeedback: { type: Type.STRING },
    },
    required: [
      'readable',
      'confidence',
      'extractedTitle',
      'paragraphs',
      'rawText',
      'readabilityIssues',
      'formattingObservation',
      'eligible',
      'totalScore',
      'criteria',
      'thinkingMethods',
      'strengths',
      'improvements',
      'overallFeedback',
    ],
  };

  const candidateModels = [
    modelConfig.modelId,
    ...FALLBACK_GEMINI_MODELS.filter((m) => m !== modelConfig.modelId),
  ];

  let lastError: unknown = null;
  let lastModelId = modelConfig.modelId;

  for (let i = 0; i < candidateModels.length; i++) {
    const activeModelId = candidateModels[i];
    lastModelId = activeModelId;
    try {
      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: activeModelId,
          contents: { parts },
          config: {
            systemInstruction: buildSystemInstruction(params.writingType),
            responseMimeType: 'application/json',
            responseSchema,
          },
        })
      );

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('Gemini Vision boş yanıt döndürdü.');
      }

      const parsedJson = JSON.parse(rawText) as Record<string, unknown>;
      if (Array.isArray(parsedJson?.thinkingMethods)) {
        parsedJson.thinkingMethods = parsedJson.thinkingMethods.map((item) => {
          if (!item || typeof item !== 'object') return item;
          const m = item as Record<string, unknown>;
          const rawQ = String(m.quality ?? '').trim().toLowerCase();
          let normalizedQuality: 'good' | 'partial' | 'weak' | 'missing' = m.found ? 'partial' : 'missing';
          if (['good', 'iyi', 'güçlü', 'guclu', 'başarılı', 'basarili', 'yeterli', 'strong', 'high'].includes(rawQ)) {
            normalizedQuality = 'good';
          } else if (['partial', 'kısmi', 'kismi', 'orta', 'medium', 'moderate'].includes(rawQ)) {
            normalizedQuality = 'partial';
          } else if (['weak', 'zayıf', 'zayif', 'düşük', 'dusuk', 'low'].includes(rawQ)) {
            normalizedQuality = 'weak';
          } else if (['missing', 'yok', 'eksik', 'bulunamadı', 'bulunamadi', 'none'].includes(rawQ)) {
            normalizedQuality = 'missing';
          }
          return {
            ...m,
            quality: normalizedQuality,
            explanation: String(m.explanation || '').trim() || 'Değerlendirme notu sağlandı.',
          };
        });
      }

      const validated = AiVisionCombinedEvaluationSchema.parse(parsedJson);
      const boundedCriteria = validated.criteria.map((c, idx) => {
        const expectedMax = params.rubric[idx]?.maxScore ?? c.maxScore;
        const rawPct =
          c.percentScore !== undefined && !Number.isNaN(c.percentScore)
            ? Math.max(0, Math.min(100, Math.round(c.percentScore)))
            : Math.max(0, Math.min(100, Math.round((c.score / Math.max(1, expectedMax)) * 100)));
        const weightedScore = Math.max(0, Math.min(expectedMax, Math.round((rawPct / 100) * expectedMax)));
        const deduction =
          (c.deductionReason || '').trim() ||
          (rawPct < 100 ? c.reason : 'Ölçüt eksiksiz karşılandığı için puan kırılmadı.');
        return {
          ...c,
          maxScore: expectedMax,
          score: weightedScore,
          percentScore: rawPct,
          deductionReason: deduction,
        };
      });

      const sumScore = Math.min(
        100,
        Math.max(
          0,
          boundedCriteria.reduce((acc, c) => acc + c.score, 0)
        )
      );

      return {
        anonymousEvalId,
        modelId: activeModelId,
        ocr: {
          readable: validated.readable,
          confidence: validated.confidence,
          extractedTitle: validated.extractedTitle || params.studentTitle || '',
          paragraphs: validated.paragraphs,
          rawText: validated.rawText,
          readabilityIssues: validated.readabilityIssues,
          formattingObservation: validated.formattingObservation || {
            hasTitle: Boolean(validated.extractedTitle || params.studentTitle),
            estimatedMarginOk: true,
            estimatedIndentOk: true,
            perspectiveWarning: false,
            note: 'El yazısı fotoğrafı doğrudan değerlendirildi.',
          },
        },
        result: {
          eligible: validated.eligible,
          totalScore: sumScore,
          confidence: validated.confidence,
          criteria: boundedCriteria,
          thinkingMethods: validated.thinkingMethods,
          strengths: validated.strengths,
          improvements: validated.improvements,
          overallFeedback: validated.overallFeedback,
        },
      };
    } catch (err) {
      lastError = err;
      if (i < candidateModels.length - 1 && (isModelUnavailableError(err) || isTransientGeminiError(err))) {
        continue;
      }
      break;
    }
  }

  throw new Error(formatGeminiErrorMessage(lastError, lastModelId));
}

export async function chatWithGeminiAssistant(params: {
  messages: Array<{ role: 'user' | 'model'; text: string }>;
  writingType?: WritingType;
  assignmentTitle?: string;
  typeCriteria?: WritingTypeCriteria;
  currentDraftSnippet?: string;
}): Promise<{ reply: string; modelId: string }> {
  const modelConfig = getGeminiModelConfig();
  if (!modelConfig.valid) {
    throw new Error(modelConfig.error!);
  }

  const ai = getAiClient();
  const contextLines: string[] = [
    'Sen YazıPusulası platformunun Türkçe yazı ve edebiyat odaklı yapay zekâ asistanısın. Tıpkı normal bir Gemini sohbet asistanı gibi doğal, net, yardımsever ve Türkçe yanıtlar verirsin.',
    'Öğrencilere şiirde kıta sayısı, kafiye (uyak) ve hece ölçüsü bulma; hikâyede serim-düğüm-çözüm kurgulama; düşünce yazısında tez, paragraf düzeni, kâğıt düzeni ve 6 düşünceyi geliştirme yolu konusunda rehberlik et; ancak öğrencinin yerine baştan sona ödev metni yazmak yerine örneklerle ve ipuçlarıyla yol göster.',
  ];

  if (params.writingType) {
    contextLines.push(`Aktif Yazı Türü: ${WRITING_TYPE_LABELS[params.writingType]}`);
  }
  if (params.assignmentTitle) {
    contextLines.push(`Aktif Konu: ${params.assignmentTitle}`);
  }
  if (params.typeCriteria && params.writingType) {
    contextLines.push(`Ödev Ölçütleri:\n${formatTypeCriteriaSpec(params.writingType, params.typeCriteria)}`);
  }
  if (params.currentDraftSnippet) {
    contextLines.push(`Kullanıcının mevcut metin özeti:\n${params.currentDraftSnippet.slice(0, 1500)}`);
  }

  const candidateModels = [
    modelConfig.modelId,
    ...FALLBACK_GEMINI_MODELS.filter((m) => m !== modelConfig.modelId),
  ];

  let lastError: unknown = null;
  let lastModelId = modelConfig.modelId;

  for (let i = 0; i < candidateModels.length; i++) {
    const activeModelId = candidateModels[i];
    lastModelId = activeModelId;
    try {
      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: activeModelId,
          contents: params.messages.map((m) => ({
            role: m.role,
            parts: [{ text: m.text }],
          })),
          config: {
            systemInstruction: contextLines.join('\n'),
          },
        })
      );
      const reply = (response.text ?? '').trim();
      if (!reply) {
        throw new Error('Gemini sohbet yanıtı boş döndü.');
      }
      return { reply, modelId: activeModelId };
    } catch (err) {
      lastError = err;
      if (i < candidateModels.length - 1 && (isModelUnavailableError(err) || isTransientGeminiError(err))) {
        continue;
      }
      break;
    }
  }

  throw new Error(formatGeminiErrorMessage(lastError, lastModelId));
}

export const SYNTHETIC_TEST_ESSAY = {
  assignmentTitle: 'Eleştirel Düşünme ve Bilgi Okuryazarlığı',
  assignmentDescription:
    'Günümüzde karşılaştığımız bilgilerin doğruluğunu sorgulamanın önemini altı düşünceyi geliştirme yolunu kullanarak açıklayınız.',
  writingType: 'dusunce' as WritingType,
  essayTitle: 'Bilgi Denizinde Pusula: Eleştirel Düşünme',
  essayBody: [
    'Eleştirel düşünme, karşılaştığımız iddiaları hemen kabul etmek yerine kanıtları sorgulayarak akıl süzgecinden geçirme becerisidir. Bilgi akışının hızlandığı çağımızda her bireyin bu beceriyi geliştirmesi zorunludur. Çünkü doğrulanmamış bilgiler, tıpkı bulanık bir nehir suyu gibi zihnimizi kirleterek yanlış kararlar almamıza yol açabilir.',
    'Örneğin sosyal medyada paylaşılan bir sağlık haberini kaynağını araştırmadan paylaşmak, çevremizdeki insanların yanılmasına neden olabilir. Araştırmacı okuma ile yüzeysel taramayı karşılaştırdığımızda, kaynak kontrolü yapan kişilerin yanılgıya düşme oranının çok daha düşük olduğunu görürüz. Ünlü filozof Bertrand Russell da aklın özgürleşmesinin ancak soru sormakla mümkün olacağını belirtmiştir.',
    'Nitekim uluslararası medya okuryazarlığı raporlarına göre gençlerin yüzde altmış ikisi bir haberin reklam mı yoksa gerçek haber mi olduğunu ilk bakışta ayırt etmekte zorlanmaktadır. Günde en az üç farklı kaynaktan karşılaştırma yapan okuyucularda ise doğru çıkarım oranı yüzde seksen beşe çıkmaktadır. Sonuç olarak eleştirel düşünme, yalnızca okul sıralarında değil hayatın her anında yolumuzu aydınlatan en güvenilir ışıktır.',
  ].join('\n\n'),
};
