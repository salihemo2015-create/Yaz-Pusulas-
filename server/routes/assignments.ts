import { Router } from 'express';
import crypto from 'node:crypto';
import {
  calculateDeadlineIso,
  CreateAssignmentSchema,
  validateRubricTotal,
} from '../../src/shared/validation';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import { createNotification, getDb, logActivity } from '../services/db';
import { processExpiredDeadlines } from '../jobs/evaluationQueue';
import type { Assignment, FormattingRules, RubricCriterion, ThinkingMethodKey, WritingType } from '../../src/shared/types';

const router = Router();

function mapAssignmentRow(row: Record<string, unknown>): Assignment {
  return {
    id: String(row.id),
    classId: String(row.class_id),
    className: row.class_name ? String(row.class_name) : undefined,
    teacherId: String(row.teacher_id),
    title: String(row.title),
    description: String(row.description),
    extraNotes: String(row.extra_notes || ''),
    writingType: row.writing_type as WritingType,
    minimumWords: Number(row.minimum_words),
    minimumParagraphs: Number(row.minimum_paragraphs),
    requiredMethods: JSON.parse(String(row.required_methods)) as ThinkingMethodKey[],
    formattingRules: JSON.parse(String(row.formatting_rules)) as FormattingRules,
    rubric: JSON.parse(String(row.rubric)) as RubricCriterion[],
    status: row.status as Assignment['status'],
    rankingVisibleToStudents: Boolean(row.ranking_visible_to_students),
    showStudentNamesInRanking: Boolean(row.show_student_names_in_ranking),
    publishedAt: row.published_at ? String(row.published_at) : null,
    deadlineAt: row.deadline_at ? String(row.deadline_at) : null,
    createdAt: String(row.created_at),
  };
}

router.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
  // Always enforce expired deadlines on read
  processExpiredDeadlines();
  const db = getDb();

  if (req.user!.role === 'teacher' || req.user!.role === 'admin') {
    const rows = db
      .prepare(
        `SELECT a.*, c.name as class_name
         FROM assignments a
         JOIN classes c ON c.id = a.class_id
         WHERE a.teacher_id = ?
         ORDER BY a.created_at DESC`
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    res.json({ assignments: rows.map(mapAssignmentRow) });
    return;
  }

  // Student sees only published/closed assignments of classes they actively belong to
  const rows = db
    .prepare(
      `SELECT a.*, c.name as class_name,
              s.id as my_submission_id, s.submission_status as my_submission_status,
              s.word_count as my_word_count, s.submitted_at as my_submitted_at,
              s.reopened_until as my_reopened_until
       FROM assignments a
       JOIN classes c ON c.id = a.class_id
       JOIN class_memberships cm ON cm.class_id = a.class_id
       LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = ?
       WHERE cm.student_id = ? AND cm.status = 'active' AND a.status IN ('published', 'closed')
       ORDER BY COALESCE(a.published_at, a.created_at) DESC`
    )
    .all(req.user!.id, req.user!.id) as Array<Record<string, unknown>>;

  res.json({
    assignments: rows.map((row) => ({
      ...mapAssignmentRow(row),
      mySubmission: row.my_submission_id
        ? {
            id: String(row.my_submission_id),
            submissionStatus: String(row.my_submission_status),
            wordCount: Number(row.my_word_count),
            submittedAt: row.my_submitted_at ? String(row.my_submitted_at) : null,
            reopenedUntil: row.my_reopened_until ? String(row.my_reopened_until) : null,
          }
        : null,
    })),
  });
});

router.get('/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  processExpiredDeadlines();
  const db = getDb();
  const row = db
    .prepare(
      `SELECT a.*, c.name as class_name
       FROM assignments a
       JOIN classes c ON c.id = a.class_id
       WHERE a.id = ?`
    )
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Ödev bulunamadı.' });
    return;
  }

  const assignment = mapAssignmentRow(row);
  if (req.user!.role === 'teacher' || req.user!.role === 'admin') {
    if (assignment.teacherId !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Bu ödeve erişim yetkiniz yok.' });
      return;
    }
    res.json({ assignment });
    return;
  }

  const membership = db
    .prepare("SELECT id FROM class_memberships WHERE class_id = ? AND student_id = ? AND status = 'active'")
    .get(assignment.classId, req.user!.id);

  if (!membership || (assignment.status !== 'published' && assignment.status !== 'closed')) {
    res.status(403).json({ error: 'Bu ödeve erişim yetkiniz bulunmuyor.' });
    return;
  }

  res.json({ assignment });
});

