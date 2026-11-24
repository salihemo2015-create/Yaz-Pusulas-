import { Router } from 'express';
import crypto from 'node:crypto';
import {
  countParagraphsOrStanzas,
  countTurkishWords,
  isPastDeadline,
  validateSubmissionRules,
} from '../../src/shared/validation';
import { requireAuth, requireRole, resolveUserFromRequest, type AuthenticatedRequest } from '../middleware/auth';
import { createNotification, getDb, logActivity } from '../services/db';
import { getSignedFileUrl, readPrivateFileBuffer, storePrivateSubmissionFile } from '../services/storage';
import { stripImageMetadata } from '../utils/stripExif';
import { verifyFileAccessToken } from '../utils/authCrypto';
import { extractHandwritingOcr } from '../ai/geminiService';
import { enqueueSubmissionForEvaluation, processExpiredDeadlines } from '../jobs/evaluationQueue';
import type { FormattingRules, Submission, SubmissionFile, WritingType } from '../../src/shared/types';

const router = Router();
export const filesRouter = Router();
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

async function hydrateSubmission(row: Record<string, unknown>, viewerId: string): Promise<Submission> {
  const db = getDb();
  const filesRows = db
    .prepare('SELECT * FROM submission_files WHERE submission_id = ? ORDER BY page_number ASC')
    .all(String(row.id)) as Array<Record<string, unknown>>;

  const files: SubmissionFile[] = await Promise.all(
    filesRows.map(async (f) => ({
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
        viewerId,
      }),
      createdAt: String(f.created_at),
    }))
  );

  const evalRow = db
    .prepare('SELECT * FROM evaluations WHERE submission_id = ? ORDER BY evaluated_at DESC LIMIT 1')
    .get(String(row.id)) as Record<string, unknown> | undefined;

  const feedbackRow = db
    .prepare('SELECT * FROM teacher_feedback WHERE submission_id = ?')
    .get(String(row.id)) as Record<string, unknown> | undefined;

  return {
    id: String(row.id),
    assignmentId: String(row.assignment_id),
    studentId: String(row.student_id),
    studentName: row.student_name ? String(row.student_name) : undefined,
    studentEmail: row.student_email ? String(row.student_email) : undefined,
    className: row.class_name ? String(row.class_name) : undefined,
    title: String(row.title || ''),
    contentJson: JSON.parse(String(row.content_json || '{}')) as Record<string, unknown>,
    plainText: String(row.plain_text || ''),
    wordCount: Number(row.word_count || 0),
    paragraphCount: Number(row.paragraph_count || 0),
    submissionStatus: row.submission_status as Submission['submissionStatus'],
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    lockedAt: row.locked_at ? String(row.locked_at) : null,
    reopenedUntil: row.reopened_until ? String(row.reopened_until) : null,
    ocrStatus: row.ocr_status as Submission['ocrStatus'],
    ocrRawText: row.ocr_raw_text ? String(row.ocr_raw_text) : null,
    ocrConfidence: row.ocr_confidence !== null && row.ocr_confidence !== undefined ? Number(row.ocr_confidence) : null,
    formattingStatus: row.formatting_status as Submission['formattingStatus'],
    formattingNotes: JSON.parse(String(row.formatting_notes || '[]')) as string[],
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
          rubricSnapshot: JSON.parse(String(evalRow.rubric_snapshot)),
          aiScore: Number(evalRow.ai_score),
          confidence: Number(evalRow.confidence),
          criteriaResults: JSON.parse(String(evalRow.criteria_results)),
          thinkingMethods: JSON.parse(String(evalRow.thinking_methods)),
          strengths: JSON.parse(String(evalRow.strengths)),
          improvements: JSON.parse(String(evalRow.improvements)),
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
 * Signed private file reader (authorizes session + HMAC expiry signature).
 */
filesRouter.get('/signed/:fileId', async (req, res) => {
  const user = await resolveUserFromRequest(req);
  const viewerId = typeof req.query.viewer === 'string' ? req.query.viewer : '';
  const exp = Number(req.query.exp || 0);
  const sig = typeof req.query.sig === 'string' ? req.query.sig : '';

  if (!user || user.id !== viewerId || !verifyFileAccessToken(req.params.fileId, viewerId, exp, sig)) {
    res.status(403).json({ error: 'Dosya erişim imzası geçersiz veya süresi dolmuş.' });
    return;
  }

  const db = getDb();
  const fileRow = db
    .prepare(
      `SELECT sf.*, a.teacher_id
       FROM submission_files sf
       JOIN submissions s ON s.id = sf.submission_id
       JOIN assignments a ON a.id = s.assignment_id
       WHERE sf.id = ?`
    )
    .get(req.params.fileId) as { file_path: string; mime_type: string; student_id: string; teacher_id: string } | undefined;

  if (!fileRow) {
    res.status(404).json({ error: 'Dosya bulunamadı.' });
    return;
  }

  if (user.role !== 'admin' && user.id !== fileRow.student_id && user.id !== fileRow.teacher_id) {
    res.status(403).json({ error: 'Bu dosyayı görüntüleme yetkiniz yok.' });
    return;
  }

  try {
    const buffer = await readPrivateFileBuffer(fileRow.file_path);
    res.setHeader('Content-Type', fileRow.mime_type);
    res.setHeader('Cache-Control', 'private, max-age=120');
    res.send(buffer);
  } catch {
    res.status(404).json({ error: 'Dosya okunamadı.' });
  }
});

/**
 * Student: list own submissions
 */
router.get('/mine', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res) => {
  processExpiredDeadlines();
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT s.*, a.title as assignment_title, a.writing_type, a.deadline_at, a.minimum_words, a.minimum_paragraphs,
              c.name as class_name
       FROM submissions s
       JOIN assignments a ON a.id = s.assignment_id
       JOIN classes c ON c.id = a.class_id
       WHERE s.student_id = ?
       ORDER BY s.updated_at DESC`
    )
    .all(req.user!.id) as Array<Record<string, unknown>>;

  const submissions = await Promise.all(
    rows.map(async (r) => {
      const hydrated = await hydrateSubmission(r, req.user!.id);
      // Hide unpublished AI score/feedback from student until teacher publishes
      const published = Boolean(hydrated.teacherFeedback?.publishedAt);
      return {
        ...hydrated,
        assignmentTitle: String(r.assignment_title),
        writingType: r.writing_type as WritingType,
        deadlineAt: r.deadline_at ? String(r.deadline_at) : null,
        minimumWords: Number(r.minimum_words),
        evaluation: published ? hydrated.evaluation : null,
        teacherFeedback: published ? hydrated.teacherFeedback : null,
      };
    })
  );

  res.json({ submissions });
});

/**
 * Student: get or initialize draft for an assignment
 */
router.get('/by-assignment/:assignmentId', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res) => {
  processExpiredDeadlines();
  const db = getDb();

  const assignment = db
    .prepare(
      `SELECT a.* FROM assignments a
       JOIN class_memberships cm ON cm.class_id = a.class_id
       WHERE a.id = ? AND cm.student_id = ? AND cm.status = 'active'`
    )
    .get(req.params.assignmentId, req.user!.id) as Record<string, unknown> | undefined;

  if (!assignment) {
    res.status(404).json({ error: 'Ödev bulunamadı veya sınıfınıza ait değil.' });
    return;
  }

  let row = db
    .prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?')
    .get(req.params.assignmentId, req.user!.id) as Record<string, unknown> | undefined;

  if (!row) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO submissions (id, assignment_id, student_id, title, content_json, plain_text, word_count, paragraph_count, submission_status, created_at, updated_at)
       VALUES (?, ?, ?, '', '{}', '', 0, 0, 'Draft', ?, ?)`
    ).run(id, req.params.assignmentId, req.user!.id, now, now);
    row = db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) as Record<string, unknown>;
  }

  const hydrated = await hydrateSubmission(row, req.user!.id);
  const published = Boolean(hydrated.teacherFeedback?.publishedAt);
  res.json({
    submission: {
      ...hydrated,
      evaluation: published ? hydrated.evaluation : null,
      teacherFeedback: published ? hydrated.teacherFeedback : null,
    },
  });
});

