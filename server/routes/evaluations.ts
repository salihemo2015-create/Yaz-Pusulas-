import { Router } from 'express';
import { requireAhmetHoca, requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import { logActivity, requireSupabaseAdmin, SupabaseUnavailableError } from '../services/supabaseClient';
import { enqueueSubmissionForEvaluation, processEvaluationQueue } from '../jobs/evaluationQueue';
import {
  chatWithGeminiAssistant,
  evaluateEssayWithGemini,
  isAiDataProcessingApproved,
  setAiDataProcessingOverride,
  SYNTHETIC_TEST_ESSAY,
} from '../ai/geminiService';
import { AiChatRequestSchema, ALL_THINKING_METHOD_KEYS, DEFAULT_RUBRICS } from '../../src/shared/validation';

const router = Router();

function sendError(res: import('express').Response, err: unknown, fallback = 'İşlem başarısız oldu.') {
  if (err instanceof SupabaseUnavailableError) {
    res.status(503).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: err instanceof Error ? err.message : fallback });
}

router.get('/jobs', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const { data: rows, error } = await admin
      .from('evaluation_jobs')
      .select(
        '*, submissions!inner(id, assignment_id, title, student_id, profiles(full_name), assignments!inner(title, teacher_id))'
      )
      .eq('submissions.assignments.teacher_id', req.user!.id)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      jobs: (rows ?? []).map((r) => {
        const sub = Array.isArray(r.submissions) ? r.submissions[0] : r.submissions;
        const assign = sub && (Array.isArray(sub.assignments) ? sub.assignments[0] : sub.assignments);
        const prof = sub && (Array.isArray(sub.profiles) ? sub.profiles[0] : sub.profiles);
        return {
          id: String(r.id),
          submissionId: String(r.submission_id),
          assignmentId: sub?.assignment_id ? String(sub.assignment_id) : '',
          assignmentTitle: assign?.title ? String(assign.title) : '',
          submissionTitle: sub?.title ? String(sub.title) : 'Başlıksız',
          studentName: prof?.full_name ? String(prof.full_name) : '',
          jobStatus: String(r.job_status),
          attempts: Number(r.attempts || 0),
          lastError: r.last_error ? String(r.last_error) : null,
          startedAt: r.started_at ? String(r.started_at) : null,
          completedAt: r.completed_at ? String(r.completed_at) : null,
          createdAt: String(r.created_at),
        };
      }),
    });
  } catch (err) {
    sendError(res, err, 'Kuyruk kayıtları yüklenemedi.');
  }
});

router.post('/enqueue/submission/:submissionId', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const { data: sub } = await admin
      .from('submissions')
      .select('id, word_count, assignments!inner(minimum_words, teacher_id)')
      .eq('id', req.params.submissionId)
      .maybeSingle();

    const assign = sub && (Array.isArray(sub.assignments) ? sub.assignments[0] : sub.assignments);
    if (!sub || !assign || assign.teacher_id !== req.user!.id) {
      res.status(404).json({ error: 'Teslim bulunamadı.' });
      return;
    }

    const requiredMin = Math.max(250, Number(assign.minimum_words || 250));
    if (Number(sub.word_count || 0) < requiredMin) {
      res.status(422).json({
        error: `Yazı minimum kelime şartını (${requiredMin} kelime) sağlamadığı için yapay zekâ değerlendirmesine alınamaz.`,
      });
      return;
    }

    const result = await enqueueSubmissionForEvaluation(sub.id);
    await logActivity(req.user!.id, 'evaluation_enqueued_single', 'submission', sub.id, result);
    res.json(result);
  } catch (err) {
    sendError(res, err, 'Değerlendirme kuyruğuna eklenemedi.');
  }
});

