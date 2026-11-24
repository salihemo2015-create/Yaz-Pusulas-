import crypto from 'node:crypto';
import { getDb, createNotification, logActivity } from '../services/db';
import { evaluateEssayWithGemini, EVALUATION_PROMPT_VERSION } from '../ai/geminiService';
import { validateSubmissionRules } from '../../src/shared/validation';
import type { FormattingRules, RubricCriterion, ThinkingMethodKey, WritingType } from '../../src/shared/types';

let isProcessingQueue = false;

/**
 * Checks all published assignments whose 6-day deadline has passed,
 * locks un-locked submissions, marks the assignment closed, and queues eligible submissions.
 */
export function processExpiredDeadlines(): number {
  const db = getDb();
  const nowIso = new Date().toISOString();

  const expiredAssignments = db
    .prepare(
      `SELECT id, teacher_id, title, writing_type, minimum_words, minimum_paragraphs, formatting_rules
       FROM assignments
       WHERE status = 'published' AND deadline_at IS NOT NULL AND deadline_at <= ?`
    )
    .all(nowIso) as Array<{
    id: string;
    teacher_id: string;
    title: string;
    writing_type: WritingType;
    minimum_words: number;
    minimum_paragraphs: number;
    formatting_rules: string;
  }>;

  for (const assignment of expiredAssignments) {
    db.prepare("UPDATE assignments SET status = 'closed' WHERE id = ?").run(assignment.id);

    const submissions = db
      .prepare(
        `SELECT id, student_id, title, plain_text, submission_status, ocr_status, ocr_confidence, locked_at, reopened_until
         FROM submissions
         WHERE assignment_id = ?`
      )
      .all(assignment.id) as Array<{
      id: string;
      student_id: string;
      title: string;
      plain_text: string;
      submission_status: string;
      ocr_status: string;
      ocr_confidence: number | null;
      locked_at: string | null;
      reopened_until: string | null;
    }>;

    const formattingRules = JSON.parse(assignment.formatting_rules) as FormattingRules;

    for (const sub of submissions) {
      // Do not lock a submission that was individually reopened by teacher and still inside its reopened window
      if (sub.reopened_until && sub.reopened_until > nowIso) continue;
      if (sub.locked_at) continue;

      const fileCountRow = db
        .prepare('SELECT COUNT(*) as cnt FROM submission_files WHERE submission_id = ?')
        .get(sub.id) as { cnt: number };

      const validation = validateSubmissionRules({
        title: sub.title,
        plainText: sub.plain_text,
        writingType: assignment.writing_type,
        minimumWords: assignment.minimum_words,
        minimumParagraphs: assignment.minimum_paragraphs,
        formattingRules,
        isPhotoSubmission: fileCountRow.cnt > 0,
        ocrConfidence: sub.ocr_confidence,
        ocrConfirmed: sub.ocr_status === 'confirmed' || sub.ocr_status === 'none',
        hasIndentInEditor: true,
      });

      const nextStatus = validation.eligible ? 'Waiting for Evaluation' : validation.suggestedStatus;

      db.prepare(
        `UPDATE submissions
         SET locked_at = ?, submission_status = ?, word_count = ?, paragraph_count = ?, formatting_status = ?, formatting_notes = ?
         WHERE id = ?`
      ).run(
        nowIso,
        nextStatus,
        validation.wordCount,
        validation.paragraphCount,
        validation.formattingStatus,
        JSON.stringify(validation.issues),
        sub.id
      );

      if (validation.eligible) {
        enqueueSubmissionForEvaluation(sub.id);
      }
    }

    logActivity(null, 'assignment_deadline_closed', 'assignment', assignment.id, {
      title: assignment.title,
      closedAt: nowIso,
    });
  }

  return expiredAssignments.length;
}

