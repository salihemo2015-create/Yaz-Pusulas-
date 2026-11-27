import { Router } from 'express';
import {
  countParagraphsOrStanzas,
  countTurkishWords,
  isPastDeadline,
  shouldAutoCloseAssignment,
  validateSubmissionRules,
} from '../../src/shared/validation';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import {
  createNotification,
  createSupabaseUserClient,
  logActivity,
  requireSupabaseAdmin,
  SupabaseUnavailableError,
} from '../services/supabaseClient';
import { getSignedFileUrl, readPrivateFileBuffer, storePrivateSubmissionFile } from '../services/storage';
import { stripImageMetadata } from '../utils/stripExif';
import { extractHandwritingOcr } from '../ai/geminiService';
import {
  enqueueSubmissionForEvaluation,
  evaluateSubmissionImmediately,
  processExpiredDeadlines,
  syncStudentTriggeredDeadlines,
} from '../jobs/evaluationQueue';
import type {
  CriterionEvaluation,
  FormattingRules,
  RubricCriterion,
  Submission,
  SubmissionFile,
  ThinkingMethodEvaluation,
  WritingType,
} from '../../src/shared/types';

const router = Router();
export const filesRouter = Router();
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

function sendError(res: import('express').Response, err: unknown, fallback = 'İşlem başarısız oldu.') {
  if (err instanceof SupabaseUnavailableError) {
    res.status(503).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: err instanceof Error ? err.message : fallback });
}

function parseJsonValue<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

function canStudentSeeAiEvaluation(submission: Submission): boolean {
  return Boolean(
    submission.teacherFeedback?.publishedAt ||
      (submission.evaluation &&
        ['AI Evaluated', 'Teacher Review', 'Published'].includes(submission.submissionStatus))
  );
}

export async function hydrateSubmission(
  row: Record<string, unknown>,
  accessToken?: string
): Promise<Submission> {
  const admin = requireSupabaseAdmin();
  const submissionId = String(row.id);

  const [filesRes, evalRes, fbRes] = await Promise.all([
    admin
      .from('submission_files')
      .select('*')
      .eq('submission_id', submissionId)
      .order('page_number', { ascending: true }),
    admin
      .from('evaluations')
      .select('*')
      .eq('submission_id', submissionId)
      .order('evaluated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin.from('teacher_feedback').select('*').eq('submission_id', submissionId).maybeSingle(),
  ]);

  const files: SubmissionFile[] = await Promise.all(
    (filesRes.data ?? []).map(async (f) => ({
      id: String(f.id),
      submissionId: String(f.submission_id),
      studentId: String(f.student_id),
      pageNumber: Number(f.page_number) as 1 | 2,
      filePath: String(f.file_path),
      originalFilename: String(f.original_filename),
      mimeType: String(f.mime_type),
      fileSize: Number(f.file_size),
      signedUrl: await getSignedFileUrl({
        fileId: String(f.id),
        filePath: String(f.file_path),
        accessToken,
      }),
      createdAt: String(f.created_at),
    }))
  );

  const evalRow = evalRes.data;
  const feedbackRow = fbRes.data;

  const profObj = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
  const studentName =
    (profObj && typeof profObj === 'object' && 'full_name' in profObj
      ? String((profObj as { full_name: string }).full_name)
      : undefined) || (row.student_name ? String(row.student_name) : undefined);
  const studentEmail =
    (profObj && typeof profObj === 'object' && 'email' in profObj
      ? String((profObj as { email: string }).email)
      : undefined) || (row.student_email ? String(row.student_email) : undefined);
  const studentNumber =
    (profObj && typeof profObj === 'object' && 'student_number' in profObj && (profObj as { student_number?: string | null }).student_number
      ? String((profObj as { student_number: string }).student_number)
      : null);

  return {
    id: submissionId,
    assignmentId: String(row.assignment_id),
    studentId: String(row.student_id),
    studentName,
    studentEmail,
    studentNumber,
    className: row.class_name ? String(row.class_name) : undefined,
    title: String(row.title || ''),
    contentJson: parseJsonValue<Record<string, unknown>>(row.content_json, {}),
    plainText: String(row.plain_text || ''),
    wordCount: Number(row.word_count || 0),
    paragraphCount: Number(row.paragraph_count || 0),
    submissionStatus: row.submission_status as Submission['submissionStatus'],
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    lockedAt: row.locked_at ? String(row.locked_at) : null,
    reopenedUntil: row.reopened_until ? String(row.reopened_until) : null,
    ocrStatus: row.ocr_status as Submission['ocrStatus'],
    ocrRawText: row.ocr_raw_text ? String(row.ocr_raw_text) : null,
    ocrConfidence:
      row.ocr_confidence !== null && row.ocr_confidence !== undefined ? Number(row.ocr_confidence) : null,
    formattingStatus: row.formatting_status as Submission['formattingStatus'],
    formattingNotes: parseJsonValue<string[]>(row.formatting_notes, []),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    files,
    evaluation: evalRow
      ? {
          id: String(evalRow.id),
          submissionId: String(evalRow.submission_id),
          anonymousEvalId: String(evalRow.anonymous_eval_id),
          modelId: String(evalRow.model_id),
          evaluationPromptVersion: String(evalRow.evaluation_prompt_version),
          rubricSnapshot: parseJsonValue<RubricCriterion[]>(evalRow.rubric_snapshot, []),
          aiScore: Number(evalRow.ai_score),
          confidence: Number(evalRow.confidence),
          criteriaResults: parseJsonValue<CriterionEvaluation[]>(evalRow.criteria_results, []),
          thinkingMethods: parseJsonValue<ThinkingMethodEvaluation[]>(evalRow.thinking_methods, []),
          strengths: parseJsonValue<string[]>(evalRow.strengths, []),
          improvements: parseJsonValue<string[]>(evalRow.improvements, []),
          overallFeedback: String(evalRow.overall_feedback),
          evaluationStatus: evalRow.evaluation_status as 'pending' | 'completed' | 'failed',
          evaluatedAt: String(evalRow.evaluated_at),
        }
      : null,
    teacherFeedback: feedbackRow
      ? {
          id: String(feedbackRow.id),
          submissionId: String(feedbackRow.submission_id),
          teacherId: String(feedbackRow.teacher_id),
          teacherScore:
            feedbackRow.teacher_score !== null && feedbackRow.teacher_score !== undefined
              ? Number(feedbackRow.teacher_score)
              : null,
          comment: String(feedbackRow.comment || ''),
          approved: Boolean(feedbackRow.approved),
          publishedAt: feedbackRow.published_at ? String(feedbackRow.published_at) : null,
          updatedAt: String(feedbackRow.updated_at),
        }
      : null,
  };
}

/**
 * Private file proxy backed strictly by Supabase Auth + Supabase private Storage bucket.
 */
filesRouter.get('/signed/:fileId', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const { data: fileRow, error } = await admin
      .from('submission_files')
      .select('id, file_path, mime_type, student_id, submissions(assignments(teacher_id))')
      .eq('id', req.params.fileId)
      .maybeSingle();

    if (error || !fileRow) {
      res.status(404).json({ error: 'Dosya bulunamadı.' });
      return;
    }

    const subRel = Array.isArray(fileRow.submissions) ? fileRow.submissions[0] : fileRow.submissions;
    const assignRel = subRel && (Array.isArray(subRel.assignments) ? subRel.assignments[0] : subRel.assignments);
    const teacherId = assignRel?.teacher_id ? String(assignRel.teacher_id) : '';

    if (
      req.user!.role !== 'admin' &&
      req.user!.id !== fileRow.student_id &&
      req.user!.id !== teacherId
    ) {
      res.status(403).json({ error: 'Bu dosyayı görüntüleme yetkiniz yok.' });
      return;
    }

    const buffer = await readPrivateFileBuffer(fileRow.file_path, req.accessToken);
    res.setHeader('Content-Type', fileRow.mime_type);
    res.setHeader('Cache-Control', 'private, max-age=120');
    res.send(buffer);
  } catch (err) {
    if (err instanceof SupabaseUnavailableError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(404).json({ error: 'Dosya okunamadı.' });
  }
});

