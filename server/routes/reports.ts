import { Router } from 'express';
import { buildRankings, WRITING_TYPE_LABELS } from '../../src/shared/validation';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import { getDb } from '../services/db';
import { processExpiredDeadlines } from '../jobs/evaluationQueue';
import { generateAssignmentPdfBuffer, generateStudentPdfBuffer } from '../services/pdfReport';
import type { WritingType } from '../../src/shared/types';

const router = Router();

/**
 * Teacher Dashboard KPIs + Recent Activities
 */
router.get('/teacher/dashboard', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  processExpiredDeadlines();
  const db = getDb();

  const totalStudentsRow = db
    .prepare(
      `SELECT COUNT(DISTINCT cm.student_id) as cnt
       FROM class_memberships cm
       JOIN classes c ON c.id = cm.class_id
       WHERE c.teacher_id = ? AND cm.status = 'active'`
    )
    .get(req.user!.id) as { cnt: number };

  const activeAssignments = db
    .prepare(
      `SELECT a.*, c.name as class_name
       FROM assignments a
       JOIN classes c ON c.id = a.class_id
       WHERE a.teacher_id = ? AND a.status = 'published'
       ORDER BY a.deadline_at ASC`
    )
    .all(req.user!.id) as Array<Record<string, unknown>>;

  const submissionStats = db
    .prepare(
      `SELECT
         COUNT(CASE WHEN s.submitted_at IS NOT NULL THEN 1 END) as submitted_count,
         COUNT(CASE WHEN s.submission_status IN ('Waiting for Evaluation', 'Eligible', 'Submitted') THEN 1 END) as waiting_eval,
         COUNT(CASE WHEN s.submission_status IN ('AI Evaluated', 'Teacher Review', 'Published') THEN 1 END) as evaluated_count,
         AVG(COALESCE(tf.teacher_score, e.ai_score)) as avg_score
       FROM submissions s
       JOIN assignments a ON a.id = s.assignment_id
       LEFT JOIN evaluations e ON e.submission_id = s.id
       LEFT JOIN teacher_feedback tf ON tf.submission_id = s.id
       WHERE a.teacher_id = ?`
    )
    .get(req.user!.id) as {
    submitted_count: number;
    waiting_eval: number;
    evaluated_count: number;
    avg_score: number | null;
  };

  // Missing submissions count for active published assignments
  let missingForActive = 0;
  for (const a of activeAssignments) {
    const classTotal = db
      .prepare("SELECT COUNT(*) as cnt FROM class_memberships WHERE class_id = ? AND status = 'active'")
      .get(String(a.class_id)) as { cnt: number };
    const subDone = db
      .prepare('SELECT COUNT(*) as cnt FROM submissions WHERE assignment_id = ? AND submitted_at IS NOT NULL')
      .get(String(a.id)) as { cnt: number };
    missingForActive += Math.max(0, classTotal.cnt - subDone.cnt);
  }

  const recentLogs = db
    .prepare(
      `SELECT al.id, al.action, al.entity_type, al.created_at, p.full_name as actor_name
       FROM activity_logs al
       LEFT JOIN profiles p ON p.id = al.actor_id
       ORDER BY al.created_at DESC
       LIMIT 12`
    )
    .all() as Array<Record<string, unknown>>;

  res.json({
    kpis: {
      totalStudents: totalStudentsRow.cnt,
      activeAssignmentsCount: activeAssignments.length,
      submittedCount: submissionStats.submitted_count,
      missingForActiveCount: missingForActive,
      waitingEvaluationCount: submissionStats.waiting_eval,
      evaluatedCount: submissionStats.evaluated_count,
      averageScore: submissionStats.avg_score !== null ? Math.round(submissionStats.avg_score * 10) / 10 : null,
    },
    activeAssignments: activeAssignments.map((a) => ({
      id: String(a.id),
      title: String(a.title),
      className: String(a.class_name),
      writingType: a.writing_type as WritingType,
      deadlineAt: a.deadline_at ? String(a.deadline_at) : null,
    })),
    recentActivities: recentLogs.map((l) => ({
      id: String(l.id),
      action: String(l.action),
      entityType: String(l.entity_type),
      actorName: l.actor_name ? String(l.actor_name) : 'Sistem',
      createdAt: String(l.created_at),
    })),
  });
});

