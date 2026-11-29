import crypto from 'node:crypto';
import {
  createNotification,
  isSupabaseConfigured,
  logActivity,
  requireSupabaseAdmin,
} from '../services/supabaseClient';
import {
  evaluateEssayWithGemini,
  evaluateHandwrittenPhotosWithGemini,
  EVALUATION_PROMPT_VERSION,
  isAiDataProcessingApproved,
  isGeminiConfigured,
} from '../ai/geminiService';
import { readPrivateFileBuffer } from '../services/storage';
import {
  countParagraphsOrStanzas,
  countTurkishWords,
  isSubmissionResultVisibleToStudent,
  shouldAutoCloseAssignment,
} from '../../src/shared/validation';
import type { FormattingRules, RubricCriterion, ThinkingMethodKey, WritingType } from '../../src/shared/types';

const MAX_QUEUE_ATTEMPTS = 3;

let isProcessingQueue = false;
let lastSyncAtMs = 0;
let activeSyncPromise: Promise<number> | null = null;

function parseRules(val: unknown): FormattingRules {
  const defaults: FormattingRules = {
    requireTitle: true,
    requireIndent: true,
    marginMm: 10,
    durationDays: 6,
    closeBeforeMinutes: 0,
  };
  if (!val) return defaults;
  if (typeof val === 'string') {
    try {
      return { ...defaults, ...(JSON.parse(val) as Partial<FormattingRules>) };
    } catch {
      return defaults;
    }
  }
  return { ...defaults, ...(val as Partial<FormattingRules>) };
}

/**
 * Evaluates a single eligible submission immediately with Gemini AI upon student submission/confirmation,
 * persists the full breakdown in `evaluations`, marks `submission_status = 'AI Evaluated'`,
 * records the completed job in `evaluation_jobs`, and notifies student + teacher.
 */
