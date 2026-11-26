import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import {
  AiEvaluationSchema,
  OcrResultSchema,
  THINKING_METHODS,
  WRITING_TYPE_LABELS,
} from '../../src/shared/validation';
import type {
  AiEvaluationResult,
  RubricCriterion,
  ThinkingMethodKey,
  WritingType,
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

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function isAiDataProcessingApproved(): boolean {
  return process.env.AI_DATA_PROCESSING_APPROVED?.trim().toLowerCase() === 'true';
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
    '6. Yanıtını yalnızca belirtilen JSON şemasında ver.',
  ].join('\n');
}

export async function evaluateEssayWithGemini(params: {
  assignmentTitle: string;
  assignmentDescription: string;
  writingType: WritingType;
  requiredMethods: ThinkingMethodKey[];
  rubric: RubricCriterion[];
  essayTitle: string;
  essayBody: string;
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
  const modelId = modelConfig.modelId;
  const anonymousEvalId = `eval-${crypto.randomUUID().slice(0, 12)}`;

  const methodLabels = params.requiredMethods
    .map((key) => THINKING_METHODS.find((m) => m.key === key))
    .filter(Boolean)
    .map((m) => `- ${m!.label}: ${m!.description}`)
    .join('\n');

  const rubricSpec = params.rubric
    .map((r) => `- ${r.name} (Azami Puan: ${r.maxScore}): ${r.description}`)
    .join('\n');

  const prompt = [
    `Değerlendirme Kimliği (Anonim): ${anonymousEvalId}`,
    `Yazı Türü: ${WRITING_TYPE_LABELS[params.writingType]}`,
    `Haftalık Konu Başlığı: ${params.assignmentTitle}`,
    `Öğretmen Yönergesi: ${params.assignmentDescription}`,
    '',
    'Değerlendirme Ölçütleri (Rubrik):',
    rubricSpec,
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
            reason: { type: Type.STRING },
            evidence: { type: Type.STRING },
          },
          required: ['name', 'score', 'maxScore', 'reason', 'evidence'],
        },
      },
      thinkingMethods: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            found: { type: Type.BOOLEAN },
            quality: { type: Type.STRING },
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

  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: modelId,
        contents: prompt,
        config: {
          systemInstruction: buildSystemInstruction(params.writingType),
          responseMimeType: 'application/json',
          responseSchema,
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('Gemini boş yanıt döndürdü.');
      }

      const parsedJson = JSON.parse(rawText) as unknown;
      const validated = AiEvaluationSchema.parse(parsedJson);

      const boundedCriteria = validated.criteria.map((c, idx) => {
        const expectedMax = params.rubric[idx]?.maxScore ?? c.maxScore;
        const clampedScore = Math.max(0, Math.min(expectedMax, Math.round(c.score)));
        return { ...c, maxScore: expectedMax, score: clampedScore };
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
        modelId,
        result: {
          ...validated,
          totalScore: sumScore,
          criteria: boundedCriteria,
        },
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(formatGeminiErrorMessage(lastError, modelId));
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
  const modelId = modelConfig.modelId;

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

  try {
    const response = await ai.models.generateContent({
      model: modelId,
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema,
      },
    });

    const raw = (response.text ?? '').trim();
    const parsed = JSON.parse(raw) as unknown;
    return {
      modelId,
      ocr: OcrResultSchema.parse(parsed),
    };
  } catch (err) {
    throw new Error(formatGeminiErrorMessage(err, modelId));
  }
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