router.post('/', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const parsed = CreateAssignmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz ödev bilgileri.' });
    return;
  }

  if (!validateRubricTotal(parsed.data.rubric)) {
    res.status(400).json({ error: 'Değerlendirme ölçütlerinin puan toplamı tam olarak 100 olmalıdır.' });
    return;
  }

  const db = getDb();
  const cls = db
    .prepare('SELECT id, name, teacher_id FROM classes WHERE id = ?')
    .get(parsed.data.classId) as { id: string; name: string; teacher_id: string } | undefined;

  if (!cls || cls.teacher_id !== req.user!.id) {
    res.status(403).json({ error: 'Seçilen sınıf bulunamadı veya size ait değil.' });
    return;
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const publish = Boolean(parsed.data.publishImmediately);
  const durationDays = parsed.data.formattingRules.durationDays || 6;
  const publishedAt = publish ? now : null;
  const deadlineAt = publish ? calculateDeadlineIso(now, durationDays) : null;
  const status = publish ? 'published' : 'draft';

  db.prepare(
    `INSERT INTO assignments (id, class_id, teacher_id, title, description, extra_notes, writing_type, minimum_words, minimum_paragraphs, required_methods, formatting_rules, rubric, status, ranking_visible_to_students, show_student_names_in_ranking, published_at, deadline_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`
  ).run(
    id,
    cls.id,
    req.user!.id,
    parsed.data.title,
    parsed.data.description,
    parsed.data.extraNotes || '',
    parsed.data.writingType,
    parsed.data.minimumWords,
    parsed.data.minimumParagraphs,
    JSON.stringify(parsed.data.requiredMethods),
    JSON.stringify(parsed.data.formattingRules),
    JSON.stringify(parsed.data.rubric),
    status,
    publishedAt,
    deadlineAt,
    now
  );

  if (publish) {
    notifyClassStudentsOnPublish(cls.id, id, parsed.data.title, durationDays);
  }

  logActivity(req.user!.id, publish ? 'assignment_created_and_published' : 'assignment_draft_created', 'assignment', id, {
    title: parsed.data.title,
  });

  const created = db
    .prepare('SELECT a.*, c.name as class_name FROM assignments a JOIN classes c ON c.id = a.class_id WHERE a.id = ?')
    .get(id) as Record<string, unknown>;
  res.status(201).json({ assignment: mapAssignmentRow(created) });
});

router.put('/:id', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const parsed = CreateAssignmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz ödev bilgileri.' });
    return;
  }
  if (!validateRubricTotal(parsed.data.rubric)) {
    res.status(400).json({ error: 'Değerlendirme ölçütlerinin puan toplamı tam olarak 100 olmalıdır.' });
    return;
  }

  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM assignments WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!existing || String(existing.teacher_id) !== req.user!.id) {
    res.status(404).json({ error: 'Ödev bulunamadı.' });
    return;
  }

  db.prepare(
    `UPDATE assignments
     SET class_id = ?, title = ?, description = ?, extra_notes = ?, writing_type = ?,
         minimum_words = ?, minimum_paragraphs = ?, required_methods = ?, formatting_rules = ?, rubric = ?
     WHERE id = ?`
  ).run(
    parsed.data.classId,
    parsed.data.title,
    parsed.data.description,
    parsed.data.extraNotes || '',
    parsed.data.writingType,
    parsed.data.minimumWords,
    parsed.data.minimumParagraphs,
    JSON.stringify(parsed.data.requiredMethods),
    JSON.stringify(parsed.data.formattingRules),
    JSON.stringify(parsed.data.rubric),
    req.params.id
  );

  // Audit log especially if assignment already had submissions
  const subCount = db
    .prepare('SELECT COUNT(*) as cnt FROM submissions WHERE assignment_id = ?')
    .get(req.params.id) as { cnt: number };
  logActivity(req.user!.id, 'assignment_updated', 'assignment', req.params.id, {
    existingStatus: existing.status,
    submissionCount: subCount.cnt,
  });

  const updated = db
    .prepare('SELECT a.*, c.name as class_name FROM assignments a JOIN classes c ON c.id = a.class_id WHERE a.id = ?')
    .get(req.params.id) as Record<string, unknown>;
  res.json({ assignment: mapAssignmentRow(updated) });
});

router.post('/:id/publish', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM assignments WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!existing || String(existing.teacher_id) !== req.user!.id) {
    res.status(404).json({ error: 'Ödev bulunamadı.' });
    return;
  }

  const rules = JSON.parse(String(existing.formatting_rules)) as FormattingRules;
  const durationDays = rules.durationDays || 6;
  const now = new Date().toISOString();
  const deadlineAt = calculateDeadlineIso(now, durationDays);

  db.prepare("UPDATE assignments SET status = 'published', published_at = ?, deadline_at = ? WHERE id = ?").run(
    now,
    deadlineAt,
    req.params.id
  );

  notifyClassStudentsOnPublish(String(existing.class_id), String(existing.id), String(existing.title), durationDays);
  logActivity(req.user!.id, 'assignment_published', 'assignment', req.params.id, { publishedAt: now, deadlineAt });

  const updated = db
    .prepare('SELECT a.*, c.name as class_name FROM assignments a JOIN classes c ON c.id = a.class_id WHERE a.id = ?')
    .get(req.params.id) as Record<string, unknown>;
  res.json({ assignment: mapAssignmentRow(updated) });
});