/**
 * Student: get single submission detail
 */
router.get('/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
  processExpiredDeadlines();
  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.*, p.full_name as student_name, p.email as student_email, c.name as class_name, a.teacher_id
       FROM submissions s
       JOIN profiles p ON p.id = s.student_id
       JOIN assignments a ON a.id = s.assignment_id
       JOIN classes c ON c.id = a.class_id
       WHERE s.id = ?`
    )
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Teslim bulunamadı.' });
    return;
  }

  const isOwner = String(row.student_id) === req.user!.id;
  const isTeacher = String(row.teacher_id) === req.user!.id || req.user!.role === 'admin';
  if (!isOwner && !isTeacher) {
    res.status(403).json({ error: 'Başka bir öğrencinin yazısına erişemezsiniz.' });
    return;
  }

  const hydrated = await hydrateSubmission(row, req.user!.id);
  if (isOwner && !isTeacher && !hydrated.teacherFeedback?.publishedAt) {
    hydrated.evaluation = null;
    hydrated.teacherFeedback = null;
  }
  res.json({ submission: hydrated });
});

/**
 * Student: save draft (enforces deadline lock!)
 */
router.put('/:assignmentId/draft', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res) => {
  processExpiredDeadlines();
  const db = getDb();

  const assignment = db
    .prepare(
      `SELECT a.* FROM assignments a
       JOIN class_memberships cm ON cm.class_id = a.class_id
       WHERE a.id = ? AND cm.student_id = ? AND cm.status = 'active'`
    )
    .get(req.params.assignmentId, req.user!.id) as Record<string, unknown> | undefined;

  if (!assignment) {
    res.status(404).json({ error: 'Ödev bulunamadı.' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?')
    .get(req.params.assignmentId, req.user!.id) as Record<string, unknown> | undefined;

  const reopenedUntil = existing?.reopened_until ? String(existing.reopened_until) : null;
  if (
    existing?.locked_at ||
    isPastDeadline(assignment.deadline_at ? String(assignment.deadline_at) : null, reopenedUntil)
  ) {
    res.status(403).json({
      error: 'Ödevin 6 günlük teslim süresi dolduğu için artık düzenleme yapılamaz. Öğretmeninizden ek süre talep edebilirsiniz.',
    });
    return;
  }

  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 200) : '';
  const plainText = typeof req.body?.plainText === 'string' ? req.body.plainText : '';
  const contentJson = req.body?.contentJson && typeof req.body.contentJson === 'object' ? req.body.contentJson : {};

  const writingType = assignment.writing_type as WritingType;
  const wordCount = countTurkishWords(plainText);
  const paragraphCount = countParagraphsOrStanzas(plainText, writingType);
  const now = new Date().toISOString();

  if (!existing) {
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO submissions (id, assignment_id, student_id, title, content_json, plain_text, word_count, paragraph_count, submission_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Draft', ?, ?)`
    ).run(id, req.params.assignmentId, req.user!.id, title, JSON.stringify(contentJson), plainText, wordCount, paragraphCount, now, now);
  } else {
    db.prepare(
      `UPDATE submissions
       SET title = ?, content_json = ?, plain_text = ?, word_count = ?, paragraph_count = ?, updated_at = ?
       WHERE id = ?`
    ).run(title, JSON.stringify(contentJson), plainText, wordCount, paragraphCount, now, String(existing.id));
  }

  const updated = db
    .prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?')
    .get(req.params.assignmentId, req.user!.id) as Record<string, unknown>;
  res.json({ submission: await hydrateSubmission(updated, req.user!.id) });
});