router.post('/enqueue/assignment/:assignmentId', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const { data: assignment } = await admin
      .from('assignments')
      .select('id, teacher_id, minimum_words')
      .eq('id', req.params.assignmentId)
      .maybeSingle();

    if (!assignment || assignment.teacher_id !== req.user!.id) {
      res.status(404).json({ error: 'Ödev bulunamadı.' });
      return;
    }

    const requiredMin = Math.max(250, Number(assignment.minimum_words || 250));
    const { data: subs } = await admin
      .from('submissions')
      .select('id, title, word_count, submission_status')
      .eq('assignment_id', assignment.id)
      .gte('word_count', requiredMin)
      .in('submission_status', [
        'Submitted',
        'Eligible',
        'Waiting for Evaluation',
        'AI Evaluated',
        'Teacher Review',
      ]);

    const eligibleSubs = (subs ?? []).filter((s) => String(s.title || '').trim().length > 0);

    let enqueued = 0;
    for (const s of eligibleSubs) {
      const r = await enqueueSubmissionForEvaluation(s.id);
      if (!r.alreadyQueued) enqueued++;
    }

    await logActivity(req.user!.id, 'evaluation_enqueued_assignment', 'assignment', assignment.id, { enqueued });
    res.json({ enqueued, totalEligible: eligibleSubs.length });
  } catch (err) {
    sendError(res, err, 'Ödev yazıları kuyruğa alınamadı.');
  }
});

router.post('/jobs/:jobId/retry', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const { data: job } = await admin
      .from('evaluation_jobs')
      .select('id, submissions!inner(assignments!inner(teacher_id))')
      .eq('id', req.params.jobId)
      .maybeSingle();

    const sub = job && (Array.isArray(job.submissions) ? job.submissions[0] : job.submissions);
    const assign = sub && (Array.isArray(sub.assignments) ? sub.assignments[0] : sub.assignments);

    if (!job || !assign || assign.teacher_id !== req.user!.id) {
      res.status(404).json({ error: 'Kuyruk işi bulunamadı.' });
      return;
    }

    const approved = isAiDataProcessingApproved();
    const { error: updErr } = await admin
      .from('evaluation_jobs')
      .update({
        job_status: approved ? 'queued' : 'waiting_consent',
        last_error: approved ? null : 'AI veri işleme izni (AI_DATA_PROCESSING_APPROVED=true) bekleniyor.',
        locked_by: null,
        locked_at: null,
        next_retry_at: null,
      })
      .eq('id', job.id);

    if (updErr) {
      res.status(400).json({ error: updErr.message });
      return;
    }

    if (approved) {
      setTimeout(() => {
        void processEvaluationQueue();
      }, 50);
    }

    res.json({ ok: true, waitingConsent: !approved });
  } catch (err) {
    sendError(res, err, 'Kuyruk işi yeniden başlatılamadı.');
  }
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
    await logActivity(req.user!.id, 'ai_synthetic_test_succeeded', 'system', 'gemini', {
      modelId: evalRes.modelId,
    });
    res.json({ ok: true, ...evalRes });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Gemini API bağlantı testi başarısız oldu.',
    });
  }
});

router.post('/ai-consent', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const approved = Boolean(req.body?.approved);
    setAiDataProcessingOverride(approved);

    let releasedJobs = 0;
    if (approved) {
      const admin = requireSupabaseAdmin();
      const { data: releasedCount } = await admin.rpc('release_waiting_consent_jobs');
      releasedJobs = Number(releasedCount ?? 0);
      if (releasedJobs > 0) {
        setTimeout(() => {
          void processEvaluationQueue();
        }, 50);
      }
    }

    await logActivity(req.user!.id, 'ai_consent_toggled', 'system', 'gemini', {
      approved,
      releasedJobs,
    });

    res.json({
      ok: true,
      aiDataProcessingApproved: isAiDataProcessingApproved(),
      releasedJobs,
      message: approved
        ? `Yapay zekâ veri işleme izni etkinleştirildi${releasedJobs > 0 ? ` (${releasedJobs} bekleyen iş kuyruğa alındı).` : '.'}`
        : 'Yapay zekâ veri işleme izni duraklatıldı.',
    });
  } catch (err) {
    sendError(res, err, 'Yapay zekâ veri işleme izni güncellenemedi.');
  }
});

router.post('/chat', requireAuth, requireAhmetHoca, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = AiChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz sohbet mesajı.' });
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