/**
 * Student: list own submissions
 */
router.get('/mine', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res) => {
  try {
    await processExpiredDeadlines();
    const userClient = createSupabaseUserClient(req.accessToken!);

    const { data: rows, error } = await userClient
      .from('submissions')
      .select('*, assignments(title, writing_type, deadline_at, minimum_words, minimum_paragraphs, classes(name))')
      .eq('student_id', req.user!.id)
      .order('updated_at', { ascending: false });

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const submissions = await Promise.all(
      (rows ?? []).map(async (r) => {
        const assign = Array.isArray(r.assignments) ? r.assignments[0] : r.assignments;
        const cls = assign && (Array.isArray(assign.classes) ? assign.classes[0] : assign.classes);
        const hydrated = await hydrateSubmission(
          { ...r, class_name: cls?.name },
          req.accessToken
        );
        const published = Boolean(hydrated.teacherFeedback?.publishedAt);
        const showEval = canStudentSeeAiEvaluation(hydrated);
        return {
          ...hydrated,
          assignmentTitle: assign?.title || '',
          writingType: (assign?.writing_type || 'dusunce') as WritingType,
          deadlineAt: assign?.deadline_at ? String(assign.deadline_at) : null,
          minimumWords: Number(assign?.minimum_words || 250),
          evaluation: showEval ? hydrated.evaluation : null,
          teacherFeedback: published ? hydrated.teacherFeedback : null,
        };
      })
    );

    res.json({ submissions });
  } catch (err) {
    sendError(res, err, 'Teslimler yüklenemedi.');
  }
});

/**
 * Student: get or initialize draft for an assignment
 */
router.get('/by-assignment/:assignmentId', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res) => {
  try {
    await processExpiredDeadlines();
    const userClient = createSupabaseUserClient(req.accessToken!);

    const { data: assignment } = await userClient
      .from('assignments')
      .select('*')
      .eq('id', req.params.assignmentId)
      .in('status', ['published', 'closed'])
      .maybeSingle();

    if (!assignment) {
      res.status(404).json({ error: 'Ödev bulunamadı veya sınıfınıza ait değil.' });
      return;
    }

    const { data: existingRow } = await userClient
      .from('submissions')
      .select('*')
      .eq('assignment_id', req.params.assignmentId)
      .eq('student_id', req.user!.id)
      .maybeSingle();

    let row = existingRow;
    if (!row) {
      if (assignment.status === 'closed' || isPastDeadline(assignment.deadline_at, null)) {
        const now = new Date().toISOString();
        res.json({
          submission: {
            id: 'expired-readonly',
            assignmentId: assignment.id,
            studentId: req.user!.id,
            title: '',
            contentJson: {},
            plainText: '',
            wordCount: 0,
            paragraphCount: 0,
            submissionStatus: 'Draft',
            submittedAt: null,
            lockedAt: assignment.deadline_at || now,
            reopenedUntil: null,
            ocrStatus: 'none',
            ocrRawText: null,
            ocrConfidence: null,
            formattingStatus: 'pending',
            formattingNotes: [],
            createdAt: now,
            updatedAt: now,
            files: [],
            evaluation: null,
            teacherFeedback: null,
          },
        });
        return;
      }

      const { data: created, error: createErr } = await userClient
        .from('submissions')
        .insert({
          assignment_id: req.params.assignmentId,
          student_id: req.user!.id,
          title: '',
          content_json: {},
          plain_text: '',
          word_count: 0,
          paragraph_count: 0,
          submission_status: 'Draft',
        })
        .select('*')
        .single();

      if (createErr || !created) {
        res.status(400).json({ error: createErr?.message || 'Taslak oluşturulamadı.' });
        return;
      }
      row = created;
    }

    const hydrated = await hydrateSubmission(row as Record<string, unknown>, req.accessToken);
    const published = Boolean(hydrated.teacherFeedback?.publishedAt);
    const showEval = canStudentSeeAiEvaluation(hydrated);
    res.json({
      submission: {
        ...hydrated,
        evaluation: showEval ? hydrated.evaluation : null,
        teacherFeedback: published ? hydrated.teacherFeedback : null,
      },
    });
  } catch (err) {
    sendError(res, err, 'Taslak yüklenemedi.');
  }
});