/**
 * Student: submit final writing (strict backend deadline + word count + formatting check)
 */
router.post('/:assignmentId/submit', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res) => {
  processExpiredDeadlines();
  const db = getDb();

  const assignment = db
    .prepare(
      `SELECT a.* FROM assignments a
       JOIN class_memberships cm ON cm.class_id = a.class_id
       WHERE a.id = ? AND cm.student_id = ? AND cm.status = 'active'`
    )
    .get(req.params.assignmentId, req.user!.id) as Record<string, unknown> | undefined;

  if (!assignment) {
    res.status(404).json({ error: 'Ödev bulunamadı.' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?')
    .get(req.params.assignmentId, req.user!.id) as Record<string, unknown> | undefined;

  const reopenedUntil = existing?.reopened_until ? String(existing.reopened_until) : null;
  if (
    assignment.status === 'closed' && !reopenedUntil ||
    isPastDeadline(assignment.deadline_at ? String(assignment.deadline_at) : null, reopenedUntil)
  ) {
    res.status(403).json({
      error: 'Teslim süresi sona erdiği için yazınız gönderilemedi.',
    });
    return;
  }

  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 200) : String(existing?.title || '');
  const plainText = typeof req.body?.plainText === 'string' ? req.body.plainText : String(existing?.plain_text || '');
  const contentJson =
    req.body?.contentJson && typeof req.body.contentJson === 'object'
      ? req.body.contentJson
      : JSON.parse(String(existing?.content_json || '{}'));

  const fileCntRow = existing
    ? (db.prepare('SELECT COUNT(*) as cnt FROM submission_files WHERE submission_id = ?').get(String(existing.id)) as {
        cnt: number;
      })
    : { cnt: 0 };

  const validation = validateSubmissionRules({
    title,
    plainText,
    writingType: assignment.writing_type as WritingType,
    minimumWords: Number(assignment.minimum_words),
    minimumParagraphs: Number(assignment.minimum_paragraphs),
    formattingRules: JSON.parse(String(assignment.formatting_rules)) as FormattingRules,
    isPhotoSubmission: fileCntRow.cnt > 0,
    ocrConfidence: existing?.ocr_confidence !== null && existing?.ocr_confidence !== undefined ? Number(existing.ocr_confidence) : null,
    ocrConfirmed: existing ? existing.ocr_status === 'confirmed' || existing.ocr_status === 'none' : true,
    hasIndentInEditor: true,
  });

  const now = new Date().toISOString();
  const subId = existing ? String(existing.id) : crypto.randomUUID();
  const nextStatus = validation.eligible ? 'Submitted' : validation.suggestedStatus;

  if (!existing) {
    db.prepare(
      `INSERT INTO submissions (id, assignment_id, student_id, title, content_json, plain_text, word_count, paragraph_count, submission_status, submitted_at, formatting_status, formatting_notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      subId,
      req.params.assignmentId,
      req.user!.id,
      title,
      JSON.stringify(contentJson),
      plainText,
      validation.wordCount,
      validation.paragraphCount,
      nextStatus,
      validation.eligible ? now : null,
      validation.formattingStatus,
      JSON.stringify(validation.issues),
      now,
      now
    );
  } else {
    db.prepare(
      `UPDATE submissions
       SET title = ?, content_json = ?, plain_text = ?, word_count = ?, paragraph_count = ?,
           submission_status = ?, submitted_at = COALESCE(?, submitted_at),
           formatting_status = ?, formatting_notes = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      title,
      JSON.stringify(contentJson),
      plainText,
      validation.wordCount,
      validation.paragraphCount,
      nextStatus,
      validation.eligible ? now : null,
      validation.formattingStatus,
      JSON.stringify(validation.issues),
      now,
      subId
    );
  }

  logActivity(req.user!.id, 'submission_submit_attempted', 'submission', subId, {
    eligible: validation.eligible,
    wordCount: validation.wordCount,
    status: nextStatus,
  });

  if (!validation.eligible) {
    const savedRow = db.prepare('SELECT * FROM submissions WHERE id = ?').get(subId) as Record<string, unknown>;
    res.status(422).json({
      error: validation.issues[0] || 'Yazı biçim veya kelime şartlarını sağlamıyor.',
      validation,
      submission: await hydrateSubmission(savedRow, req.user!.id),
    });
    return;
  }

  createNotification(
    req.user!.id,
    'Yazınız Başarıyla Teslim Edildi',
    `"${title}" başlıklı yazınız (${validation.wordCount} kelime) teslim alındı. Son teslim tarihine kadar düzenleyebilirsiniz.`,
    'submission_received',
    `/ogrenci/teslim/${subId}`
  );

  const savedRow = db.prepare('SELECT * FROM submissions WHERE id = ?').get(subId) as Record<string, unknown>;
  res.json({
    ok: true,
    validation,
    submission: await hydrateSubmission(savedRow, req.user!.id),
  });
});

/**
 * Student: upload front (page 1) or back (page 2) handwritten photo with EXIF stripping
 */
router.post('/:assignmentId/photos', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res) => {
  processExpiredDeadlines();
  const db = getDb();

  const assignment = db
    .prepare(
      `SELECT a.* FROM assignments a
       JOIN class_memberships cm ON cm.class_id = a.class_id
       WHERE a.id = ? AND cm.student_id = ? AND cm.status = 'active'`
    )
    .get(req.params.assignmentId, req.user!.id) as Record<string, unknown> | undefined;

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

  let sub = db
    .prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?')
    .get(req.params.assignmentId, req.user!.id) as Record<string, unknown> | undefined;

  const reopenedUntil = sub?.reopened_until ? String(sub.reopened_until) : null;
  if (
    sub?.locked_at ||
    isPastDeadline(assignment.deadline_at ? String(assignment.deadline_at) : null, reopenedUntil)
  ) {
    res.status(403).json({ error: 'Teslim süresi dolduğu için yeni fotoğraf yüklenemez.' });
    return;
  }

  const now = new Date().toISOString();
  const subId = sub ? String(sub.id) : crypto.randomUUID();
  if (!sub) {
    db.prepare(
      `INSERT INTO submissions (id, assignment_id, student_id, title, content_json, plain_text, word_count, paragraph_count, submission_status, ocr_status, created_at, updated_at)
       VALUES (?, ?, ?, '', '{}', '', 0, 0, 'OCR Review', 'pending', ?, ?)`
    ).run(subId, req.params.assignmentId, req.user!.id, now, now);
  }

  const stored = await storePrivateSubmissionFile({
    studentId: req.user!.id,
    submissionId: subId,
    pageNumber,
    cleanBuffer,
    mimeType,
  });

  const existingFile = db
    .prepare('SELECT id FROM submission_files WHERE submission_id = ? AND page_number = ?')
    .get(subId, pageNumber) as { id: string } | undefined;

  const fileId = existingFile?.id ?? crypto.randomUUID();
  if (existingFile) {
    db.prepare(
      'UPDATE submission_files SET file_path = ?, original_filename = ?, mime_type = ?, file_size = ?, created_at = ? WHERE id = ?'
    ).run(stored.filePath, filename, mimeType, cleanBuffer.length, now, fileId);
  } else {
    db.prepare(
      'INSERT INTO submission_files (id, submission_id, student_id, page_number, file_path, original_filename, mime_type, file_size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(fileId, subId, req.user!.id, pageNumber, stored.filePath, filename, mimeType, cleanBuffer.length, now);
  }

  db.prepare("UPDATE submissions SET ocr_status = 'pending', updated_at = ? WHERE id = ?").run(now, subId);
  logActivity(req.user!.id, 'photo_uploaded_exif_stripped', 'submission_file', fileId, {
    pageNumber,
    strippedBytes,
    storageMode: stored.storageMode,
  });

  const updated = db.prepare('SELECT * FROM submissions WHERE id = ?').get(subId) as Record<string, unknown>;
  res.json({
    ok: true,
    strippedBytes,
    submission: await hydrateSubmission(updated, req.user!.id),
  });
});

/**
 * Student: run Gemini OCR on uploaded photos
 */
router.post('/:assignmentId/ocr', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const sub = db
    .prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?')
    .get(req.params.assignmentId, req.user!.id) as Record<string, unknown> | undefined;

  if (!sub) {
    res.status(404).json({ error: 'Önce en az bir sayfa fotoğrafı yükleyin.' });
    return;
  }

  const files = db
    .prepare('SELECT * FROM submission_files WHERE submission_id = ? ORDER BY page_number ASC')
    .all(String(sub.id)) as Array<{ file_path: string; mime_type: string; page_number: number }>;

  if (files.length === 0) {
    res.status(400).json({ error: 'OCR için yüklenmiş fotoğraf bulunamadı.' });
    return;
  }

  try {
    const buffers = await Promise.all(
      files.map(async (f) => ({
        buffer: await readPrivateFileBuffer(f.file_path),
        mimeType: f.mime_type as 'image/jpeg' | 'image/png',
        pageNumber: f.page_number as 1 | 2,
      }))
    );

    const { ocr } = await extractHandwritingOcr({ images: buffers });
    const joinedBody = ocr.paragraphs.length > 0 ? ocr.paragraphs.join('\n\n') : ocr.rawText;
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE submissions
       SET ocr_status = 'review', ocr_raw_text = ?, ocr_confidence = ?,
           title = CASE WHEN trim(title) = '' THEN ? ELSE title END,
           plain_text = CASE WHEN trim(plain_text) = '' THEN ? ELSE plain_text END,
           submission_status = 'OCR Review',
           updated_at = ?
       WHERE id = ?`
    ).run(joinedBody, ocr.confidence, ocr.extractedTitle, joinedBody, now, String(sub.id));

    createNotification(
      req.user!.id,
      'OCR Metni İncelemenizi Bekliyor',
      'Fotoğraftan çıkarılan metin hazırlandı. Lütfen hatalı kelimeleri kontrol edip onaylayın.',
      'ocr_review',
      `/ogrenci/ocr/${req.params.assignmentId}`
    );

    const updated = db.prepare('SELECT * FROM submissions WHERE id = ?').get(String(sub.id)) as Record<string, unknown>;
    res.json({
      ocr,
      submission: await hydrateSubmission(updated, req.user!.id),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'OCR işlemi başarısız oldu.';
    db.prepare("UPDATE submissions SET ocr_status = 'failed', updated_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      String(sub.id)
    );
    res.status(422).json({ error: msg });
  }
});

/**
 * Student: confirm corrected OCR text and sync it to submission body
 */
router.post('/:assignmentId/ocr/confirm', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const sub = db
    .prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?')
    .get(req.params.assignmentId, req.user!.id) as Record<string, unknown> | undefined;
  const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(req.params.assignmentId) as
    | Record<string, unknown>
    | undefined;

  if (!sub || !assignment) {
    res.status(404).json({ error: 'Teslim bulunamadı.' });
    return;
  }

  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const plainText = typeof req.body?.plainText === 'string' ? req.body.plainText : '';
  const writingType = assignment.writing_type as WritingType;
  const wordCount = countTurkishWords(plainText);
  const paragraphCount = countParagraphsOrStanzas(plainText, writingType);
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE submissions
     SET title = ?, plain_text = ?, word_count = ?, paragraph_count = ?,
         ocr_status = 'confirmed', submission_status = 'Draft', updated_at = ?
     WHERE id = ?`
  ).run(title, plainText, wordCount, paragraphCount, now, String(sub.id));

  logActivity(req.user!.id, 'ocr_text_confirmed', 'submission', String(sub.id), { wordCount });
  const updated = db.prepare('SELECT * FROM submissions WHERE id = ?').get(String(sub.id)) as Record<string, unknown>;
  res.json({ submission: await hydrateSubmission(updated, req.user!.id) });
});