export function enqueueSubmissionForEvaluation(submissionId: string): { jobId: string; alreadyQueued: boolean } {
  const db = getDb();
  const existing = db
    .prepare(
      `SELECT id FROM evaluation_jobs
       WHERE submission_id = ? AND job_status IN ('queued', 'processing', 'ocr_running', 'ai_evaluating')`
    )
    .get(submissionId) as { id: string } | undefined;

  if (existing) {
    return { jobId: existing.id, alreadyQueued: true };
  }

  const jobId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO evaluation_jobs (id, submission_id, job_status, attempts, created_at)
     VALUES (?, ?, 'queued', 0, ?)`
  ).run(jobId, submissionId, new Date().toISOString());

  db.prepare("UPDATE submissions SET submission_status = 'Waiting for Evaluation' WHERE id = ?").run(submissionId);

  // Schedule async processing
  setTimeout(() => {
    void processEvaluationQueue();
  }, 50);

  return { jobId, alreadyQueued: false };
}

export async function processEvaluationQueue(): Promise<void> {
  if (isProcessingQueue) return;
  isProcessingQueue = true;

  try {
    const db = getDb();

    while (true) {
      const nextJob = db
        .prepare(
          `SELECT ej.id, ej.submission_id, ej.attempts
           FROM evaluation_jobs ej
           WHERE ej.job_status = 'queued'
           ORDER BY ej.created_at ASC
           LIMIT 1`
        )
        .get() as { id: string; submission_id: string; attempts: number } | undefined;

      if (!nextJob) break;

      const startedAt = new Date().toISOString();
      db.prepare(
        "UPDATE evaluation_jobs SET job_status = 'processing', attempts = attempts + 1, started_at = ?, last_error = NULL WHERE id = ?"
      ).run(startedAt, nextJob.id);

      try {
        const sub = db
          .prepare(
            `SELECT s.id, s.assignment_id, s.student_id, s.title, s.plain_text,
                    a.title as assignment_title, a.description as assignment_description,
                    a.writing_type, a.required_methods, a.rubric
             FROM submissions s
             JOIN assignments a ON a.id = s.assignment_id
             WHERE s.id = ?`
          )
          .get(nextJob.submission_id) as
          | {
              id: string;
              assignment_id: string;
              student_id: string;
              title: string;
              plain_text: string;
              assignment_title: string;
              assignment_description: string;
              writing_type: WritingType;
              required_methods: string;
              rubric: string;
            }
          | undefined;

        if (!sub) {
          throw new Error('Teslim kaydı bulunamadı.');
        }

        db.prepare("UPDATE evaluation_jobs SET job_status = 'ai_evaluating' WHERE id = ?").run(nextJob.id);

        const requiredMethods = JSON.parse(sub.required_methods) as ThinkingMethodKey[];
        const rubric = JSON.parse(sub.rubric) as RubricCriterion[];

        const evalRes = await evaluateEssayWithGemini({
          assignmentTitle: sub.assignment_title,
          assignmentDescription: sub.assignment_description,
          writingType: sub.writing_type,
          requiredMethods,
          rubric,
          essayTitle: sub.title,
          essayBody: sub.plain_text,
          isSyntheticTest: false,
        });

        const evaluatedAt = new Date().toISOString();
        db.prepare(
          `INSERT INTO evaluations (id, submission_id, anonymous_eval_id, model_id, evaluation_prompt_version, rubric_snapshot, ai_score, confidence, criteria_results, thinking_methods, strengths, improvements, overall_feedback, evaluation_status, evaluated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
        ).run(
          crypto.randomUUID(),
          sub.id,
          evalRes.anonymousEvalId,
          evalRes.modelId,
          EVALUATION_PROMPT_VERSION,
          JSON.stringify(rubric),
          evalRes.result.totalScore,
          evalRes.result.confidence,
          JSON.stringify(evalRes.result.criteria),
          JSON.stringify(evalRes.result.thinkingMethods),
          JSON.stringify(evalRes.result.strengths),
          JSON.stringify(evalRes.result.improvements),
          evalRes.result.overallFeedback,
          evaluatedAt
        );

        db.prepare("UPDATE submissions SET submission_status = 'AI Evaluated' WHERE id = ?").run(sub.id);
        db.prepare("UPDATE evaluation_jobs SET job_status = 'completed', completed_at = ? WHERE id = ?").run(
          evaluatedAt,
          nextJob.id
        );

        createNotification(
          sub.student_id,
          'Yazınız Değerlendirildi',
          `"${sub.title}" başlıklı yazınız yapay zekâ değerlendirmesinden geçti. Öğretmen onayının ardından puanınız açıklanacaktır.`,
          'ai_evaluated',
          `/ogrenci/teslim/${sub.id}`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Değerlendirme sırasında hata oluştu.';
        db.prepare(
          "UPDATE evaluation_jobs SET job_status = 'failed', last_error = ?, completed_at = ? WHERE id = ?"
        ).run(msg, new Date().toISOString(), nextJob.id);
      }
    }
  } finally {
    isProcessingQueue = false;
  }
}

export function startDeadlineScheduler() {
  processExpiredDeadlines();
  setInterval(() => {
    try {
      processExpiredDeadlines();
    } catch {
      // Keep scheduler alive on transient errors
    }
  }, 60_000).unref();
}