/**
 * Student or Teacher: get single submission detail
 */
router.get('/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    await processExpiredDeadlines();
    const admin = requireSupabaseAdmin();

    let { data: row, error } = await admin
      .from('submissions')
      .select('*, profiles(full_name, email, student_number), assignments(teacher_id, classes(name))')
      .eq('id', req.params.id)
      .maybeSingle();

    if (error) {
      const fallbackRes = await admin
        .from('submissions')
        .select('*, profiles(full_name, email), assignments(teacher_id, classes(name))')
        .eq('id', req.params.id)
        .maybeSingle();
      row = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (error || !row) {
      res.status(404).json({ error: 'Teslim bulunamadı.' });
      return;
    }

    const assignRel = Array.isArray(row.assignments) ? row.assignments[0] : row.assignments;
    const clsRel = assignRel && (Array.isArray(assignRel.classes) ? assignRel.classes[0] : assignRel.classes);
    const teacherId = assignRel?.teacher_id ? String(assignRel.teacher_id) : '';

    const isOwner = String(row.student_id) === req.user!.id;
    const isTeacher = teacherId === req.user!.id || req.user!.role === 'admin';
    if (!isOwner && !isTeacher) {
      res.status(403).json({ error: 'Başka bir öğrencinin yazısına erişemezsiniz.' });
      return;
    }

    const hydrated = await hydrateSubmission(
      { ...row, class_name: clsRel?.name },
      req.accessToken
    );

    if (isOwner && !isTeacher) {
      if (!canStudentSeeAiEvaluation(hydrated)) {
        hydrated.evaluation = null;
      }
      if (!hydrated.teacherFeedback?.publishedAt) {
        hydrated.teacherFeedback = null;
      }
    }

    res.json({ submission: hydrated });
  } catch (err) {
    sendError(res, err, 'Teslim detayı yüklenemedi.');
  }
});

/**
 * Student: save draft (enforces deadline lock via both route + PostgreSQL RLS)
 */
router.put('/:assignmentId/draft', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res) => {
  try {
    await processExpiredDeadlines();
    const userClient = createSupabaseUserClient(req.accessToken!);

    const { data: assignment } = await userClient
      .from('assignments')
      .select('*')
      .eq('id', req.params.assignmentId)
      .maybeSingle();

    if (!assignment) {
      res.status(404).json({ error: 'Ödev bulunamadı.' });
      return;
    }

    const { data: existing } = await userClient
      .from('submissions')
      .select('*')
      .eq('assignment_id', req.params.assignmentId)
      .eq('student_id', req.user!.id)
      .maybeSingle();

    const reopenedUntil = existing?.reopened_until ? String(existing.reopened_until) : null;
    const rules = parseJsonValue<FormattingRules>(assignment.formatting_rules, {
      requireTitle: true,
      requireIndent: true,
      marginMm: 10,
      durationDays: 6,
    });
    const cutoff = shouldAutoCloseAssignment({
      status: String(assignment.status),
      deadlineAt: assignment.deadline_at ? String(assignment.deadline_at) : null,
      closeBeforeMinutes: rules.closeBeforeMinutes,
    });
    if (
      existing?.locked_at ||
      (!reopenedUntil && cutoff.shouldClose) ||
      isPastDeadline(assignment.deadline_at ? String(assignment.deadline_at) : null, reopenedUntil)
    ) {
      if (cutoff.shouldClose) {
        await syncStudentTriggeredDeadlines(true);
      }
      res.status(403).json({
        error:
          'Ödevin belirlenen son yükleme eşiğine ulaşıldığı için artık düzenleme yapılamaz. Öğretmeninizden ek süre talep edebilirsiniz.',
      });
      return;
    }

    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 200) : '';
    const plainText = typeof req.body?.plainText === 'string' ? req.body.plainText : '';
    const contentJson =
      req.body?.contentJson && typeof req.body.contentJson === 'object' ? req.body.contentJson : {};

    const writingType = assignment.writing_type as WritingType;
    const wordCount = countTurkishWords(plainText);
    const paragraphCount = countParagraphsOrStanzas(plainText, writingType);

    let savedRow: Record<string, unknown>;
    if (!existing) {
      const { data: inserted, error: insErr } = await userClient
        .from('submissions')
        .insert({
          assignment_id: req.params.assignmentId,
          student_id: req.user!.id,
          title,
          content_json: contentJson,
          plain_text: plainText,
          word_count: wordCount,
          paragraph_count: paragraphCount,
          submission_status: 'Draft',
        })
        .select('*')
        .single();
      if (insErr || !inserted) {
        res.status(403).json({ error: insErr?.message || 'Taslak kaydedilemedi.' });
        return;
      }
      savedRow = inserted;
    } else {
      const { data: updated, error: updErr } = await userClient
        .from('submissions')
        .update({
          title,
          content_json: contentJson,
          plain_text: plainText,
          word_count: wordCount,
          paragraph_count: paragraphCount,
        })
        .eq('id', existing.id)
        .select('*')
        .single();
      if (updErr || !updated) {
        res.status(403).json({ error: updErr?.message || 'Taslak güncellenemedi.' });
        return;
      }
      savedRow = updated;
    }

    res.json({ submission: await hydrateSubmission(savedRow, req.accessToken) });
  } catch (err) {
    sendError(res, err, 'Taslak kaydedilemedi.');
  }
});

