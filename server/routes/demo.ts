import { Router } from 'express';
import {
  AiChatRequestSchema,
  ALL_THINKING_METHOD_KEYS,
  countParagraphsOrStanzas,
  countTurkishWords,
  DEFAULT_RUBRICS,
  DemoEvaluateSchema,
  validateRubricTotal,
  validateSubmissionRules,
} from '../../src/shared/validation';
import {
  chatWithGeminiAssistant,
  evaluateEssayWithGemini,
  EVALUATION_PROMPT_VERSION,
  extractHandwritingOcr,
} from '../ai/geminiService';
import { stripImageMetadata } from '../utils/stripExif';
import { requireAhmetHoca, requireAuth, type AuthenticatedRequest } from '../middleware/auth';

const router = Router();
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/**
 * Restricted Live Demo (Ahmet Hoca Only): Instant Handwriting/Paper Photo OCR ("Anlık Yazı Okuma")
 * Zero DB persistence, strips EXIF/GPS metadata cleanly, returns OCR output + formatting notes.
 */
router.post('/ocr', requireAuth, requireAhmetHoca, async (req: AuthenticatedRequest, res) => {
  try {
    const rawImages = Array.isArray(req.body?.images) ? req.body.images : [];
    if (rawImages.length === 0 || rawImages.length > 2) {
      res.status(400).json({ error: 'Anlık okuma için 1 veya 2 sayfa fotoğrafı (JPEG/PNG) yükleyiniz.' });
      return;
    }

    const cleanImages: Array<{ buffer: Buffer; mimeType: 'image/jpeg' | 'image/png'; pageNumber: 1 | 2 }> = [];
    let strippedExifBytes = 0;

    for (let i = 0; i < rawImages.length; i++) {
      const item = rawImages[i] as { dataBase64?: unknown; pageNumber?: unknown };
      if (typeof item?.dataBase64 !== 'string' || !item.dataBase64.trim()) {
        res.status(400).json({ error: `${i + 1}. görsel verisi geçersiz.` });
        return;
      }

      const cleanedB64 = item.dataBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      const rawBuf = Buffer.from(cleanedB64, 'base64');
      if (rawBuf.length < 12 || rawBuf.length > MAX_UPLOAD_BYTES) {
        res.status(400).json({ error: `${i + 1}. görsel en fazla 5 MB boyutunda olabilir.` });
        return;
      }

      const stripped = stripImageMetadata(rawBuf);
      strippedExifBytes += stripped.strippedBytes;
      const pageNum: 1 | 2 = item.pageNumber === 2 || i === 1 ? 2 : 1;
      cleanImages.push({
        buffer: stripped.cleanBuffer,
        mimeType: stripped.mimeType,
        pageNumber: pageNum,
      });
    }

    const ocrResult = await extractHandwritingOcr({
      images: cleanImages,
      isSyntheticTest: true,
    });

    res.json({
      ok: true,
      modelId: ocrResult.modelId,
      ocr: ocrResult.ocr,
      strippedExifBytes,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Fotoğraftan anlık yazı okuma başarısız oldu.';
    const isClientErr = msg.includes('Desteklenmeyen') || msg.includes('görsel');
    res.status(isClientErr ? 400 : 502).json({ error: msg });
  }
});

/**
 * Restricted Live Demo (Ahmet Hoca Only): Instant Text Reading & Gemini AI Evaluation ("Anlık Değerlendirme")
 * Never stores anything in Supabase; provides real Gemini analysis on any Turkish prose/story/poem.
 */
router.post('/evaluate', requireAuth, requireAhmetHoca, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = DemoEvaluateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz demo metni.' });
      return;
    }

    const { writingType, assignmentTitle, assignmentDescription, essayTitle, essayBody, typeCriteria, paperLayoutNote, rubric: customRubric } = parsed.data;
    const rubric =
      customRubric && validateRubricTotal(customRubric)
        ? customRubric
        : DEFAULT_RUBRICS[writingType];
    const wordCount = countTurkishWords(essayBody);
    const paragraphCount = countParagraphsOrStanzas(essayBody, writingType);

    const ruleCheck = validateSubmissionRules({
      title: essayTitle,
      plainText: essayBody,
      writingType,
      minimumWords: 250,
      minimumParagraphs: typeCriteria?.stanzaCount || 3,
      formattingRules: { requireTitle: true, requireIndent: true, marginMm: 10, durationDays: 6, typeCriteria },
      hasIndentInEditor: true,
    });

    const evalRes = await evaluateEssayWithGemini({
      assignmentTitle,
      assignmentDescription,
      writingType,
      requiredMethods: ALL_THINKING_METHOD_KEYS,
      rubric,
      essayTitle,
      essayBody,
      typeCriteria,
      paperLayoutNote,
      isSyntheticTest: true,
    });

    res.json({
      ok: true,
      modelId: evalRes.modelId,
      anonymousEvalId: evalRes.anonymousEvalId,
      metrics: {
        wordCount,
        paragraphCount,
        missingWordsFor250: Math.max(0, 250 - wordCount),
        eligibleForOfficialAssignment: ruleCheck.eligible,
      },
      evaluation: {
        id: evalRes.anonymousEvalId,
        submissionId: 'demo',
        anonymousEvalId: evalRes.anonymousEvalId,
        modelId: evalRes.modelId,
        evaluationPromptVersion: EVALUATION_PROMPT_VERSION,
        rubricSnapshot: rubric,
        aiScore: evalRes.result.totalScore,
        confidence: evalRes.result.confidence,
        criteriaResults: evalRes.result.criteria,
        thinkingMethods: evalRes.result.thinkingMethods,
        strengths: evalRes.result.strengths,
        improvements: evalRes.result.improvements,
        overallFeedback: evalRes.result.overallFeedback,
        evaluationStatus: 'completed' as const,
        evaluatedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Anlık yapay zekâ değerlendirmesi başarısız oldu.',
    });
  }
});

/**
 * Restricted Live Demo (Ahmet Hoca Only): Side-panel interactive Gemini AI Chat ("Yan Sayfa Sohbet")
 */
router.post('/chat', requireAuth, requireAhmetHoca, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = AiChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz sohbet isteği.' });
      return;
    }

    const chatRes = await chatWithGeminiAssistant({
      messages: parsed.data.messages,
      writingType: parsed.data.writingType,
      assignmentTitle: parsed.data.assignmentTitle,
      typeCriteria: parsed.data.typeCriteria,
      currentDraftSnippet: parsed.data.currentDraftSnippet,
    });

    res.json({ ok: true, ...chatRes });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Gemini sohbet yanıtı alınamadı.',
    });
  }
});

export default router;