/**
 * Teacher: list all submissions for an assignment (including missing students)
 */
router.get('/teacher/by-assignment/:assignmentId', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  processExpiredDeadlines();
  const db = getDb();
  const assignment = db
    .prepare('SELECT * FROM assignments WHERE id = ? AND teacher_id = ?')
    .get(req.params.assignmentId, req.user!.id) as Record<string, unknown> | undefined;

  if (!assignment) {
    res.status(404).json({ error: 'Ödev bulunamadı.' });
    return;
  }

  const students = db
    .prepare(
      `SELECT p.id, p.full_name, p.email
       FROM class_memberships cm
       JOIN profiles p ON p.id = cm.student_id
       WHERE cm.class_id = ? AND cm.status = 'active'
       ORDER BY p.full_name ASC`
    )
    .all(String(assignment.class_id)) as Array<{ id: string; full_name: string; email: string }>;

  const rows = db
    .prepare(
      `SELECT s.*, p.full_name as student_name, p.email as student_email
       FROM submissions s
       JOIN profiles p ON p.id = s.student_id
       WHERE s.assignment_id = ?`
    )
    .all(req.params.assignmentId) as Array<Record<string, unknown>>;

  const hydratedMap = new Map<string, Submission>();
  for (const r of rows) {
    hydratedMap.set(String(r.student_id), await hydrateSubmission(r, req.user!.id));
  }

  const entries = students.map((st) => ({
    studentId: st.id,
    studentName: st.full_name,
    studentEmail: st.email,
    submission: hydratedMap.get(st.id) || null,
  }));

  res.json({ entries });
});