/**
 * Student: submit final writing (strict backend deadline + word count + formatting check)
 */
router.post('/:assignmentId/submit', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res) => {
  try {
    await processExpiredDeadlines();
    const userClient = createSupabaseUserClient(req.accessToken!);
    const admin = requireSupabaseAdmin();

    const { data: assignment } = await userClient
      .from('assignments')
      .select('*')
      .eq('id', req.params.assignmentId)
      .maybeSingle();

    if (!assignment) {
      res.status(404).json({ error: 'Ödev bulunamadı.' });
      return;
    }

    const { data: existing } = await userClient
      .from('submissions')
      .select('*')
      .eq('assignment_id', req.params.assignmentId)
      .eq('student_id', req.user!.id)
      .maybeSingle();

    const reopenedUntil = existing?.reopened_until ? String(existing.reopened_until) : null;
    const assignRules = parseJsonValue<FormattingRules>(assignment.formatting_rules, {
      requireTitle: true,
      requireIndent: true,
      marginMm: 10,
      durationDays: 6,
    });
    const cutoff = shouldAutoCloseAssignment({
      status: String(assignment.status),
      deadlineAt: assignment.deadline_at ? String(assignment.deadline_at) : null,
      closeBeforeMinutes: assignRules.closeBeforeMinutes,
    });
    if (
      (assignment.status === 'closed' && !reopenedUntil) ||
      existing?.locked_at ||
      (!reopenedUntil && cutoff.shouldClose) ||
      isPastDeadline(assignment.deadline_at ? String(assignment.deadline_at) : null, reopenedUntil)
    ) {
      if (cutoff.shouldClose) {
        await syncStudentTriggeredDeadlines(true);
      }
      res.status(403).json({ error: 'Ödevin belirlenen son yükleme eşiğine ulaşıldığı için yükleme kapatıldı.' });
      return;
    }

    const title =
      typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 200) : String(existing?.title || '');
    const plainText = typeof req.body?.plainText === 'string' ? req.body.plainText : String(existing?.plain_text || '');
    const contentJson =
      req.body?.contentJson && typeof req.body.contentJson === 'object'
        ? req.body.contentJson
        : parseJsonValue<Record<string, unknown>>(existing?.content_json, {});

    let fileCnt = 0;
    if (existing) {
      const { count } = await admin
        .from('submission_files')
        .select('id', { count: 'exact', head: true })
        .eq('submission_id', existing.id);
      fileCnt = count ?? 0;
    }

    const validation = validateSubmissionRules({
      title,
      plainText,
      writingType: assignment.writing_type as WritingType,
      minimumWords: Number(assignment.minimum_words),
      minimumParagraphs: Number(assignment.minimum_paragraphs),
      formattingRules: parseJsonValue<FormattingRules>(assignment.formatting_rules, {
        requireTitle: true,
        requireIndent: true,
        marginMm: 10,
        durationDays: 6,
      }),
      isPhotoSubmission: fileCnt > 0,
      ocrConfidence:
        existing?.ocr_confidence !== null && existing?.ocr_confidence !== undefined
          ? Number(existing.ocr_confidence)
          : null,
      ocrConfirmed: existing ? existing.ocr_status === 'confirmed' || existing.ocr_status === 'none' : true,
      hasIndentInEditor: true,
    });

    const now = new Date().toISOString();
    const nextStatus = validation.eligible ? 'Submitted' : validation.suggestedStatus;

    let savedRow: Record<string, unknown>;
    if (!existing) {
      const { data: inserted, error: insErr } = await userClient
        .from('submissions')
        .insert({
          assignment_id: req.params.assignmentId,
          student_id: req.user!.id,
          title,
          content_json: contentJson,
          plain_text: plainText,
          word_count: validation.wordCount,
          paragraph_count: validation.paragraphCount,
          submission_status: nextStatus,
          submitted_at: validation.eligible ? now : null,
          formatting_status: validation.formattingStatus,
          formatting_notes: validation.issues,
        })
        .select('*')
        .single();
      if (insErr || !inserted) {
        res.status(403).json({ error: insErr?.message || 'Yazı kaydedilemedi.' });
        return;
      }
      savedRow = inserted;
    } else {
      const { data: updated, error: updErr } = await userClient
        .from('submissions')
        .update({
          title,
          content_json: contentJson,
          plain_text: plainText,
          word_count: validation.wordCount,
          paragraph_count: validation.paragraphCount,
          submission_status: nextStatus,
          submitted_at: validation.eligible ? existing.submitted_at || now : existing.submitted_at,
          formatting_status: validation.formattingStatus,
          formatting_notes: validation.issues,
        })
        .eq('id', existing.id)
        .select('*')
        .single();
      if (updErr || !updated) {
        res.status(403).json({ error: updErr?.message || 'Yazı güncellenemedi.' });
        return;
      }
      savedRow = updated;
    }

    const subId = String(savedRow.id);
    await logActivity(req.user!.id, 'submission_submit_attempted', 'submission', subId, {
      eligible: validation.eligible,
      wordCount: validation.wordCount,
      status: nextStatus,
    });

    if (!validation.eligible) {
      res.status(422).json({
        error: validation.issues[0] || 'Yazı biçim veya kelime şartlarını sağlamıyor.',
        validation,
        submission: await hydrateSubmission(savedRow, req.accessToken),
      });
      return;
    }

    const immediateEvaluation = await evaluateSubmissionImmediately(subId);

    const { data: refreshedRow } = await admin
      .from('submissions')
      .select('*')
      .eq('id', subId)
      .maybeSingle();

    const finalHydrated = await hydrateSubmission(
      (refreshedRow || savedRow) as Record<string, unknown>,
      req.accessToken
    );

    if (!canStudentSeeAiEvaluation(finalHydrated)) {
      finalHydrated.evaluation = null;
    }
    if (!finalHydrated.teacherFeedback?.publishedAt) {
      finalHydrated.teacherFeedback = null;
    }

    if (!immediateEvaluation.evaluated) {
      await createNotification(
        req.user!.id,
        'Yazınız Başarıyla Teslim Edildi',
        `"${title}" başlıklı yazınız (${validation.wordCount} kelime) teslim alındı. Yapay zekâ değerlendirmesi için kuyruğa eklendi.`,
        'submission_received',
        `/ogrenci/teslim/${subId}`
      );
    }

    res.json({
      ok: true,
      validation,
      immediateEvaluation,
      submission: finalHydrated,
    });
  } catch (err) {
    sendError(res, err, 'Yazı teslim edilemedi.');
  }
});