/**
 * Student Progress & History Analytics
 */
router.get('/student/analytics', requireAuth, (req: AuthenticatedRequest, res) => {
  const targetStudentId =
    req.user!.role === 'teacher' || req.user!.role === 'admin'
      ? (typeof req.query.studentId === 'string' && req.query.studentId ? req.query.studentId : req.user!.id)
      : req.user!.id;

  const db = getDb();

  if (targetStudentId !== req.user!.id) {
    const owned = db
      .prepare(
        `SELECT cm.id FROM class_memberships cm
         JOIN classes c ON c.id = cm.class_id
         WHERE cm.student_id = ? AND c.teacher_id = ?`
      )
      .get(targetStudentId, req.user!.id);
    if (!owned) {
      res.status(403).json({ error: 'Bu öğrencinin verilerine erişim yetkiniz yok.' });
      return;
    }
  }

  const studentProfile = db
    .prepare(
      `SELECT p.id, p.full_name, p.created_at, c.name as class_name, c.grade_level
       FROM profiles p
       LEFT JOIN class_memberships cm ON cm.student_id = p.id AND cm.status = 'active'
       LEFT JOIN classes c ON c.id = cm.class_id
       WHERE p.id = ?`
    )
    .get(targetStudentId) as
    | { id: string; full_name: string; created_at: string; class_name: string | null; grade_level: string | null }
    | undefined;

  if (!studentProfile) {
    res.status(404).json({ error: 'Öğrenci profili bulunamadı.' });
    return;
  }

  const rows = db
    .prepare(
      `SELECT a.id as assignment_id, a.title as assignment_title, a.writing_type, a.published_at, a.deadline_at,
              a.ranking_visible_to_students, a.show_student_names_in_ranking,
              s.id as submission_id, s.title as submission_title, s.plain_text, s.word_count, s.paragraph_count,
              s.submission_status, s.submitted_at,
              e.ai_score, e.criteria_results, e.thinking_methods, e.strengths, e.improvements,
              tf.teacher_score, tf.comment, tf.published_at as result_published_at
       FROM submissions s
       JOIN assignments a ON a.id = s.assignment_id
       LEFT JOIN evaluations e ON e.submission_id = s.id
       LEFT JOIN teacher_feedback tf ON tf.submission_id = s.id
       WHERE s.student_id = ?
       ORDER BY COALESCE(a.published_at, s.created_at) ASC`
    )
    .all(targetStudentId) as Array<Record<string, unknown>>;

  const isTeacherViewer = req.user!.role === 'teacher' || req.user!.role === 'admin';

  const history = rows.map((r) => {
    const published = isTeacherViewer || Boolean(r.result_published_at);
    const aiScore = published && r.ai_score !== null ? Number(r.ai_score) : null;
    const teacherScore = published && r.teacher_score !== null ? Number(r.teacher_score) : null;
    const finalScore = teacherScore !== null ? teacherScore : aiScore;

    const criteria = published && r.criteria_results ? (JSON.parse(String(r.criteria_results)) as Array<{ name: string; score: number; maxScore: number }>) : [];
    const methods = published && r.thinking_methods ? (JSON.parse(String(r.thinking_methods)) as Array<{ name: string; found: boolean }>) : [];

    // Compute rank if ranking is visible
    let rank: number | null = null;
    if (Boolean(r.ranking_visible_to_students) || isTeacherViewer) {
      const peers = db
        .prepare(
          `SELECT s.id as submission_id, s.student_id, p.full_name as student_name, s.title, s.word_count,
                  e.ai_score, tf.teacher_score, COALESCE(tf.approved, 0) as approved, tf.published_at
           FROM submissions s
           JOIN profiles p ON p.id = s.student_id
           LEFT JOIN evaluations e ON e.submission_id = s.id
           LEFT JOIN teacher_feedback tf ON tf.submission_id = s.id
           WHERE s.assignment_id = ?`
        )
        .all(String(r.assignment_id)) as Array<Record<string, unknown>>;

      const ranked = buildRankings(
        peers.map((pr) => ({
          submissionId: String(pr.submission_id),
          studentId: String(pr.student_id),
          studentName: String(pr.student_name),
          title: String(pr.title || ''),
          wordCount: Number(pr.word_count || 0),
          aiScore: pr.ai_score !== null ? Number(pr.ai_score) : null,
          teacherScore: pr.teacher_score !== null ? Number(pr.teacher_score) : null,
          approved: Boolean(pr.approved),
          published: Boolean(pr.published_at),
        })),
        { showStudentNames: true, currentUserId: targetStudentId }
      );
      rank = ranked.find((x) => x.submissionId === String(r.submission_id))?.rank ?? null;
    }

    return {
      assignmentId: String(r.assignment_id),
      assignmentTitle: String(r.assignment_title),
      writingType: r.writing_type as WritingType,
      submissionId: String(r.submission_id),
      submissionTitle: String(r.submission_title || ''),
      plainText: String(r.plain_text || ''),
      wordCount: Number(r.word_count || 0),
      paragraphCount: Number(r.paragraph_count || 0),
      submissionStatus: String(r.submission_status),
      submittedAt: r.submitted_at ? String(r.submitted_at) : null,
      aiScore,
      teacherScore,
      finalScore,
      comment: published && r.comment ? String(r.comment) : '',
      strengths: published && r.strengths ? (JSON.parse(String(r.strengths)) as string[]) : [],
      improvements: published && r.improvements ? (JSON.parse(String(r.improvements)) as string[]) : [],
      criteria,
      thinkingMethodsUsedCount: methods.filter((m) => m.found).length,
      rank,
    };
  });

  const totalAssignedRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM assignments a
       JOIN class_memberships cm ON cm.class_id = a.class_id
       WHERE cm.student_id = ? AND cm.status = 'active' AND a.status IN ('published', 'closed')`
    )
    .get(targetStudentId) as { cnt: number };

  const completedCount = history.filter((h) => h.submittedAt !== null).length;
  const scoredItems = history.filter((h) => h.finalScore !== null);
  const averageScore =
    scoredItems.length > 0
      ? Math.round((scoredItems.reduce((a, b) => a + (b.finalScore ?? 0), 0) / scoredItems.length) * 10) / 10
      : null;

  res.json({
    student: {
      id: studentProfile.id,
      fullName: studentProfile.full_name,
      className: studentProfile.class_name,
      gradeLevel: studentProfile.grade_level,
      createdAt: studentProfile.created_at,
    },
    stats: {
      totalAssigned: totalAssignedRow.cnt,
      completedCount,
      pendingCount: Math.max(0, totalAssignedRow.cnt - completedCount),
      submissionRate: totalAssignedRow.cnt > 0 ? Math.round((completedCount / totalAssignedRow.cnt) * 100) : 0,
      averageScore,
    },
    history,
  });
});

/**
 * Assignment Rankings (Competition tie-aware)
 */
router.get('/rankings/:assignmentId', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const assignment = db
    .prepare('SELECT * FROM assignments WHERE id = ?')
    .get(req.params.assignmentId) as Record<string, unknown> | undefined;

  if (!assignment) {
    res.status(404).json({ error: 'Ödev bulunamadı.' });
    return;
  }

  const isTeacher = req.user!.role === 'teacher' || req.user!.role === 'admin';
  if (!isTeacher) {
    const member = db
      .prepare("SELECT id FROM class_memberships WHERE class_id = ? AND student_id = ? AND status = 'active'")
      .get(String(assignment.class_id), req.user!.id);
    if (!member || !assignment.ranking_visible_to_students) {
      res.status(403).json({ error: 'Bu ödevin sıralaması henüz öğrencilere açılmadı.' });
      return;
    }
  } else if (String(assignment.teacher_id) !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Yetkiniz bulunmuyor.' });
    return;
  }

  const rows = db
    .prepare(
      `SELECT s.id as submission_id, s.student_id, p.full_name as student_name, s.title, s.word_count,
              e.ai_score, tf.teacher_score, COALESCE(tf.approved, 0) as approved, tf.published_at
       FROM submissions s
       JOIN profiles p ON p.id = s.student_id
       LEFT JOIN evaluations e ON e.submission_id = s.id
       LEFT JOIN teacher_feedback tf ON tf.submission_id = s.id
       WHERE s.assignment_id = ? AND (e.id IS NOT NULL OR tf.teacher_score IS NOT NULL)`
    )
    .all(req.params.assignmentId) as Array<Record<string, unknown>>;

  const rankings = buildRankings(
    rows.map((r) => ({
      submissionId: String(r.submission_id),
      studentId: String(r.student_id),
      studentName: String(r.student_name),
      title: String(r.title || 'Başlıksız'),
      wordCount: Number(r.word_count || 0),
      aiScore: r.ai_score !== null ? Number(r.ai_score) : null,
      teacherScore: r.teacher_score !== null ? Number(r.teacher_score) : null,
      approved: Boolean(r.approved),
      published: Boolean(r.published_at),
    })),
    {
      showStudentNames: isTeacher || Boolean(assignment.show_student_names_in_ranking),
      currentUserId: req.user!.id,
      includeUnapproved: isTeacher,
    }
  );

  res.json({
    assignmentTitle: String(assignment.title),
    rankingVisibleToStudents: Boolean(assignment.ranking_visible_to_students),
    showStudentNamesInRanking: Boolean(assignment.show_student_names_in_ranking),
    rankings,
  });
});

/**
 * Teacher: Overall class leaderboard & most-improved student
 */
router.get('/teacher/overall-leaderboard', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT p.id as student_id, p.full_name as student_name, c.name as class_name,
              COUNT(CASE WHEN s.submitted_at IS NOT NULL THEN 1 END) as submission_count,
              AVG(COALESCE(tf.teacher_score, e.ai_score)) as avg_score,
              MIN(COALESCE(tf.teacher_score, e.ai_score)) as min_score,
              MAX(COALESCE(tf.teacher_score, e.ai_score)) as max_score
       FROM class_memberships cm
       JOIN classes c ON c.id = cm.class_id
       JOIN profiles p ON p.id = cm.student_id
       LEFT JOIN submissions s ON s.student_id = p.id
       LEFT JOIN evaluations e ON e.submission_id = s.id
       LEFT JOIN teacher_feedback tf ON tf.submission_id = s.id
       WHERE c.teacher_id = ? AND cm.status = 'active'
       GROUP BY p.id, p.full_name, c.name
       ORDER BY avg_score DESC`
    )
    .all(req.user!.id) as Array<{
    student_id: string;
    student_name: string;
    class_name: string;
    submission_count: number;
    avg_score: number | null;
    min_score: number | null;
    max_score: number | null;
  }>;

  res.json({
    leaderboard: rows.map((r, i) => ({
      rank: i + 1,
      studentId: r.student_id,
      studentName: r.student_name,
      className: r.class_name,
      submissionCount: r.submission_count,
      averageScore: r.avg_score !== null ? Math.round(r.avg_score * 10) / 10 : null,
      improvementDelta:
        r.max_score !== null && r.min_score !== null ? Math.round(r.max_score - r.min_score) : 0,
    })),
  });
});