/**
 * Teacher: review, override score, add comment, approve/publish or withdraw
 */
router.post('/:id/teacher-review', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.*, a.teacher_id, a.title as assignment_title
       FROM submissions s
       JOIN assignments a ON a.id = s.assignment_id
       WHERE s.id = ?`
    )
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!row || String(row.teacher_id) !== req.user!.id) {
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

  const existingFeedback = db
    .prepare('SELECT id FROM teacher_feedback WHERE submission_id = ?')
    .get(req.params.id) as { id: string } | undefined;

  if (existingFeedback) {
    db.prepare(
      `UPDATE teacher_feedback
       SET teacher_score = ?, comment = ?, approved = ?, published_at = ?, updated_at = ?
       WHERE submission_id = ?`
    ).run(teacherScore, comment, approved ? 1 : 0, publishedAt, now, req.params.id);
  } else {
    db.prepare(
      `INSERT INTO teacher_feedback (id, submission_id, teacher_id, teacher_score, comment, approved, published_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), req.params.id, req.user!.id, teacherScore, comment, approved ? 1 : 0, publishedAt, now);
  }

  const nextStatus = publish ? 'Published' : approved ? 'Teacher Review' : String(row.submission_status);
  db.prepare('UPDATE submissions SET submission_status = ?, updated_at = ? WHERE id = ?').run(
    nextStatus,
    now,
    req.params.id
  );

  if (publish) {
    createNotification(
      String(row.student_id),
      'Öğretmen Değerlendirmesi Yayımlandı',
      `"${String(row.assignment_title)}" ödeviniz için öğretmen puanı ve yorumu yayımlandı.`,
      'teacher_commented',
      `/ogrenci/teslim/${req.params.id}`
    );
  }

  logActivity(req.user!.id, publish ? 'teacher_feedback_published' : 'teacher_feedback_saved', 'submission', req.params.id, {
    teacherScore,
    approved,
    publish,
  });

  const updated = db
    .prepare(
      `SELECT s.*, p.full_name as student_name, p.email as student_email
       FROM submissions s JOIN profiles p ON p.id = s.student_id WHERE s.id = ?`
    )
    .get(req.params.id) as Record<string, unknown>;
  res.json({ submission: await hydrateSubmission(updated, req.user!.id) });
});