/**
 * Student: upload front (page 1) or back (page 2) handwritten photo with EXIF stripping -> private Supabase Storage
 */
router.post('/:assignmentId/photos', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res) => {
  try {
    await processExpiredDeadlines();
    const userClient = createSupabaseUserClient(req.accessToken!);

    const { data: assignment } = await userClient
      .from('assignments')
      .select('*')
      .eq('id', req.params.assignmentId)
      .maybeSingle();

    if (!assignment) {
      res.status(404).json({ error: 'Ödev bulunamadı.' });
      return;
    }

    const pageNumber = Number(req.body?.pageNumber) === 2 ? 2 : 1;
    const filename = typeof req.body?.filename === 'string' ? req.body.filename.slice(0, 120) : `sayfa-${pageNumber}.jpg`;
    const dataUrl = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64 : '';

    const base64Clean = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    if (!base64Clean) {
      res.status(400).json({ error: 'Fotoğraf verisi bulunamadı.' });
      return;
    }

    const rawBuffer = Buffer.from(base64Clean, 'base64');
    if (rawBuffer.length > MAX_UPLOAD_BYTES) {
      res.status(413).json({ error: 'Fotoğraf boyutu en fazla 5 MB olabilir.' });
      return;
    }
    if (rawBuffer.length < 512) {
      res.status(400).json({ error: 'Görsel çok küçük veya okunaksız görünüyor. Lütfen daha net bir fotoğraf yükleyin.' });
      return;
    }

    let cleanBuffer: Buffer;
    let mimeType: 'image/jpeg' | 'image/png';
    let strippedBytes = 0;
    try {
      const stripped = stripImageMetadata(rawBuffer);
      cleanBuffer = stripped.cleanBuffer;
      mimeType = stripped.mimeType;
      strippedBytes = stripped.strippedBytes;
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Geçersiz görsel formatı.' });
      return;
    }

    let { data: sub } = await userClient
      .from('submissions')
      .select('*')
      .eq('assignment_id', req.params.assignmentId)
      .eq('student_id', req.user!.id)
      .maybeSingle();

    const reopenedUntil = sub?.reopened_until ? String(sub.reopened_until) : null;
    const photoRules = parseJsonValue<FormattingRules>(assignment.formatting_rules, {
      requireTitle: true,
      requireIndent: true,
      marginMm: 10,
      durationDays: 6,
    });
    const photoCutoff = shouldAutoCloseAssignment({
      status: String(assignment.status),
      deadlineAt: assignment.deadline_at ? String(assignment.deadline_at) : null,
      closeBeforeMinutes: photoRules.closeBeforeMinutes,
    });
    if (
      (assignment.status === 'closed' && !reopenedUntil) ||
      sub?.locked_at ||
      (!reopenedUntil && photoCutoff.shouldClose) ||
      isPastDeadline(assignment.deadline_at ? String(assignment.deadline_at) : null, reopenedUntil)
    ) {
      if (photoCutoff.shouldClose) {
        await syncStudentTriggeredDeadlines(true);
      }
      res.status(403).json({ error: 'Ödevin belirlenen son yükleme eşiğine ulaşıldığı için fotoğraf yüklenemez.' });
      return;
    }

    if (!sub) {
      const { data: created, error: createErr } = await userClient
        .from('submissions')
        .insert({
          assignment_id: req.params.assignmentId,
          student_id: req.user!.id,
          title: '',
          content_json: {},
          plain_text: '',
          word_count: 0,
          paragraph_count: 0,
          submission_status: 'OCR Review',
          ocr_status: 'pending',
        })
        .select('*')
        .single();
      if (createErr || !created) {
        res.status(403).json({ error: createErr?.message || 'Teslim kaydı oluşturulamadı.' });
        return;
      }
      sub = created;
    }

    const subId = String(sub.id);
    const stored = await storePrivateSubmissionFile({
      studentId: req.user!.id,
      submissionId: subId,
      pageNumber,
      cleanBuffer,
      mimeType,
      accessToken: req.accessToken,
    });

    const { data: existingFile } = await userClient
      .from('submission_files')
      .select('id')
      .eq('submission_id', subId)
      .eq('page_number', pageNumber)
      .maybeSingle();

    let fileId: string;
    if (existingFile) {
      fileId = existingFile.id;
      const { error: fileUpdErr } = await userClient
        .from('submission_files')
        .update({
          file_path: stored.filePath,
          original_filename: filename,
          mime_type: mimeType,
          file_size: cleanBuffer.length,
        })
        .eq('id', fileId);
      if (fileUpdErr) {
        res.status(400).json({ error: fileUpdErr.message });
        return;
      }
    } else {
      const { data: insertedFile, error: fileInsErr } = await userClient
        .from('submission_files')
        .insert({
          submission_id: subId,
          student_id: req.user!.id,
          page_number: pageNumber,
          file_path: stored.filePath,
          original_filename: filename,
          mime_type: mimeType,
          file_size: cleanBuffer.length,
        })
        .select('id')
        .single();
      if (fileInsErr || !insertedFile) {
        res.status(400).json({ error: fileInsErr?.message || 'Dosya kaydı eklenemedi.' });
        return;
      }
      fileId = insertedFile.id;
    }

    const { data: updatedSub } = await userClient
      .from('submissions')
      .update({ ocr_status: 'pending' })
      .eq('id', subId)
      .select('*')
      .single();

    await logActivity(req.user!.id, 'photo_uploaded_exif_stripped', 'submission_file', fileId, {
      pageNumber,
      strippedBytes,
      storageMode: stored.storageMode,
    });

    res.json({
      ok: true,
      strippedBytes,
      submission: await hydrateSubmission((updatedSub || sub) as Record<string, unknown>, req.accessToken),
    });
  } catch (err) {
    sendError(res, err, 'Fotoğraf yüklenemedi.');
  }
});