/**
 * Teacher: Download Turkish-safe Assignment PDF Report
 */
router.get('/assignment/:assignmentId/pdf', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const assignment = db
    .prepare(
      `SELECT a.*, c.name as class_name
       FROM assignments a JOIN classes c ON c.id = a.class_id
       WHERE a.id = ? AND a.teacher_id = ?`
    )
    .get(req.params.assignmentId, req.user!.id) as Record<string, unknown> | undefined;

  if (!assignment) {
    res.status(404).json({ error: 'Ödev bulunamadı.' });
    return;
  }

  const rows = db
    .prepare(
      `SELECT s.id as submission_id, s.student_id, p.full_name as student_name, s.title, s.word_count,
              e.ai_score, tf.teacher_score, COALESCE(tf.approved, 0) as approved, tf.published_at
       FROM submissions s
       JOIN profiles p ON p.id = s.student_id
       LEFT JOIN evaluations e ON e.submission_id = s.id
       LEFT JOIN teacher_feedback tf ON tf.submission_id = s.id
       WHERE s.assignment_id = ?`
    )
    .all(req.params.assignmentId) as Array<Record<string, unknown>>;

  const rankings = buildRankings(
    rows.map((r) => ({
      submissionId: String(r.submission_id),
      studentId: String(r.student_id),
      studentName: String(r.student_name),
      title: String(r.title || 'Başlıksız'),
      wordCount: Number(r.word_count || 0),
      aiScore: r.ai_score !== null ? Number(r.ai_score) : null,
      teacherScore: r.teacher_score !== null ? Number(r.teacher_score) : null,
      approved: Boolean(r.approved),
      published: Boolean(r.published_at),
    })),
    { showStudentNames: true, includeUnapproved: true }
  );

  const classTotal = db
    .prepare("SELECT COUNT(*) as cnt FROM class_memberships WHERE class_id = ? AND status = 'active'")
    .get(String(assignment.class_id)) as { cnt: number };

  const averageScore =
    rankings.length > 0 ? rankings.reduce((a, b) => a + b.finalScore, 0) / rankings.length : 0;
  const submissionRate = classTotal.cnt > 0 ? (rows.length / classTotal.cnt) * 100 : 0;

  const pdfBuffer = await generateAssignmentPdfBuffer({
    assignmentTitle: String(assignment.title),
    className: String(assignment.class_name),
    writingType: assignment.writing_type as WritingType,
    publishedAt: assignment.published_at ? String(assignment.published_at) : null,
    deadlineAt: assignment.deadline_at ? String(assignment.deadline_at) : null,
    rankings,
    averageScore,
    submissionRate,
  });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="yazipusulasi-odev-raporu.pdf"`);
  res.send(pdfBuffer);
});

/**
 * Teacher: Download UTF-8 BOM CSV/Excel compatible Assignment Report
 */
router.get('/assignment/:assignmentId/csv', requireAuth, requireRole('teacher', 'admin'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const assignment = db
    .prepare('SELECT a.*, c.name as class_name FROM assignments a JOIN classes c ON c.id = a.class_id WHERE a.id = ? AND a.teacher_id = ?')
    .get(req.params.assignmentId, req.user!.id) as Record<string, unknown> | undefined;

  if (!assignment) {
    res.status(404).json({ error: 'Ödev bulunamadı.' });
    return;
  }

  const rows = db
    .prepare(
      `SELECT p.full_name, p.email, s.title, s.word_count, s.paragraph_count, s.submission_status,
              e.ai_score, tf.teacher_score, tf.comment
       FROM class_memberships cm
       JOIN profiles p ON p.id = cm.student_id
       LEFT JOIN submissions s ON s.assignment_id = ? AND s.student_id = p.id
       LEFT JOIN evaluations e ON e.submission_id = s.id
       LEFT JOIN teacher_feedback tf ON tf.submission_id = s.id
       WHERE cm.class_id = ? AND cm.status = 'active'
       ORDER BY p.full_name ASC`
    )
    .all(req.params.assignmentId, String(assignment.class_id)) as Array<Record<string, unknown>>;

  const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const header = ['Öğrenci', 'E-posta', 'Yazı Başlığı', 'Kelime Sayısı', 'Paragraf', 'Durum', 'AI Puanı', 'Öğretmen Puanı', 'Yorum']
    .map(escapeCsv)
    .join(';');

  const lines = rows.map((r) =>
    [
      r.full_name,
      r.email,
      r.title || 'Teslim Edilmedi',
      r.word_count ?? 0,
      r.paragraph_count ?? 0,
      r.submission_status || 'Teslim Yok',
      r.ai_score ?? '',
      r.teacher_score ?? '',
      r.comment ?? '',
    ]
      .map(escapeCsv)
      .join(';')
  );

  const bom = '\uFEFF';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="yazipusulasi-sinif-raporu.csv"');
  res.send(bom + [header, ...lines].join('\r\n'));
});

/**
 * Student or Teacher: Download Turkish-safe Student Progress PDF Report
 */
router.get('/student/:studentId/pdf', requireAuth, async (req: AuthenticatedRequest, res) => {
  const targetId = req.params.studentId === 'me' ? req.user!.id : req.params.studentId;
  const db = getDb();

  if (targetId !== req.user!.id) {
    if (req.user!.role !== 'teacher' && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Yetkiniz yok.' });
      return;
    }
    const owned = db
      .prepare('SELECT cm.id FROM class_memberships cm JOIN classes c ON c.id = cm.class_id WHERE cm.student_id = ? AND c.teacher_id = ?')
      .get(targetId, req.user!.id);
    if (!owned) {
      res.status(403).json({ error: 'Öğrenci sınıfınızda değil.' });
      return;
    }
  }

  const profile = db
    .prepare(
      `SELECT p.full_name, c.name as class_name
       FROM profiles p
       LEFT JOIN class_memberships cm ON cm.student_id = p.id AND cm.status = 'active'
       LEFT JOIN classes c ON c.id = cm.class_id
       WHERE p.id = ?`
    )
    .get(targetId) as { full_name: string; class_name: string | null } | undefined;

  if (!profile) {
    res.status(404).json({ error: 'Öğrenci bulunamadı.' });
    return;
  }

  const rows = db
    .prepare(
      `SELECT a.title as assignment_title, a.writing_type, s.submitted_at, s.word_count,
              e.ai_score, tf.teacher_score, tf.comment, tf.published_at
       FROM submissions s
       JOIN assignments a ON a.id = s.assignment_id
       LEFT JOIN evaluations e ON e.submission_id = s.id
       LEFT JOIN teacher_feedback tf ON tf.submission_id = s.id
       WHERE s.student_id = ?
       ORDER BY s.created_at DESC`
    )
    .all(targetId) as Array<Record<string, unknown>>;

  const isTeacher = req.user!.role === 'teacher' || req.user!.role === 'admin';
  const history = rows.map((r) => {
    const visible = isTeacher || Boolean(r.published_at);
    return {
      assignmentTitle: String(r.assignment_title),
      writingType: r.writing_type as WritingType,
      submittedAt: r.submitted_at ? String(r.submitted_at) : null,
      wordCount: Number(r.word_count || 0),
      aiScore: visible && r.ai_score !== null ? Number(r.ai_score) : null,
      teacherScore: visible && r.teacher_score !== null ? Number(r.teacher_score) : null,
      comment: visible && r.comment ? String(r.comment) : '',
    };
  });

  const scored = history.filter((h) => (h.teacherScore ?? h.aiScore) !== null);
  const avg = scored.length > 0 ? scored.reduce((a, b) => a + (b.teacherScore ?? b.aiScore ?? 0), 0) / scored.length : 0;

  const pdfBuffer = await generateStudentPdfBuffer({
    studentName: profile.full_name,
    className: profile.class_name || 'Sınıf Belirtilmemiş',
    averageScore: avg,
    totalSubmissions: history.length,
    history,
  });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="yazipusulasi-ogrenci-gelisimi.pdf"');
  res.send(pdfBuffer);
});

export default router;
