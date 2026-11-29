import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_GEMINI_MODELS,
  DEFAULT_GEMINI_MODEL,
  evaluateEssayWithGemini,
  evaluateHandwrittenPhotosWithGemini,
  getConfiguredGeminiModel,
  getGeminiModelConfig,
  isAiDataProcessingApproved,
  SYNTHETIC_TEST_ESSAY,
  withGeminiRetry,
} from './geminiService';
import { DEFAULT_RUBRICS } from '../../src/shared/validation';

test('getGeminiModelConfig defaults to gemini-3.8-flash for free-tier usage', () => {
  const prev = process.env.GEMINI_MODEL;
  delete process.env.GEMINI_MODEL;
  try {
    assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-3.8-flash');
    const cfg = getGeminiModelConfig();
    assert.equal(cfg.modelId, 'gemini-3.8-flash');
    assert.equal(cfg.valid, true);
    assert.equal(cfg.error, null);
    assert.equal(getConfiguredGeminiModel(), 'gemini-3.8-flash');
    assert.ok(ALLOWED_GEMINI_MODELS.includes('gemini-3.8-flash'));
  } finally {
    if (prev !== undefined) process.env.GEMINI_MODEL = prev;
    else delete process.env.GEMINI_MODEL;
  }
});

test('getGeminiModelConfig accepts valid configured model and rejects invalid GEMINI_MODEL', () => {
  const prev = process.env.GEMINI_MODEL;
  try {
    process.env.GEMINI_MODEL = 'gemini-4-hydrogen';
    const validCfg = getGeminiModelConfig();
    assert.equal(validCfg.valid, true);
    assert.equal(validCfg.modelId, 'gemini-4-hydrogen');
    assert.equal(validCfg.error, null);

    process.env.GEMINI_MODEL = 'invalid-nonexistent-model';
    const invalidCfg = getGeminiModelConfig();
    assert.equal(invalidCfg.valid, false);
    assert.equal(invalidCfg.modelId, 'invalid-nonexistent-model');
    assert.match(invalidCfg.error || '', /Geçersiz GEMINI_MODEL/);
  } finally {
    if (prev !== undefined) process.env.GEMINI_MODEL = prev;
    else delete process.env.GEMINI_MODEL;
  }
});

test('evaluateEssayWithGemini refuses real student essay when AI_DATA_PROCESSING_APPROVED=false', async () => {
  const prevApproved = process.env.AI_DATA_PROCESSING_APPROVED;
  process.env.AI_DATA_PROCESSING_APPROVED = 'false';
  try {
    assert.equal(isAiDataProcessingApproved(), false);
    await assert.rejects(
      () =>
        evaluateEssayWithGemini({
          assignmentTitle: SYNTHETIC_TEST_ESSAY.assignmentTitle,
          assignmentDescription: SYNTHETIC_TEST_ESSAY.assignmentDescription,
          writingType: 'dusunce',
          requiredMethods: ['tanimlama', 'orneklendirme'],
          rubric: DEFAULT_RUBRICS.dusunce,
          essayTitle: 'Test Başlık',
          essayBody: SYNTHETIC_TEST_ESSAY.essayBody,
          isSyntheticTest: false,
        }),
      /AI_DATA_PROCESSING_APPROVED=true/
    );
  } finally {
    if (prevApproved !== undefined) process.env.AI_DATA_PROCESSING_APPROVED = prevApproved;
    else delete process.env.AI_DATA_PROCESSING_APPROVED;
  }
});

test('evaluateHandwrittenPhotosWithGemini refuses student photos when AI_DATA_PROCESSING_APPROVED=false', async () => {
  const prevApproved = process.env.AI_DATA_PROCESSING_APPROVED;
  process.env.AI_DATA_PROCESSING_APPROVED = 'false';
  try {
    await assert.rejects(
      () =>
        evaluateHandwrittenPhotosWithGemini({
          images: [{ buffer: Buffer.from([0xff, 0xd8, 0xff]), mimeType: 'image/jpeg', pageNumber: 1 }],
          assignmentTitle: 'Okuma Kültürü',
          assignmentDescription: 'Ödev açıklaması',
          writingType: 'dusunce',
          requiredMethods: ['tanimlama'],
          rubric: DEFAULT_RUBRICS.dusunce,
          studentTitle: 'Kitapların Gücü',
          isSyntheticTest: false,
        }),
      /AI_DATA_PROCESSING_APPROVED=true/
    );
  } finally {
    if (prevApproved !== undefined) process.env.AI_DATA_PROCESSING_APPROVED = prevApproved;
    else delete process.env.AI_DATA_PROCESSING_APPROVED;
  }
});

test('withGeminiRetry retries transient errors up to maxAttempts and fails fast on 4xx validation errors', async () => {
  let transientCalls = 0;
  const result = await withGeminiRetry(async () => {
    transientCalls += 1;
    if (transientCalls < 3) {
      throw new Error('503 Service Unavailable - high demand');
    }
    return 'recovered';
  }, 3);
  assert.equal(result, 'recovered');
  assert.equal(transientCalls, 3);

  let nonRetryCalls = 0;
  await assert.rejects(
    () =>
      withGeminiRetry(async () => {
        nonRetryCalls += 1;
        throw new Error('400 Invalid JSON schema argument');
      }, 3),
    /400 Invalid JSON/
  );
  assert.equal(nonRetryCalls, 1);
});