/**
 * Student: run Gemini OCR on uploaded photos
 */
router.post('/:assignmentId/ocr', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res) => {
  try {
    const userClient = createSupabaseUserClient(req.accessToken!);
    const { data: sub } = await userClient
      .from('submissions')
      .select('*')
      .eq('assignment_id', req.params.assignmentId)
      .eq('student_id', req.user!.id)
      .maybeSingle();

    if (!sub) {
      res.status(404).json({ error: 'Önce en az bir sayfa fotoğrafı yükleyin.' });
      return;
    }

    const { data: files } = await userClient
      .from('submission_files')
      .select('file_path, mime_type, page_number')
      .eq('submission_id', sub.id)
      .order('page_number', { ascending: true });

    if (!files || files.length === 0) {
      res.status(400).json({ error: 'OCR için yüklenmiş fotoğraf bulunamadı.' });
      return;
    }

    try {
      const buffers = await Promise.all(
        files.map(async (f) => ({
          buffer: await readPrivateFileBuffer(f.file_path, req.accessToken),
          mimeType: f.mime_type as 'image/jpeg' | 'image/png',
          pageNumber: f.page_number as 1 | 2,
        }))
      );

      const { ocr } = await extractHandwritingOcr({ images: buffers });
      const joinedBody = ocr.paragraphs.length > 0 ? ocr.paragraphs.join('\n\n') : ocr.rawText;

      const nextTitle = String(sub.title || '').trim() ? sub.title : ocr.extractedTitle;
      const nextPlainText = String(sub.plain_text || '').trim() ? sub.plain_text : joinedBody;

      const { data: updated, error: updErr } = await userClient
        .from('submissions')
        .update({
          ocr_status: 'review',
          ocr_raw_text: joinedBody,
          ocr_confidence: ocr.confidence,
          title: nextTitle,
          plain_text: nextPlainText,
          submission_status: 'OCR Review',
        })
        .eq('id', sub.id)
        .select('*')
        .single();

      if (updErr) {
        throw new Error(updErr.message);
      }

      await createNotification(
        req.user!.id,
        'OCR Metni İncelemenizi Bekliyor',
        'Fotoğraftan çıkarılan metin hazırlandı. Lütfen hatalı kelimeleri kontrol edip onaylayın.',
        'ocr_review',
        `/ogrenci/ocr/${req.params.assignmentId}`
      );

      res.json({
        ocr,
        submission: await hydrateSubmission((updated || sub) as Record<string, unknown>, req.accessToken),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'OCR işlemi başarısız oldu.';
      await userClient.from('submissions').update({ ocr_status: 'failed' }).eq('id', sub.id);
      res.status(422).json({ error: msg });
    }
  } catch (err) {
    sendError(res, err, 'OCR işlemi başlatılamadı.');
  }
});

/**
 * Student: confirm corrected OCR text and sync it to submission body
 */
router.post('/:assignmentId/ocr/confirm', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res) => {
  try {
    const userClient = createSupabaseUserClient(req.accessToken!);
    const { data: sub } = await userClient
      .from('submissions')
      .select('*')
      .eq('assignment_id', req.params.assignmentId)
      .eq('student_id', req.user!.id)
      .maybeSingle();

    const { data: assignment } = await userClient
      .from('assignments')
      .select('id, writing_type, minimum_words, minimum_paragraphs, formatting_rules, status, deadline_at')
      .eq('id', req.params.assignmentId)
      .maybeSingle();

    if (!sub || !assignment) {
      res.status(404).json({ error: 'Teslim bulunamadı.' });
      return;
    }

    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const plainText = typeof req.body?.plainText === 'string' ? req.body.plainText : '';
    const submitImmediately = Boolean(req.body?.submitImmediately);
    const writingType = assignment.writing_type as WritingType;
    const wordCount = countTurkishWords(plainText);
    const paragraphCount = countParagraphsOrStanzas(plainText, writingType);

    const ocrRules = parseJsonValue<FormattingRules>(assignment.formatting_rules, {
      requireTitle: true,
      requireIndent: true,
      marginMm: 10,
      durationDays: 6,
    });

    if (submitImmediately) {
      const reopenedUntil = sub.reopened_until ? String(sub.reopened_until) : null;
      const cutoff = shouldAutoCloseAssignment({
        status: String(assignment.status),
        deadlineAt: assignment.deadline_at ? String(assignment.deadline_at) : null,
        closeBeforeMinutes: ocrRules.closeBeforeMinutes,
      });
      if (
        (assignment.status === 'closed' && !reopenedUntil) ||
        sub.locked_at ||
        (!reopenedUntil && cutoff.shouldClose) ||
        isPastDeadline(assignment.deadline_at ? String(assignment.deadline_at) : null, reopenedUntil)
      ) {
        if (cutoff.shouldClose) await syncStudentTriggeredDeadlines(true);
        res.status(403).json({ error: 'Ödevin belirlenen son yükleme eşiğine ulaşıldığı için gönderim kapatıldı.' });
        return;
      }

      const validation = validateSubmissionRules({
        title,
        plainText,
        writingType,
        minimumWords: Number(assignment.minimum_words),
        minimumParagraphs: Number(assignment.minimum_paragraphs),
        formattingRules: ocrRules,
        isPhotoSubmission: true,
        ocrConfidence:
          sub.ocr_confidence !== null && sub.ocr_confidence !== undefined ? Number(sub.ocr_confidence) : null,
        ocrConfirmed: true,
        hasIndentInEditor: true,
      });

      const now = new Date().toISOString();
      const nextStatus = validation.eligible ? 'Submitted' : validation.suggestedStatus;

      const { data: updated, error: updErr } = await userClient
        .from('submissions')
        .update({
          title,
          plain_text: plainText,
          word_count: validation.wordCount,
          paragraph_count: validation.paragraphCount,
          ocr_status: 'confirmed',
          submission_status: nextStatus,
          submitted_at: validation.eligible ? sub.submitted_at || now : sub.submitted_at,
          formatting_status: validation.formattingStatus,
          formatting_notes: validation.issues,
        })
        .eq('id', sub.id)
        .select('*')
        .single();

      if (updErr || !updated) {
        res.status(400).json({ error: updErr?.message || 'OCR onayı kaydedilemedi.' });
        return;
      }

      await logActivity(req.user!.id, 'ocr_text_confirmed_and_submitted', 'submission', String(sub.id), {
        wordCount: validation.wordCount,
        eligible: validation.eligible,
      });

      if (!validation.eligible) {
        res.status(422).json({
          error: validation.issues[0] || 'Yazı biçim veya kelime şartlarını sağlamıyor.',
          validation,
          submission: await hydrateSubmission(updated as Record<string, unknown>, req.accessToken),
        });
        return;
      }

      const immediateEvaluation = await evaluateSubmissionImmediately(String(sub.id));
      const admin = requireSupabaseAdmin();
      const { data: refreshed } = await admin.from('submissions').select('*').eq('id', sub.id).maybeSingle();
      const finalHydrated = await hydrateSubmission((refreshed || updated) as Record<string, unknown>, req.accessToken);
      if (!canStudentSeeAiEvaluation(finalHydrated)) {
        finalHydrated.evaluation = null;
      }
      if (!finalHydrated.teacherFeedback?.publishedAt) {
        finalHydrated.teacherFeedback = null;
      }

      res.json({
        ok: true,
        validation,
        immediateEvaluation,
        submission: finalHydrated,
      });
      return;
    }

    const { data: updated, error: updErr } = await userClient
      .from('submissions')
      .update({
        title,
        plain_text: plainText,
        word_count: wordCount,
        paragraph_count: paragraphCount,
        ocr_status: 'confirmed',
        submission_status: 'Draft',
      })
      .eq('id', sub.id)
      .select('*')
      .single();

    if (updErr || !updated) {
      res.status(400).json({ error: updErr?.message || 'OCR onayı kaydedilemedi.' });
      return;
    }

    await logActivity(req.user!.id, 'ocr_text_confirmed', 'submission', String(sub.id), { wordCount });
    res.json({ submission: await hydrateSubmission(updated as Record<string, unknown>, req.accessToken) });
  } catch (err) {
    sendError(res, err, 'OCR metni onaylanamadı.');
  }
});

