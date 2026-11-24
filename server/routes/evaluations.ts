import { Router } from 'express';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import { getDb, logActivity } from '../services/db';
import { enqueueSubmissionForEvaluation, processEvaluationQueue } from '../jobs/evaluationQueue';
import { evaluateEssayWithGemini, SYNTHETIC_TEST_ESSAY } from '../ai/geminiService';
import { ALL_THINKING_METHOD_KEYS, DEFAULT_RUBRICS } from '../../src/shared/validation';

const router = Router();

router.get('/jobs', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ej.*, s.assignment_id, s.title as submission_title, a.title as assignment_title, p.full_name as student_name
       FROM evaluation_jobs ej
       JOIN submissions s ON s.id = ej.submission_id
       JOIN assignments a ON a.id = s.assignment_id
       JOIN profiles p ON p.id = s.student_id
       WHERE a.teacher_id = ?
       ORDER BY ej.created_at DESC
       LIMIT 100`
    )
    .all(req.user!.id) as Array<Record<string, unknown>>;

  res.json({
    jobs: rows.map((r) => ({
      id: String(r.id),
      submissionId: String(r.submission_id),
      assignmentId: String(r.assignment_id),
      assignmentTitle: String(r.assignment_title),
      submissionTitle: String(r.submission_title || 'Başlıksız'),
      studentName: String(r.student_name),
      jobStatus: String(r.job_status),
      attempts: Number(r.attempts),
      lastError: r.last_error ? String(r.last_error) : null,
      startedAt: r.started_at ? String(r.started_at) : null,
      completedAt: r.completed_at ? String(r.completed_at) : null,
      createdAt: String(r.created_at),
    })),
  });
});

router.post('/enqueue/submission/:submissionId', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const sub = db
    .prepare(
      `SELECT s.id, s.word_count, a.minimum_words, a.teacher_id
       FROM submissions s
       JOIN assignments a ON a.id = s.assignment_id
       WHERE s.id = ?`
    )
    .get(req.params.submissionId) as
    | { id: string; word_count: number; minimum_words: number; teacher_id: string }
    | undefined;

  if (!sub || sub.teacher_id !== req.user!.id) {
    res.status(404).json({ error: 'Teslim bulunamadı.' });
    return;
  }

  if (sub.word_count < Math.max(250, sub.minimum_words)) {
    res.status(422).json({
      error: `Yazı minimum kelime şartını (${Math.max(250, sub.minimum_words)} kelime) sağlamadığı için yapay zekâ değerlendirmesine alınamaz.`,
    });
    return;
  }

  const result = enqueueSubmissionForEvaluation(sub.id);
  logActivity(req.user!.id, 'evaluation_enqueued_single', 'submission', sub.id, result);
  res.json(result);
});

router.post('/enqueue/assignment/:assignmentId', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const assignment = db
    .prepare('SELECT id, teacher_id, minimum_words FROM assignments WHERE id = ?')
    .get(req.params.assignmentId) as { id: string; teacher_id: string; minimum_words: number } | undefined;

  if (!assignment || assignment.teacher_id !== req.user!.id) {
    res.status(404).json({ error: 'Ödev bulunamadı.' });
    return;
  }

  const eligibleSubs = db
    .prepare(
      `SELECT id FROM submissions
       WHERE assignment_id = ? AND word_count >= ? AND trim(title) != ''
         AND submission_status IN ('Submitted', 'Eligible', 'Waiting for Evaluation', 'AI Evaluated', 'Teacher Review')`
    )
    .all(assignment.id, Math.max(250, assignment.minimum_words)) as Array<{ id: string }>;

  let enqueued = 0;
  for (const s of eligibleSubs) {
    const r = enqueueSubmissionForEvaluation(s.id);
    if (!r.alreadyQueued) enqueued++;
  }

  logActivity(req.user!.id, 'evaluation_enqueued_assignment', 'assignment', assignment.id, { enqueued });
  res.json({ enqueued, totalEligible: eligibleSubs.length });
});

router.post('/jobs/:jobId/retry', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const job = db
    .prepare(
      `SELECT ej.id, a.teacher_id
       FROM evaluation_jobs ej
       JOIN submissions s ON s.id = ej.submission_id
       JOIN assignments a ON a.id = s.assignment_id
       WHERE ej.id = ?`
    )
    .get(req.params.jobId) as { id: string; teacher_id: string } | undefined;

  if (!job || job.teacher_id !== req.user!.id) {
    res.status(404).json({ error: 'Kuyruk işi bulunamadı.' });
    return;
  }

  db.prepare("UPDATE evaluation_jobs SET job_status = 'queued', last_error = NULL WHERE id = ?").run(job.id);
  setTimeout(() => {
    void processEvaluationQueue();
  }, 50);
  res.json({ ok: true });
});

/**
 * Synthetic AI Connection Test — safe to run even when AI_DATA_PROCESSING_APPROVED=false
 * because it uses built-in synthetic Turkish prose and NEVER student data.
 */
router.post('/synthetic-test', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const evalRes = await evaluateEssayWithGemini({
      assignmentTitle: SYNTHETIC_TEST_ESSAY.assignmentTitle,
      assignmentDescription: SYNTHETIC_TEST_ESSAY.assignmentDescription,
      writingType: SYNTHETIC_TEST_ESSAY.writingType,
      requiredMethods: ALL_THINKING_METHOD_KEYS,
      rubric: DEFAULT_RUBRICS.dusunce,
      essayTitle: SYNTHETIC_TEST_ESSAY.essayTitle,
      essayBody: SYNTHETIC_TEST_ESSAY.essayBody,
      isSyntheticTest: true,
    });
    logActivity(req.user!.id, 'ai_synthetic_test_succeeded', 'system', 'gemini', { modelId: evalRes.modelId });
    res.json({ ok: true, ...evalRes });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Gemini API bağlantı testi başarısız oldu.',
    });
  }
});

export default router;