router.post('/:id/extend-deadline', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const extraDays = Number(req.body?.extraDays || 0);
  if (!Number.isInteger(extraDays) || extraDays < 1 || extraDays > 14) {
    res.status(400).json({ error: 'Ek süre 1 ile 14 gün arasında tam sayı olmalıdır.' });
    return;
  }

  const db = getDb();
  const existing = db.prepare('SELECT * FROM assignments WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!existing || String(existing.teacher_id) !== req.user!.id) {
    res.status(404).json({ error: 'Ödev bulunamadı.' });
    return;
  }

  const baseMs = Math.max(Date.now(), existing.deadline_at ? Date.parse(String(existing.deadline_at)) : Date.now());
  const newDeadline = new Date(baseMs + extraDays * 24 * 60 * 60 * 1000).toISOString();
  db.prepare("UPDATE assignments SET deadline_at = ?, status = 'published' WHERE id = ?").run(newDeadline, req.params.id);
  db.prepare('UPDATE submissions SET locked_at = NULL WHERE assignment_id = ?').run(req.params.id);

  logActivity(req.user!.id, 'assignment_deadline_extended', 'assignment', req.params.id, {
    extraDays,
    newDeadline,
  });

  res.json({ ok: true, deadlineAt: newDeadline });
});

router.post('/:id/status', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const nextStatus = req.body?.status;
  if (!['closed', 'archived', 'published'].includes(nextStatus)) {
    res.status(400).json({ error: 'Geçersiz ödev durumu.' });
    return;
  }
  const db = getDb();
  const existing = db.prepare('SELECT id, teacher_id FROM assignments WHERE id = ?').get(req.params.id) as
    | { id: string; teacher_id: string }
    | undefined;
  if (!existing || existing.teacher_id !== req.user!.id) {
    res.status(404).json({ error: 'Ödev bulunamadı.' });
    return;
  }
  db.prepare('UPDATE assignments SET status = ? WHERE id = ?').run(nextStatus, existing.id);
  logActivity(req.user!.id, 'assignment_status_changed', 'assignment', existing.id, { nextStatus });
  res.json({ ok: true, status: nextStatus });
});

router.patch('/:id/ranking-settings', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT id, teacher_id, class_id, title FROM assignments WHERE id = ?').get(req.params.id) as
    | { id: string; teacher_id: string; class_id: string; title: string }
    | undefined;
  if (!existing || existing.teacher_id !== req.user!.id) {
    res.status(404).json({ error: 'Ödev bulunamadı.' });
    return;
  }

  const visible = Boolean(req.body?.rankingVisibleToStudents);
  const showNames = Boolean(req.body?.showStudentNamesInRanking);

  db.prepare(
    'UPDATE assignments SET ranking_visible_to_students = ?, show_student_names_in_ranking = ? WHERE id = ?'
  ).run(visible ? 1 : 0, showNames ? 1 : 0, existing.id);

  if (visible) {
    const members = db
      .prepare("SELECT student_id FROM class_memberships WHERE class_id = ? AND status = 'active'")
      .all(existing.class_id) as Array<{ student_id: string }>;
    for (const m of members) {
      createNotification(
        m.student_id,
        'Sıralama ve Sonuçlar Açıklandı',
        `"${existing.title}" ödevinin sınıf sıralaması öğretmeniniz tarafından yayımlandı.`,
        'results_published',
        `/ogrenci/sonuclarim`
      );
    }
  }

  logActivity(req.user!.id, 'ranking_visibility_updated', 'assignment', existing.id, { visible, showNames });
  res.json({ ok: true, rankingVisibleToStudents: visible, showStudentNamesInRanking: showNames });
});

function notifyClassStudentsOnPublish(classId: string, assignmentId: string, title: string, durationDays: number) {
  const db = getDb();
  const members = db
    .prepare("SELECT student_id FROM class_memberships WHERE class_id = ? AND status = 'active'")
    .all(classId) as Array<{ student_id: string }>;
  for (const m of members) {
    createNotification(
      m.student_id,
      'Yeni Ödev Yayınlandı',
      `"${title}" haftalık ödevi yayınlandı. Teslim süresi ${durationDays} gündür.`,
      'assignment_published',
      `/ogrenci/odevler/${assignmentId}`
    );
  }
}

export default router;