/**
 * Teacher: list all submissions for an assignment (including missing students)
 */
router.get('/teacher/by-assignment/:assignmentId', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    await processExpiredDeadlines();
    const admin = requireSupabaseAdmin();

    const { data: assignment } = await admin
      .from('assignments')
      .select('id, class_id, teacher_id')
      .eq('id', req.params.assignmentId)
      .eq('teacher_id', req.user!.id)
      .maybeSingle();

    if (!assignment) {
      res.status(404).json({ error: 'Ödev bulunamadı.' });
      return;
    }

    const memRes = await admin
      .from('class_memberships')
      .select('student_id, profiles(id, full_name, email, student_number)')
      .eq('class_id', assignment.class_id)
      .eq('status', 'active');

    type TeacherMemRow = {
      student_id: string;
      profiles:
        | { id: string; full_name: string; email: string; student_number?: string | null }
        | Array<{ id: string; full_name: string; email: string; student_number?: string | null }>
        | null;
    };

    let memberships = (memRes.data ?? []) as TeacherMemRow[];
    if (memRes.error) {
      const fallbackMem = await admin
        .from('class_memberships')
        .select('student_id, profiles(id, full_name, email)')
        .eq('class_id', assignment.class_id)
        .eq('status', 'active');
      memberships = (fallbackMem.data ?? []) as TeacherMemRow[];
    }

    const subRes = await admin
      .from('submissions')
      .select('*, profiles(full_name, email, student_number)')
      .eq('assignment_id', req.params.assignmentId);

    let subRows = (subRes.data ?? []) as Array<Record<string, unknown>>;
    if (subRes.error) {
      const fallbackSub = await admin
        .from('submissions')
        .select('*, profiles(full_name, email)')
        .eq('assignment_id', req.params.assignmentId);
      subRows = (fallbackSub.data ?? []) as Array<Record<string, unknown>>;
    }

    const hydratedMap = new Map<string, Submission>();
    for (const r of subRows ?? []) {
      hydratedMap.set(String(r.student_id), await hydrateSubmission(r as Record<string, unknown>, req.accessToken));
    }

    const students = (memberships ?? [])
      .map((m) => {
        const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
        return p
          ? {
              id: String(p.id),
              fullName: String(p.full_name),
              email: String(p.email),
              studentNumber: (p as { student_number?: string | null }).student_number || null,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'tr'));

    const entries = students.map((st) => ({
      studentId: st.id,
      studentName: st.fullName,
      studentEmail: st.email,
      studentNumber: st.studentNumber,
      submission: hydratedMap.get(st.id) || null,
    }));

    res.json({ entries });
  } catch (err) {
    sendError(res, err, 'Ödev teslimleri yüklenemedi.');
  }
});