/**
 * Teacher: reopen a locked submission for a specific student
 */
router.post('/:id/reopen', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const extraHours = Math.max(1, Math.min(168, Number(req.body?.extraHours || 24)));
  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.id, s.student_id, a.teacher_id, a.title as assignment_title
       FROM submissions s
       JOIN assignments a ON a.id = s.assignment_id
       WHERE s.id = ?`
    )
    .get(req.params.id) as { id: string; student_id: string; teacher_id: string; assignment_title: string } | undefined;

  if (!row || row.teacher_id !== req.user!.id) {
    res.status(404).json({ error: 'Teslim bulunamadı.' });
    return;
  }

  const reopenedUntil = new Date(Date.now() + extraHours * 60 * 60 * 1000).toISOString();
  db.prepare("UPDATE submissions SET locked_at = NULL, reopened_until = ?, submission_status = 'Reopened' WHERE id = ?").run(
    reopenedUntil,
    row.id
  );

  createNotification(
    row.student_id,
    'Ödeviniz Yeniden Açıldı',
    `"${row.assignment_title}" ödevi öğretmeniniz tarafından ${extraHours} saatliğine yeniden düzenlemeye açıldı.`,
    'submission_reopened',
    `/ogrenci/odevler`
  );

  logActivity(req.user!.id, 'submission_reopened', 'submission', row.id, { extraHours, reopenedUntil });
  res.json({ ok: true, reopenedUntil });
});

export default router;