export async function evaluateSubmissionImmediately(submissionId: string): Promise<{
  evaluated: boolean;
  status: string;
  aiScore: number | null;
  error?: string;
}> {
  if (!isSupabaseConfigured()) {
    return { evaluated: false, status: 'unconfigured', aiScore: null, error: 'Supabase yapılandırılmadı.' };
  }

  const admin = requireSupabaseAdmin();

  if (!isAiDataProcessingApproved() || !isGeminiConfigured()) {
    const q = await enqueueSubmissionForEvaluation(submissionId);
    return {
      evaluated: false,
      status: q.waitingConsent ? 'waiting_consent' : 'queued',
      aiScore: null,
      error: !isGeminiConfigured()
        ? 'GEMINI_API_KEY tanımlı olmadığı için yazı değerlendirme kuyruğuna alındı.'
        : 'AI veri işleme izni kapalı olduğu için yazı değerlendirme kuyruğuna alındı.',
    };
  }

  const { data: sub, error: subErr } = await admin
    .from('submissions')
    .select(
      'id, assignment_id, student_id, title, plain_text, formatting_notes, profiles(full_name), assignments(id, teacher_id, title, description, writing_type, required_methods, rubric, formatting_rules)'
    )
    .eq('id', submissionId)
    .single();

  if (subErr || !sub || !sub.assignments) {
    return { evaluated: false, status: 'not_found', aiScore: null, error: 'Teslim veya ödev kaydı bulunamadı.' };
  }

  const assignment = (Array.isArray(sub.assignments) ? sub.assignments[0] : sub.assignments) as {
    id: string;
    teacher_id: string;
    title: string;
    description: string;
    writing_type: WritingType;
    required_methods: ThinkingMethodKey[];
    rubric: RubricCriterion[];
    formatting_rules?: unknown;
  };
  const studentProf = Array.isArray(sub.profiles) ? sub.profiles[0] : sub.profiles;
  const studentName = studentProf && 'full_name' in studentProf ? String(studentProf.full_name) : 'Öğrenci';
  const rules = parseRules(assignment.formatting_rules);
  const notesArr = Array.isArray(sub.formatting_notes)
    ? sub.formatting_notes.map((n) => String(n)).filter(Boolean)
    : [];

  const startedAt = new Date().toISOString();
  await admin.from('evaluation_jobs').upsert(
    {
      submission_id: sub.id,
      job_status: 'ai_evaluating',
      attempts: 1,
      started_at: startedAt,
      last_error: null,
      locked_by: 'immediate-submit',
      locked_at: startedAt,
    },
    { onConflict: 'submission_id' }
  );

  try {
    const evalRes = await evaluateEssayWithGemini({
      assignmentTitle: assignment.title,
      assignmentDescription: assignment.description,
      writingType: assignment.writing_type,
      requiredMethods: assignment.required_methods,
      rubric: assignment.rubric,
      essayTitle: sub.title,
      essayBody: sub.plain_text,
      typeCriteria: rules.typeCriteria,
      paperLayoutNote: notesArr.length > 0 ? notesArr.join(' ') : undefined,
      isSyntheticTest: false,
    });

    const evaluatedAt = new Date().toISOString();

    await admin.from('evaluations').delete().eq('submission_id', sub.id);

    const { error: evalInsertErr } = await admin.from('evaluations').insert({
      submission_id: sub.id,
      anonymous_eval_id: evalRes.anonymousEvalId,
      model_id: evalRes.modelId,
      evaluation_prompt_version: EVALUATION_PROMPT_VERSION,
      rubric_snapshot: assignment.rubric,
      ai_score: evalRes.result.totalScore,
      confidence: evalRes.result.confidence,
      criteria_results: evalRes.result.criteria,
      thinking_methods: evalRes.result.thinkingMethods,
      strengths: evalRes.result.strengths,
      improvements: evalRes.result.improvements,
      overall_feedback: evalRes.result.overallFeedback,
      evaluation_status: 'completed',
      evaluated_at: evaluatedAt,
    });

    if (evalInsertErr) {
      throw new Error(`Değerlendirme kaydedilemedi: ${evalInsertErr.message}`);
    }

    await admin
      .from('submissions')
      .update({ submission_status: 'AI Evaluated' })
      .eq('id', sub.id);

    await admin
      .from('evaluation_jobs')
      .update({
        job_status: 'completed',
        completed_at: evaluatedAt,
        locked_by: null,
        locked_at: null,
        last_error: null,
      })
      .eq('submission_id', sub.id);

    await createNotification(
      assignment.teacher_id,
      'Yeni Öğrenci Teslimi Değerlendirildi',
      `${studentName} "${sub.title}" yazısını teslim etti ve ön değerlendirme incelenmeye hazır.`,
      'submission_evaluated',
      `/ogretmen/incele/${sub.id}`,
      {
        pushTitle: 'Yeni Öğrenci Teslimi',
        pushBody: 'Bir öğrenci çalışması ön değerlendirmeden geçti ve incelemenizi bekliyor.',
        category: 'result',
      }
    );

    await logActivity(sub.student_id, 'submission_evaluated_immediately', 'submission', String(sub.id), {
      aiScore: evalRes.result.totalScore,
      modelId: evalRes.modelId,
    });

    return {
      evaluated: true,
      status: 'AI Evaluated',
      aiScore: evalRes.result.totalScore,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Anlık yapay zekâ değerlendirmesi başarısız oldu.';
    await admin
      .from('evaluation_jobs')
      .update({
        job_status: 'failed',
        last_error: msg,
        locked_by: null,
        locked_at: null,
        completed_at: new Date().toISOString(),
      })
      .eq('submission_id', sub.id);

    return {
      evaluated: false,
      status: 'Submitted',
      aiScore: null,
      error: msg,
    };
  }
}

/**
 * Student-activity-driven deadline & auto-close synchronization ("öğrencileri veri olarak kullanma"):
 * Whenever any student (or teacher) activates the app or queries assignments/reports,
 * checks server time against each published assignment's target `deadline_at` and `closeBeforeMinutes` cutoff.
 * If remaining time <= cutoff (or past deadline), closes the assignment, locks submissions,
 * evaluates remaining un-evaluated eligible essays, records `lastTableRefreshedAt`, and notifies the teacher.
 */
export async function syncStudentTriggeredDeadlines(force = false): Promise<number> {
  if (!isSupabaseConfigured()) return 0;

  const nowMs = Date.now();
  if (!force && activeSyncPromise) {
    return activeSyncPromise;
  }
  if (!force && nowMs - lastSyncAtMs < 4000) {
    return 0;
  }

  const run = async (): Promise<number> => {
    const admin = requireSupabaseAdmin();
    let totalClosed = 0;

    try {
      const { data: rpcClosed } = await admin.rpc('lock_expired_assignments');
      totalClosed += Number(rpcClosed ?? 0);
    } catch {
      // Continue with application-level cutoff check even if RPC returns transient warning
    }

    const { data: publishedRows } = await admin
      .from('assignments')
      .select('id, teacher_id, class_id, title, status, deadline_at, formatting_rules')
      .eq('status', 'published');

    const checkNowMs = Date.now();
    const nowIso = new Date(checkNowMs).toISOString();

    for (const row of publishedRows ?? []) {
      const rules = parseRules(row.formatting_rules);
      const check = shouldAutoCloseAssignment({
        status: row.status,
        deadlineAt: row.deadline_at ? String(row.deadline_at) : null,
        closeBeforeMinutes: rules.closeBeforeMinutes ?? 0,
        nowMs: checkNowMs,
      });

      if (!check.shouldClose) continue;

      const updatedRules: FormattingRules = {
        ...rules,
        autoClosedAt: nowIso,
        lastTableRefreshedAt: nowIso,
      };

      const { error: closeErr } = await admin
        .from('assignments')
        .update({
          status: 'closed',
          formatting_rules: updatedRules,
        })
        .eq('id', row.id)
        .eq('status', 'published');

      if (closeErr) continue;
      totalClosed += 1;

      await admin
        .from('submissions')
        .update({ locked_at: nowIso })
        .eq('assignment_id', row.id)
        .is('locked_at', null)
        .is('reopened_until', null);

      const { data: remainingSubs } = await admin
        .from('submissions')
        .select('id, submission_status, submitted_at, evaluations(id)')
        .eq('assignment_id', row.id)
        .not('submitted_at', 'is', null);

      for (const s of remainingSubs ?? []) {
        const evalArr = Array.isArray(s.evaluations) ? s.evaluations : s.evaluations ? [s.evaluations] : [];
        if (evalArr.length === 0 && ['Submitted', 'Eligible', 'Waiting for Evaluation', 'Formatting Review'].includes(s.submission_status)) {
          await enqueueSubmissionForEvaluation(String(s.id));
        }
      }

      if (row.teacher_id) {
        await createNotification(
          String(row.teacher_id),
          'Ödev Yükleme Süresi Tamamlandı',
          `"${String(row.title)}" ödevi belirlenen bitiş eşiğine ulaştığı için kapatıldı ve güncel sonuç tablosu yenilendi.`,
          'assignment_auto_closed',
          '/ogretmen/raporlar',
          { category: 'assignment' }
        );
      }

      await logActivity(String(row.teacher_id), 'assignment_auto_closed_by_activity', 'assignment', String(row.id), {
        autoClosedAt: nowIso,
        closeBeforeMinutes: rules.closeBeforeMinutes ?? 0,
      });
    }

    lastSyncAtMs = Date.now();
    return totalClosed;
  };

  activeSyncPromise = run().finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

/**
 * Invokes Supabase PostgreSQL atomic RPC `lock_expired_assignments()`
 * and cutoff sync to close expired assignments, lock submissions, and enqueue/evaluate essays.
 */
export async function processExpiredDeadlines(): Promise<number> {
  if (!isSupabaseConfigured()) return 0;
  const closedCount = await syncStudentTriggeredDeadlines(false);
  if (closedCount > 0) {
    if (!isAiDataProcessingApproved()) {
      await pauseQueuedJobsForConsent();
    } else {
      void processEvaluationQueue();
    }
  }
  return closedCount;
}

async function pauseQueuedJobsForConsent(): Promise<void> {
  const admin = requireSupabaseAdmin();
  await admin
    .from('evaluation_jobs')
    .update({
      job_status: 'waiting_consent',
      locked_by: null,
      locked_at: null,
      last_error: 'AI veri işleme izni (AI_DATA_PROCESSING_APPROVED=true) bekleniyor.',
    })
    .eq('job_status', 'queued');
}

export async function enqueueSubmissionForEvaluation(
  submissionId: string
): Promise<{ jobId: string; alreadyQueued: boolean; waitingConsent: boolean }> {
  const admin = requireSupabaseAdmin();
  const consentApproved = isAiDataProcessingApproved();
  const targetStatus = consentApproved ? 'queued' : 'waiting_consent';
  const lastError = consentApproved
    ? null
    : 'AI veri işleme izni (AI_DATA_PROCESSING_APPROVED=true) bekleniyor.';

  const { data: existing, error: fetchErr } = await admin
    .from('evaluation_jobs')
    .select('id, job_status')
    .eq('submission_id', submissionId)
    .maybeSingle();

  if (fetchErr) {
    throw new Error(`Kuyruk kontrolü başarısız oldu: ${fetchErr.message}`);
  }

  if (existing) {
    const activeStatuses = new Set(['queued', 'processing', 'ocr_running', 'ai_evaluating', 'waiting_consent']);
    if (activeStatuses.has(existing.job_status)) {
      if (consentApproved && existing.job_status === 'waiting_consent') {
        await admin
          .from('evaluation_jobs')
          .update({ job_status: 'queued', last_error: null, locked_by: null, locked_at: null })
          .eq('id', existing.id);
        setTimeout(() => {
          void processEvaluationQueue();
        }, 50);
        return { jobId: existing.id, alreadyQueued: false, waitingConsent: false };
      }
      return {
        jobId: existing.id,
        alreadyQueued: true,
        waitingConsent: existing.job_status === 'waiting_consent',
      };
    }

    // Re-queue completed/failed job idempotently (unique submission_id constraint)
    const { error: updateErr } = await admin
      .from('evaluation_jobs')
      .update({
        job_status: targetStatus,
        last_error: lastError,
        locked_by: null,
        locked_at: null,
        next_retry_at: null,
      })
      .eq('id', existing.id);

    if (updateErr) {
      throw new Error(`Kuyruk işi güncellenemedi: ${updateErr.message}`);
    }

    await admin
      .from('submissions')
      .update({ submission_status: 'Waiting for Evaluation' })
      .eq('id', submissionId);

    if (consentApproved) {
      setTimeout(() => {
        void processEvaluationQueue();
      }, 50);
    }

    return { jobId: existing.id, alreadyQueued: false, waitingConsent: !consentApproved };
  }

  const { data: inserted, error: insertErr } = await admin
    .from('evaluation_jobs')
    .insert({
      submission_id: submissionId,
      job_status: targetStatus,
      attempts: 0,
      last_error: lastError,
    })
    .select('id')
    .single();

  if (insertErr || !inserted) {
    throw new Error(`Kuyruk kaydı oluşturulamadı: ${insertErr?.message || 'Bilinmeyen hata'}`);
  }

  await admin
    .from('submissions')
    .update({ submission_status: 'Waiting for Evaluation' })
    .eq('id', submissionId);

  if (consentApproved) {
    setTimeout(() => {
      void processEvaluationQueue();
    }, 50);
  }

  return { jobId: inserted.id, alreadyQueued: false, waitingConsent: !consentApproved };
}

export async function processEvaluationQueue(): Promise<void> {
  if (isProcessingQueue || !isSupabaseConfigured()) return;
  isProcessingQueue = true;

  try {
    const admin = requireSupabaseAdmin();

    if (!isAiDataProcessingApproved()) {
      await pauseQueuedJobsForConsent();
      return;
    }

    if (!isGeminiConfigured()) {
      // Do not fail jobs when API key is missing; keep them safely waiting or surface status
      return;
    }

    // Release jobs that were waiting for consent once approval is enabled
    await admin.rpc('release_waiting_consent_jobs');

    const workerId = `node-${crypto.randomUUID().slice(0, 8)}`;

    while (true) {
      const { data: claimedRows, error: claimErr } = await admin.rpc('claim_next_evaluation_job', {
        p_worker_id: workerId,
        p_lease_seconds: 180,
      });

      if (claimErr || !claimedRows || claimedRows.length === 0) break;
      const claimed = claimedRows[0] as { job_id: string; submission_id: string; attempts: number };

      try {
        const { data: sub, error: subErr } = await admin
          .from('submissions')
          .select(
            'id, assignment_id, student_id, title, plain_text, ocr_status, formatting_notes, assignments(id, teacher_id, title, description, writing_type, required_methods, rubric, formatting_rules, status, deadline_at, auto_publish_ai_on_deadline)'
          )
          .eq('id', claimed.submission_id)
          .single();

        if (subErr || !sub || !sub.assignments) {
          throw new Error('Teslim veya ödev kaydı bulunamadı.');
        }

        const assignment = (Array.isArray(sub.assignments) ? sub.assignments[0] : sub.assignments) as {
          id: string;
          teacher_id: string;
          title: string;
          description: string;
          writing_type: WritingType;
          required_methods: ThinkingMethodKey[];
          rubric: RubricCriterion[];
          formatting_rules?: { typeCriteria?: import('../../src/shared/types').WritingTypeCriteria };
          status?: string;
          deadline_at?: string | null;
          auto_publish_ai_on_deadline?: boolean;
        };

        const notesArr = Array.isArray(sub.formatting_notes)
          ? sub.formatting_notes.map((n) => String(n)).filter(Boolean)
          : [];

        const { data: photoFiles } = await admin
          .from('submission_files')
          .select('id, page_number, file_path, mime_type')
          .eq('submission_id', sub.id)
          .order('page_number', { ascending: true });

        const hasPhotos = Array.isArray(photoFiles) && photoFiles.length > 0;
        const needsDirectVision =
          hasPhotos && (!sub.plain_text || String(sub.plain_text).trim().length < 50 || sub.ocr_status === 'pending');

        await admin
          .from('evaluation_jobs')
          .update({ job_status: 'ai_evaluating' })
          .eq('id', claimed.job_id);

        let anonymousEvalId = '';
        let modelId = '';
        let evalResult: import('../../src/shared/types').AiEvaluationResult;
        let promptVersion = EVALUATION_PROMPT_VERSION;

        if (needsDirectVision && photoFiles) {
          const images: Array<{ buffer: Buffer; mimeType: 'image/jpeg' | 'image/png'; pageNumber: 1 | 2 }> = [];
          for (const pf of photoFiles.slice(0, 2)) {
            const buf = await readPrivateFileBuffer(String(pf.file_path));
            images.push({
              buffer: buf,
              mimeType: pf.mime_type === 'image/png' ? 'image/png' : 'image/jpeg',
              pageNumber: pf.page_number === 2 ? 2 : 1,
            });
          }

          const visionRes = await evaluateHandwrittenPhotosWithGemini({
            images,
            assignmentTitle: assignment.title,
            assignmentDescription: assignment.description,
            writingType: assignment.writing_type,
            requiredMethods: assignment.required_methods,
            rubric: assignment.rubric,
            studentTitle: sub.title || undefined,
            typeCriteria: assignment.formatting_rules?.typeCriteria,
            paperLayoutNote: notesArr.length > 0 ? notesArr.join(' ') : undefined,
            isSyntheticTest: false,
          });

          anonymousEvalId = visionRes.anonymousEvalId;
          modelId = visionRes.modelId;
          evalResult = visionRes.result;
          promptVersion = 'v2.0-vision-tr';

          const extractedBody = (visionRes.ocr.rawText || '').trim();
          const finalTitle = (sub.title || '').trim() || visionRes.ocr.extractedTitle || 'El Yazısı Çalışma';
          const finalPlainText = (sub.plain_text || '').trim().length >= 50 ? String(sub.plain_text) : extractedBody;

          await admin
            .from('submissions')
            .update({
              title: finalTitle,
              plain_text: finalPlainText,
              word_count: countTurkishWords(finalPlainText),
              paragraph_count: countParagraphsOrStanzas(finalPlainText, assignment.writing_type),
              ocr_status: 'confirmed',
              ocr_raw_text: extractedBody,
              ocr_confidence: visionRes.ocr.confidence,
            })
            .eq('id', sub.id);
        } else {
          const evalRes = await evaluateEssayWithGemini({
            assignmentTitle: assignment.title,
            assignmentDescription: assignment.description,
            writingType: assignment.writing_type,
            requiredMethods: assignment.required_methods,
            rubric: assignment.rubric,
            essayTitle: sub.title,
            essayBody: sub.plain_text,
            typeCriteria: assignment.formatting_rules?.typeCriteria,
            paperLayoutNote: notesArr.length > 0 ? notesArr.join(' ') : undefined,
            isSyntheticTest: false,
          });
          anonymousEvalId = evalRes.anonymousEvalId;
          modelId = evalRes.modelId;
          evalResult = evalRes.result;
        }

        const evaluatedAt = new Date().toISOString();

        await admin.from('evaluations').delete().eq('submission_id', sub.id);

        const { error: evalInsertErr } = await admin.from('evaluations').insert({
          submission_id: sub.id,
          anonymous_eval_id: anonymousEvalId,
          model_id: modelId,
          evaluation_prompt_version: promptVersion,
          rubric_snapshot: assignment.rubric,
          ai_score: evalResult.totalScore,
          confidence: evalResult.confidence,
          criteria_results: evalResult.criteria,
          thinking_methods: evalResult.thinkingMethods,
          strengths: evalResult.strengths,
          improvements: evalResult.improvements,
          overall_feedback: evalResult.overallFeedback,
          evaluation_status: 'completed',
          evaluated_at: evaluatedAt,
        });

        if (evalInsertErr) {
          throw new Error(`Değerlendirme kaydedilemedi: ${evalInsertErr.message}`);
        }

        await admin
          .from('submissions')
          .update({ submission_status: 'AI Evaluated' })
          .eq('id', sub.id);

        await admin
          .from('evaluation_jobs')
          .update({
            job_status: 'completed',
            completed_at: evaluatedAt,
            locked_by: null,
            locked_at: null,
            last_error: null,
          })
          .eq('id', claimed.job_id);

        const studentCanSeeResult = isSubmissionResultVisibleToStudent({
          publishedAt: null,
          autoPublishAiOnDeadline: assignment.auto_publish_ai_on_deadline,
          assignmentStatus: assignment.status,
          deadlineAt: assignment.deadline_at,
        });

        if (studentCanSeeResult) {
          await createNotification(
            sub.student_id,
            'Değerlendirme Sonucunuz Açıklandı',
            `"${sub.title || 'Yazınız'}" başlıklı çalışmanızın sonuçları görüntülemeye açıldı.`,
            'ai_evaluated_published',
            `/ogrenci/teslim/${sub.id}`,
            {
              pushTitle: 'Değerlendirme Sonucu Hazır',
              pushBody: 'Ödev değerlendirme sonuçlarınız uygulamada görüntülenmeye açıldı.',
              category: 'result',
            }
          );
        }

        if (assignment.teacher_id) {
          await createNotification(
            assignment.teacher_id,
            'AI Ön Değerlendirmesi Tamamlandı',
            `"${sub.title || 'Başlıksız'}" başlıklı öğrenci çalışmasının ön değerlendirmesi incelemenize hazır.`,
            'teacher_review_ready',
            `/ogretmen/incele/${sub.id}`,
            {
              pushTitle: 'Yeni Değerlendirme İncelemeye Hazır',
              pushBody: 'Bir öğrenci çalışması arka planda değerlendirildi ve onayınızı bekliyor.',
              category: 'result',
            }
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Değerlendirme sırasında hata oluştu.';
        const attempts = Number(claimed.attempts || 1);
        const shouldRetry = attempts < MAX_QUEUE_ATTEMPTS;
        const backoffMs = 60_000 * Math.pow(2, attempts - 1);
        const nextRetryIso = new Date(Date.now() + backoffMs).toISOString();

        await admin
          .from('evaluation_jobs')
          .update({
            job_status: shouldRetry ? 'queued' : 'failed',
            last_error: msg,
            locked_by: null,
            locked_at: null,
            next_retry_at: shouldRetry ? nextRetryIso : null,
            completed_at: shouldRetry ? null : new Date().toISOString(),
          })
          .eq('id', claimed.job_id);
      }
    }
  } finally {
    isProcessingQueue = false;
  }
}

export function startDeadlineScheduler(): void {
  const runTick = async () => {
    if (!isSupabaseConfigured()) return;
    try {
      await processExpiredDeadlines();
      await processEvaluationQueue();
    } catch {
      // Keep scheduler alive on transient errors
    }
  };

  void runTick();
  setInterval(() => {
    void runTick();
  }, 60_000).unref();
}