/**
 * Teacher: review, override score, add comment, approve/publish or withdraw
 */
router.post('/:id/teacher-review', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const { data: row } = await admin
      .from('submissions')
      .select('*, assignments(teacher_id, title)')
      .eq('id', req.params.id)
      .maybeSingle();

    const assignRel = row && (Array.isArray(row.assignments) ? row.assignments[0] : row.assignments);
    if (!row || !assignRel || assignRel.teacher_id !== req.user!.id) {
      res.status(404).json({ error: 'Yazı bulunamadı veya yetkiniz yok.' });
      return;
    }

    const teacherScoreRaw = req.body?.teacherScore;
    const teacherScore =
      teacherScoreRaw !== null && teacherScoreRaw !== undefined && teacherScoreRaw !== ''
        ? Math.max(0, Math.min(100, Math.round(Number(teacherScoreRaw))))
        : null;
    const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim() : '';
    const approved = Boolean(req.body?.approved);
    const publish = Boolean(req.body?.publish);
    const now = new Date().toISOString();
    const publishedAt = publish ? now : null;

    const userClient = createSupabaseUserClient(req.accessToken!);
    const { data: existingFb } = await userClient
      .from('teacher_feedback')
      .select('id')
      .eq('submission_id', req.params.id)
      .maybeSingle();

    if (existingFb) {
      const { error: updErr } = await userClient
        .from('teacher_feedback')
        .update({
          teacher_score: teacherScore,
          comment,
          approved,
          published_at: publishedAt,
        })
        .eq('submission_id', req.params.id);
      if (updErr) {
        res.status(400).json({ error: updErr.message });
        return;
      }
    } else {
      const { error: insErr } = await userClient.from('teacher_feedback').insert({
        submission_id: req.params.id,
        teacher_id: req.user!.id,
        teacher_score: teacherScore,
        comment,
        approved,
        published_at: publishedAt,
      });
      if (insErr) {
        res.status(400).json({ error: insErr.message });
        return;
      }
    }

    const nextStatus = publish ? 'Published' : approved ? 'Teacher Review' : String(row.submission_status);
    await userClient.from('submissions').update({ submission_status: nextStatus }).eq('id', req.params.id);

    if (publish) {
      await createNotification(
        String(row.student_id),
        'Öğretmen Değerlendirmesi Yayımlandı',
        `"${String(assignRel.title)}" ödeviniz için öğretmen puanı ve yorumu yayımlandı.`,
        'teacher_commented',
        `/ogrenci/teslim/${req.params.id}`
      );
    }

    await logActivity(
      req.user!.id,
      publish ? 'teacher_feedback_published' : 'teacher_feedback_saved',
      'submission',
      req.params.id,
      { teacherScore, approved, publish }
    );

    let { data: updated } = await admin
      .from('submissions')
      .select('*, profiles(full_name, email, student_number)')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!updated) {
      const fallbackUpd = await admin
        .from('submissions')
        .select('*, profiles(full_name, email)')
        .eq('id', req.params.id)
        .single();
      updated = fallbackUpd.data;
    }

    res.json({ submission: await hydrateSubmission(updated as Record<string, unknown>, req.accessToken) });
  } catch (err) {
    sendError(res, err, 'Öğretmen değerlendirmesi kaydedilemedi.');
  }
});

/**
 * Teacher: reopen a locked submission for a specific student
 */
router.post('/:id/reopen', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const extraHours = Math.max(1, Math.min(168, Number(req.body?.extraHours || 24)));
    const admin = requireSupabaseAdmin();
    const { data: row } = await admin
      .from('submissions')
      .select('id, student_id, assignments(teacher_id, title)')
      .eq('id', req.params.id)
      .maybeSingle();

    const assignRel = row && (Array.isArray(row.assignments) ? row.assignments[0] : row.assignments);
    if (!row || !assignRel || assignRel.teacher_id !== req.user!.id) {
      res.status(404).json({ error: 'Teslim bulunamadı.' });
      return;
    }

    const reopenedUntil = new Date(Date.now() + extraHours * 60 * 60 * 1000).toISOString();
    const { error: updErr } = await admin
      .from('submissions')
      .update({
        locked_at: null,
        reopened_until: reopenedUntil,
        submission_status: 'Reopened',
      })
      .eq('id', row.id);

    if (updErr) {
      res.status(400).json({ error: updErr.message });
      return;
    }

    await createNotification(
      row.student_id,
      'Ödeviniz Yeniden Açıldı',
      `"${assignRel.title}" ödevi öğretmeniniz tarafından ${extraHours} saatliğine yeniden düzenlemeye açıldı.`,
      'submission_reopened',
      '/ogrenci/odevler'
    );

    await logActivity(req.user!.id, 'submission_reopened', 'submission', row.id, {
      extraHours,
      reopenedUntil,
    });
    res.json({ ok: true, reopenedUntil });
  } catch (err) {
    sendError(res, err, 'Teslim yeniden açılamadı.');
  }
});

export default router;
