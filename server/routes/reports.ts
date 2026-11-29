import { Router } from 'express';
import {
  buildCurrentTableReportRows,
  buildRankings,
  buildWeeklyPodium,
  isSubmissionResultVisibleToStudent,
  type RawCurrentTableEntry,
} from '../../src/shared/validation';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import { isMissingColumnError, requireSupabaseAdmin, SupabaseUnavailableError } from '../services/supabaseClient';
import { processExpiredDeadlines, syncStudentTriggeredDeadlines } from '../jobs/evaluationQueue';
import { generateAssignmentPdfBuffer, generateCurrentTablePdfBuffer, generateStudentPdfBuffer } from '../services/pdfReport';
import type { CurrentTableReport, FormattingRules, SubmissionStatus, WritingType } from '../../src/shared/types';

const router = Router();

function sendError(res: import('express').Response, err: unknown, fallback = 'Rapor oluşturulamadı.') {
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

/**
 * Teacher Dashboard KPIs + Class Breakdown + Recent Activities
 */
router.get('/teacher/dashboard', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    await processExpiredDeadlines();
    const admin = requireSupabaseAdmin();
    const classIdFilter = typeof req.query.classId === 'string' ? req.query.classId.trim() : '';

    const { data: teacherClasses } = await admin
      .from('classes')
      .select('id, name, grade_level')
      .eq('teacher_id', req.user!.id)
      .order('name', { ascending: true });

    const allClassIds = (teacherClasses ?? []).map((c) => c.id);
    const scopedClassIds = classIdFilter ? allClassIds.filter((id) => id === classIdFilter) : allClassIds;
    const classNameMap = new Map((teacherClasses ?? []).map((c) => [c.id, c.name]));

    let totalStudents = 0;
    const membersByClass = new Map<string, number>();
    if (allClassIds.length > 0) {
      const { data: memberships } = await admin
        .from('class_memberships')
        .select('class_id, student_id')
        .in('class_id', allClassIds)
        .eq('status', 'active');

      const scopedUniqueStudents = new Set<string>();
      for (const m of memberships ?? []) {
        membersByClass.set(m.class_id, (membersByClass.get(m.class_id) ?? 0) + 1);
        if (!classIdFilter || m.class_id === classIdFilter) {
          scopedUniqueStudents.add(m.student_id);
        }
      }
      totalStudents = scopedUniqueStudents.size;
    }

    const { data: allAssignments } = await admin
      .from('assignments')
      .select('id, class_id, title, writing_type, status, deadline_at')
      .eq('teacher_id', req.user!.id)
      .order('deadline_at', { ascending: true, nullsFirst: false });

    const allAssignmentsList = allAssignments ?? [];
    const scopedAssignments = classIdFilter
      ? allAssignmentsList.filter((a) => a.class_id === classIdFilter)
      : allAssignmentsList;
    const allAssignmentIds = allAssignmentsList.map((a) => a.id);
    const assignmentClassMap = new Map(allAssignmentsList.map((a) => [a.id, a.class_id]));

    let submittedCount = 0;
    let waitingEvalCount = 0;
    let evaluatedCount = 0;
    const scoreList: number[] = [];
    const submittedByAssignment = new Map<string, number>();

    const perClassMetrics = new Map<
      string,
      { submittedCount: number; evaluatedCount: number; scores: number[] }
    >();

    if (allAssignmentIds.length > 0) {
      const { data: subs } = await admin
        .from('submissions')
        .select('id, assignment_id, submission_status, submitted_at, evaluations(ai_score), teacher_feedback(teacher_score)')
        .in('assignment_id', allAssignmentIds);

      for (const s of subs ?? []) {
        const clsId = assignmentClassMap.get(s.assignment_id) || '';
        const clsMetric = perClassMetrics.get(clsId) ?? { submittedCount: 0, evaluatedCount: 0, scores: [] };
        const inScope = !classIdFilter || clsId === classIdFilter;

        if (s.submitted_at) {
          submittedByAssignment.set(s.assignment_id, (submittedByAssignment.get(s.assignment_id) ?? 0) + 1);
          clsMetric.submittedCount++;
          if (inScope) submittedCount++;
        }
        if (inScope && ['Waiting for Evaluation', 'Eligible', 'Submitted'].includes(s.submission_status)) {
          waitingEvalCount++;
        }
        if (['AI Evaluated', 'Teacher Review', 'Published'].includes(s.submission_status)) {
          clsMetric.evaluatedCount++;
          if (inScope) evaluatedCount++;
        }
        const evalArr = Array.isArray(s.evaluations) ? s.evaluations : s.evaluations ? [s.evaluations] : [];
        const fbObj = Array.isArray(s.teacher_feedback) ? s.teacher_feedback[0] : s.teacher_feedback;
        const score = fbObj?.teacher_score ?? evalArr[0]?.ai_score ?? null;
        if (score !== null && score !== undefined) {
          const numScore = Number(score);
          clsMetric.scores.push(numScore);
          if (inScope) scoreList.push(numScore);
        }
        perClassMetrics.set(clsId, clsMetric);
      }
    }

    const activeAssignments = scopedAssignments.filter((a) => a.status === 'published');

    let missingForActive = 0;
    for (const a of activeAssignments) {
      const classTotal = membersByClass.get(a.class_id) ?? 0;
      const subDone = submittedByAssignment.get(a.id) ?? 0;
      missingForActive += Math.max(0, classTotal - subDone);
    }

    const classBreakdown = (teacherClasses ?? []).map((cls) => {
      const studentCount = membersByClass.get(cls.id) ?? 0;
      const clsActive = allAssignmentsList.filter((a) => a.class_id === cls.id && a.status === 'published');
      const metric = perClassMetrics.get(cls.id) ?? { submittedCount: 0, evaluatedCount: 0, scores: [] };
      let clsMissing = 0;
      for (const a of clsActive) {
        clsMissing += Math.max(0, studentCount - (submittedByAssignment.get(a.id) ?? 0));
      }
      const clsAvg =
        metric.scores.length > 0
          ? Math.round((metric.scores.reduce((acc, x) => acc + x, 0) / metric.scores.length) * 10) / 10
          : null;
      return {
        classId: cls.id,
        className: cls.name,
        gradeLevel: cls.grade_level || '',
        studentCount,
        activeAssignmentsCount: clsActive.length,
        submittedCount: metric.submittedCount,
        missingCount: clsMissing,
        evaluatedCount: metric.evaluatedCount,
        averageScore: clsAvg,
      };
    });

    const avgScore =
      scoreList.length > 0
        ? Math.round((scoreList.reduce((acc, x) => acc + x, 0) / scoreList.length) * 10) / 10
        : null;

    const { data: recentLogs } = await admin
      .from('activity_logs')
      .select('id, action, entity_type, created_at, profiles(full_name)')
      .order('created_at', { ascending: false })
      .limit(12);

    res.json({
      classes: (teacherClasses ?? []).map((c) => ({
        id: c.id,
        name: c.name,
        gradeLevel: c.grade_level || '',
      })),
      selectedClassId: classIdFilter || null,
      scopedClassCount: scopedClassIds.length,
      classBreakdown,
      kpis: {
        totalStudents,
        activeAssignmentsCount: activeAssignments.length,
        submittedCount,
        missingForActiveCount: missingForActive,
        waitingEvaluationCount: waitingEvalCount,
        evaluatedCount,
        averageScore: avgScore,
      },
      activeAssignments: activeAssignments.map((a) => ({
        id: String(a.id),
        classId: String(a.class_id),
        title: String(a.title),
        className: classNameMap.get(a.class_id) || '',
        writingType: a.writing_type as WritingType,
        deadlineAt: a.deadline_at ? String(a.deadline_at) : null,
      })),
      recentActivities: (recentLogs ?? []).map((l) => {
        const prof = Array.isArray(l.profiles) ? l.profiles[0] : l.profiles;
        return {
          id: String(l.id),
          action: String(l.action),
          entityType: String(l.entity_type),
          actorName: prof?.full_name ? String(prof.full_name) : 'Sistem',
          createdAt: String(l.created_at),
        };
      }),
    });
  } catch (err) {
    sendError(res, err, 'Öğretmen paneli yüklenemedi.');
  }
});

/**
 * Student Progress & History Analytics
 */
router.get('/student/analytics', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    await syncStudentTriggeredDeadlines().catch(() => {});
    const admin = requireSupabaseAdmin();
    const targetStudentId =
      req.user!.role === 'teacher' || req.user!.role === 'admin'
        ? typeof req.query.studentId === 'string' && req.query.studentId
          ? req.query.studentId
          : req.user!.id
        : req.user!.id;

    if (targetStudentId !== req.user!.id) {
      const { data: owned } = await admin
        .from('class_memberships')
        .select('id, classes!inner(teacher_id)')
        .eq('student_id', targetStudentId)
        .eq('classes.teacher_id', req.user!.id)
        .limit(1);

      if (!owned || owned.length === 0) {
        res.status(403).json({ error: 'Bu öğrencinin verilerine erişim yetkiniz yok.' });
        return;
      }
    }

    const { data: studentProfile } = await admin
      .from('profiles')
      .select('id, full_name, grade_level, created_at')
      .eq('id', targetStudentId)
      .maybeSingle();

    if (!studentProfile) {
      res.status(404).json({ error: 'Öğrenci profili bulunamadı.' });
      return;
    }

    const { data: activeMemberships } = await admin
      .from('class_memberships')
      .select('class_id, classes(name, grade_level)')
      .eq('student_id', targetStudentId)
      .eq('status', 'active');

    const firstMembership = activeMemberships?.[0];
    const firstClass = firstMembership && (Array.isArray(firstMembership.classes) ? firstMembership.classes[0] : firstMembership.classes);
    const activeClassIds = (activeMemberships ?? []).map((m) => m.class_id);

    const { data: subs } = await admin
      .from('submissions')
      .select(
        'id, assignment_id, title, plain_text, word_count, paragraph_count, submission_status, submitted_at, created_at, assignments(id, title, writing_type, status, published_at, deadline_at, auto_publish_ai_on_deadline, ranking_visible_to_students, show_student_names_in_ranking), evaluations(ai_score, criteria_results, thinking_methods, strengths, improvements), teacher_feedback(teacher_score, comment, published_at)'
      )
      .eq('student_id', targetStudentId)
      .order('created_at', { ascending: true });

    const isTeacherViewer = req.user!.role === 'teacher' || req.user!.role === 'admin';

    const history = await Promise.all(
      (subs ?? []).map(async (r) => {
        const assign = Array.isArray(r.assignments) ? r.assignments[0] : r.assignments;
        const evalArr = Array.isArray(r.evaluations) ? r.evaluations : r.evaluations ? [r.evaluations] : [];
        const latestEval = evalArr[0];
        const fb = Array.isArray(r.teacher_feedback) ? r.teacher_feedback[0] : r.teacher_feedback;

        const teacherVisible = isTeacherViewer || Boolean(fb?.published_at);
        const aiVisible =
          isTeacherViewer ||
          isSubmissionResultVisibleToStudent({
            publishedAt: fb?.published_at ? String(fb.published_at) : null,
            autoPublishAiOnDeadline: Boolean(assign?.auto_publish_ai_on_deadline),
            assignmentStatus: assign?.status ? String(assign.status) : null,
            deadlineAt: assign?.deadline_at ? String(assign.deadline_at) : null,
          });
        const aiScore = aiVisible && latestEval?.ai_score !== null && latestEval?.ai_score !== undefined ? Number(latestEval.ai_score) : null;
        const teacherScore = teacherVisible && fb?.teacher_score !== null && fb?.teacher_score !== undefined ? Number(fb.teacher_score) : null;
        const finalScore = teacherScore !== null ? teacherScore : aiScore;

        const criteria = aiVisible && latestEval?.criteria_results
          ? parseJsonValue<Array<{ name: string; score: number; maxScore: number }>>(latestEval.criteria_results, [])
          : [];
        const methods = aiVisible && latestEval?.thinking_methods
          ? parseJsonValue<Array<{ name: string; found: boolean }>>(latestEval.thinking_methods, [])
          : [];

        let rank: number | null = null;
        if (assign && (Boolean(assign.ranking_visible_to_students) || isTeacherViewer)) {
          const { data: peers } = await admin
            .from('submissions')
            .select('id, student_id, title, word_count, profiles(full_name), evaluations(ai_score), teacher_feedback(teacher_score, approved, published_at)')
            .eq('assignment_id', r.assignment_id);

          const ranked = buildRankings(
            (peers ?? []).map((pr) => {
              const pProf = Array.isArray(pr.profiles) ? pr.profiles[0] : pr.profiles;
              const pEval = Array.isArray(pr.evaluations) ? pr.evaluations[0] : pr.evaluations;
              const pFb = Array.isArray(pr.teacher_feedback) ? pr.teacher_feedback[0] : pr.teacher_feedback;
              return {
                submissionId: String(pr.id),
                studentId: String(pr.student_id),
                studentName: String(pProf?.full_name || ''),
                title: String(pr.title || ''),
                wordCount: Number(pr.word_count || 0),
                aiScore: pEval?.ai_score !== null && pEval?.ai_score !== undefined ? Number(pEval.ai_score) : null,
                teacherScore: pFb?.teacher_score !== null && pFb?.teacher_score !== undefined ? Number(pFb.teacher_score) : null,
                approved: Boolean(pFb?.approved),
                published: Boolean(pFb?.published_at),
              };
            }),
            { showStudentNames: true, currentUserId: targetStudentId }
          );
          rank = ranked.find((x) => x.submissionId === String(r.id))?.rank ?? null;
        }

        const maskedStatus =
          !isTeacherViewer && !aiVisible && String(r.submission_status) === 'AI Evaluated'
            ? 'Waiting for Evaluation'
            : String(r.submission_status);

        return {
          assignmentId: String(r.assignment_id),
          assignmentTitle: String(assign?.title || ''),
          writingType: (assign?.writing_type || 'dusunce') as WritingType,
          submissionId: String(r.id),
          submissionTitle: String(r.title || ''),
          plainText: String(r.plain_text || ''),
          wordCount: Number(r.word_count || 0),
          paragraphCount: Number(r.paragraph_count || 0),
          submissionStatus: maskedStatus,
          submittedAt: r.submitted_at ? String(r.submitted_at) : null,
          aiScore,
          teacherScore,
          finalScore,
          comment: teacherVisible && fb?.comment ? String(fb.comment) : '',
          strengths: aiVisible && latestEval?.strengths ? parseJsonValue<string[]>(latestEval.strengths, []) : [],
          improvements: aiVisible && latestEval?.improvements ? parseJsonValue<string[]>(latestEval.improvements, []) : [],
          criteria,
          thinkingMethodsUsedCount: methods.filter((m) => m.found).length,
          rank,
        };
      })
    );

    let totalAssigned = 0;
    if (activeClassIds.length > 0) {
      const { count } = await admin
        .from('assignments')
        .select('id', { count: 'exact', head: true })
        .in('class_id', activeClassIds)
        .in('status', ['published', 'closed']);
      totalAssigned = count ?? 0;
    }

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
        className: firstClass?.name ?? null,
        gradeLevel: studentProfile.grade_level ?? firstClass?.grade_level ?? null,
        createdAt: studentProfile.created_at,
      },
      stats: {
        totalAssigned,
        completedCount,
        pendingCount: Math.max(0, totalAssigned - completedCount),
        submissionRate: totalAssigned > 0 ? Math.round((completedCount / totalAssigned) * 100) : 0,
        averageScore,
      },
      history,
    });
  } catch (err) {
    sendError(res, err, 'Gelişim verileri yüklenemedi.');
  }
});

/**
 * Assignment Rankings (Competition tie-aware)
 */
router.get('/rankings/:assignmentId', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    await syncStudentTriggeredDeadlines().catch(() => {});
    const admin = requireSupabaseAdmin();
    const { data: assignment } = await admin
      .from('assignments')
      .select('*')
      .eq('id', req.params.assignmentId)
      .maybeSingle();

    if (!assignment) {
      res.status(404).json({ error: 'Ödev bulunamadı.' });
      return;
    }

    const isTeacher = req.user!.role === 'teacher' || req.user!.role === 'admin';
    if (!isTeacher) {
      const { data: member } = await admin
        .from('class_memberships')
        .select('id')
        .eq('class_id', assignment.class_id)
        .eq('student_id', req.user!.id)
        .eq('status', 'active')
        .maybeSingle();

      if (!member || !assignment.ranking_visible_to_students) {
        res.status(403).json({ error: 'Bu ödevin sıralaması henüz öğrencilere açılmadı.' });
        return;
      }
    } else if (assignment.teacher_id !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Yetkiniz bulunmuyor.' });
      return;
    }

    const { data: rows } = await admin
      .from('submissions')
      .select('id, student_id, title, word_count, profiles(full_name), evaluations(ai_score), teacher_feedback(teacher_score, approved, published_at)')
      .eq('assignment_id', req.params.assignmentId);

    const scoredRows = (rows ?? []).filter((r) => {
      const e = Array.isArray(r.evaluations) ? r.evaluations[0] : r.evaluations;
      const f = Array.isArray(r.teacher_feedback) ? r.teacher_feedback[0] : r.teacher_feedback;
      return Boolean(e || (f && f.teacher_score !== null && f.teacher_score !== undefined));
    });

    const rankings = buildRankings(
      scoredRows.map((r) => {
        const prof = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
        const evalObj = Array.isArray(r.evaluations) ? r.evaluations[0] : r.evaluations;
        const fbObj = Array.isArray(r.teacher_feedback) ? r.teacher_feedback[0] : r.teacher_feedback;
        return {
          submissionId: String(r.id),
          studentId: String(r.student_id),
          studentName: String(prof?.full_name || ''),
          title: String(r.title || 'Başlıksız'),
          wordCount: Number(r.word_count || 0),
          aiScore: evalObj?.ai_score !== null && evalObj?.ai_score !== undefined ? Number(evalObj.ai_score) : null,
          teacherScore: fbObj?.teacher_score !== null && fbObj?.teacher_score !== undefined ? Number(fbObj.teacher_score) : null,
          approved: Boolean(fbObj?.approved),
          published: Boolean(fbObj?.published_at),
        };
      }),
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
  } catch (err) {
    sendError(res, err, 'Sıralamalar yüklenemedi.');
  }
});

/**
 * Teacher: Overall class leaderboard & most-improved student
 */
router.get('/teacher/overall-leaderboard', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    await syncStudentTriggeredDeadlines().catch(() => {});
    const admin = requireSupabaseAdmin();
    const classIdFilter = typeof req.query.classId === 'string' ? req.query.classId.trim() : '';

    const { data: classes } = await admin
      .from('classes')
      .select('id, name')
      .eq('teacher_id', req.user!.id);

    const allClassIds = (classes ?? []).map((c) => c.id);
    const classIds = classIdFilter ? allClassIds.filter((id) => id === classIdFilter) : allClassIds;
    const classMap = new Map((classes ?? []).map((c) => [c.id, c.name]));

    if (classIds.length === 0) {
      res.json({ leaderboard: [] });
      return;
    }

    const { data: memberships } = await admin
      .from('class_memberships')
      .select('class_id, student_id, profiles(id, full_name)')
      .in('class_id', classIds)
      .eq('status', 'active');

    const studentIds = (memberships ?? []).map((m) => m.student_id);
    const subsMap = new Map<string, { submissionCount: number; scores: number[] }>();

    if (studentIds.length > 0) {
      const { data: subs } = await admin
        .from('submissions')
        .select('student_id, submitted_at, evaluations(ai_score), teacher_feedback(teacher_score)')
        .in('student_id', studentIds);

      for (const s of subs ?? []) {
        const entry = subsMap.get(s.student_id) ?? { submissionCount: 0, scores: [] };
        if (s.submitted_at) entry.submissionCount++;
        const evalObj = Array.isArray(s.evaluations) ? s.evaluations[0] : s.evaluations;
        const fbObj = Array.isArray(s.teacher_feedback) ? s.teacher_feedback[0] : s.teacher_feedback;
        const sc = fbObj?.teacher_score ?? evalObj?.ai_score ?? null;
        if (sc !== null && sc !== undefined) entry.scores.push(Number(sc));
        subsMap.set(s.student_id, entry);
      }
    }

    const rawList = (memberships ?? [])
      .map((m) => {
        const prof = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
        if (!prof) return null;
        const stats = subsMap.get(prof.id) ?? { submissionCount: 0, scores: [] };
        const avg =
          stats.scores.length > 0
            ? Math.round((stats.scores.reduce((a, b) => a + b, 0) / stats.scores.length) * 10) / 10
            : null;
        const minScore = stats.scores.length > 0 ? Math.min(...stats.scores) : null;
        const maxScore = stats.scores.length > 0 ? Math.max(...stats.scores) : null;
        return {
          studentId: String(prof.id),
          studentName: String(prof.full_name),
          classId: String(m.class_id),
          className: classMap.get(m.class_id) || '',
          submissionCount: stats.submissionCount,
          averageScore: avg,
          improvementDelta: minScore !== null && maxScore !== null ? Math.round(maxScore - minScore) : 0,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => (b.averageScore ?? -1) - (a.averageScore ?? -1));

    res.json({
      leaderboard: rawList.map((r, i) => ({
        rank: i + 1,
        ...r,
      })),
    });
  } catch (err) {
    sendError(res, err, 'Genel liderlik tablosu oluşturulamadı.');
  }
});

/**
 * Teacher: Download Turkish-safe Assignment PDF Report
 */
router.get('/assignment/:assignmentId/pdf', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const { data: assignment } = await admin
      .from('assignments')
      .select('*, classes(name)')
      .eq('id', req.params.assignmentId)
      .eq('teacher_id', req.user!.id)
      .maybeSingle();

    if (!assignment) {
      res.status(404).json({ error: 'Ödev bulunamadı.' });
      return;
    }

    const cls = Array.isArray(assignment.classes) ? assignment.classes[0] : assignment.classes;
    const { data: rows } = await admin
      .from('submissions')
      .select('id, student_id, title, word_count, profiles(full_name), evaluations(ai_score), teacher_feedback(teacher_score, approved, published_at)')
      .eq('assignment_id', req.params.assignmentId);

    const rankings = buildRankings(
      (rows ?? []).map((r) => {
        const prof = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
        const evalObj = Array.isArray(r.evaluations) ? r.evaluations[0] : r.evaluations;
        const fbObj = Array.isArray(r.teacher_feedback) ? r.teacher_feedback[0] : r.teacher_feedback;
        return {
          submissionId: String(r.id),
          studentId: String(r.student_id),
          studentName: String(prof?.full_name || ''),
          title: String(r.title || 'Başlıksız'),
          wordCount: Number(r.word_count || 0),
          aiScore: evalObj?.ai_score !== null && evalObj?.ai_score !== undefined ? Number(evalObj.ai_score) : null,
          teacherScore: fbObj?.teacher_score !== null && fbObj?.teacher_score !== undefined ? Number(fbObj.teacher_score) : null,
          approved: Boolean(fbObj?.approved),
          published: Boolean(fbObj?.published_at),
        };
      }),
      { showStudentNames: true, includeUnapproved: true }
    );

    const { count: classTotal } = await admin
      .from('class_memberships')
      .select('id', { count: 'exact', head: true })
      .eq('class_id', assignment.class_id)
      .eq('status', 'active');

    const averageScore =
      rankings.length > 0 ? rankings.reduce((a, b) => a + b.finalScore, 0) / rankings.length : 0;
    const submissionRate = (classTotal ?? 0) > 0 ? ((rows ?? []).length / (classTotal ?? 1)) * 100 : 0;

    const pdfBuffer = await generateAssignmentPdfBuffer({
      assignmentTitle: String(assignment.title),
      className: String(cls?.name || ''),
      writingType: assignment.writing_type as WritingType,
      publishedAt: assignment.published_at ? String(assignment.published_at) : null,
      deadlineAt: assignment.deadline_at ? String(assignment.deadline_at) : null,
      rankings,
      averageScore,
      submissionRate,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="yazipusulasi-odev-raporu.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    sendError(res, err, 'PDF raporu oluşturulamadı.');
  }
});

/**
 * Teacher: Download UTF-8 BOM CSV/Excel compatible Assignment Report
 */
router.get('/assignment/:assignmentId/csv', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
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
      .select('student_id, profiles(full_name, email, student_number)')
      .eq('class_id', assignment.class_id)
      .eq('status', 'active');

    type MemberRow = {
      student_id: string;
      profiles:
        | { full_name: string; email: string; student_number?: string | null }
        | Array<{ full_name: string; email: string; student_number?: string | null }>
        | null;
    };

    let members = (memRes.data ?? []) as MemberRow[];
    if (memRes.error) {
      const fallbackMemRes = await admin
        .from('class_memberships')
        .select('student_id, profiles(full_name, email)')
        .eq('class_id', assignment.class_id)
        .eq('status', 'active');
      members = (fallbackMemRes.data ?? []) as MemberRow[];
    }

    const { data: subs } = await admin
      .from('submissions')
      .select('student_id, title, word_count, paragraph_count, submission_status, evaluations(ai_score), teacher_feedback(teacher_score, comment)')
      .eq('assignment_id', req.params.assignmentId);

    const subByStudent = new Map((subs ?? []).map((s) => [s.student_id, s]));

    const sortedMembers = (members ?? [])
      .map((m) => {
        const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
        return {
          studentId: m.student_id,
          fullName: p?.full_name || '',
          studentNumber: (p as { student_number?: string | null } | null)?.student_number || '',
          email: p?.email || '',
        };
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'tr'));

    const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const header = ['Öğrenci', 'Okul No', 'E-posta', 'Yazı Başlığı', 'Kelime Sayısı', 'Paragraf', 'Durum', 'AI Puanı', 'Öğretmen Puanı', 'Yorum']
      .map(escapeCsv)
      .join(';');

    const lines = sortedMembers.map((m) => {
      const s = subByStudent.get(m.studentId);
      const evalObj = s && (Array.isArray(s.evaluations) ? s.evaluations[0] : s.evaluations);
      const fbObj = s && (Array.isArray(s.teacher_feedback) ? s.teacher_feedback[0] : s.teacher_feedback);
      return [
        m.fullName,
        m.studentNumber,
        m.email,
        s?.title || 'Teslim Edilmedi',
        s?.word_count ?? 0,
        s?.paragraph_count ?? 0,
        s?.submission_status || 'Teslim Yok',
        evalObj?.ai_score ?? '',
        fbObj?.teacher_score ?? '',
        fbObj?.comment ?? '',
      ]
        .map(escapeCsv)
        .join(';');
    });

    const bom = '\uFEFF';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="yazipusulasi-sinif-raporu.csv"');
    res.send(bom + [header, ...lines].join('\r\n'));
  } catch (err) {
    sendError(res, err, 'CSV raporu oluşturulamadı.');
  }
});

/**
 * Student or Teacher: Download Turkish-safe Student Progress PDF Report
 */
router.get('/student/:studentId/pdf', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const targetId = req.params.studentId === 'me' ? req.user!.id : req.params.studentId;

    if (targetId !== req.user!.id) {
      if (req.user!.role !== 'teacher' && req.user!.role !== 'admin') {
        res.status(403).json({ error: 'Yetkiniz yok.' });
        return;
      }
      const { data: owned } = await admin
        .from('class_memberships')
        .select('id, classes!inner(teacher_id)')
        .eq('student_id', targetId)
        .eq('classes.teacher_id', req.user!.id)
        .limit(1);
      if (!owned || owned.length === 0) {
        res.status(403).json({ error: 'Öğrenci sınıfınızda değil.' });
        return;
      }
    }

    const { data: profile } = await admin
      .from('profiles')
      .select('full_name')
      .eq('id', targetId)
      .maybeSingle();

    if (!profile) {
      res.status(404).json({ error: 'Öğrenci bulunamadı.' });
      return;
    }

    const { data: mem } = await admin
      .from('class_memberships')
      .select('classes(name)')
      .eq('student_id', targetId)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle();

    const clsObj = mem && (Array.isArray(mem.classes) ? mem.classes[0] : mem.classes);

    const { data: rows } = await admin
      .from('submissions')
      .select('submitted_at, word_count, created_at, assignments(title, writing_type, status, deadline_at, auto_publish_ai_on_deadline), evaluations(ai_score), teacher_feedback(teacher_score, comment, published_at)')
      .eq('student_id', targetId)
      .order('created_at', { ascending: false });

    const isTeacher = req.user!.role === 'teacher' || req.user!.role === 'admin';
    const history = (rows ?? []).map((r) => {
      const assign = Array.isArray(r.assignments) ? r.assignments[0] : r.assignments;
      const evalObj = Array.isArray(r.evaluations) ? r.evaluations[0] : r.evaluations;
      const fbObj = Array.isArray(r.teacher_feedback) ? r.teacher_feedback[0] : r.teacher_feedback;
      const visible =
        isTeacher ||
        isSubmissionResultVisibleToStudent({
          publishedAt: fbObj?.published_at ? String(fbObj.published_at) : null,
          autoPublishAiOnDeadline: Boolean(assign?.auto_publish_ai_on_deadline),
          assignmentStatus: assign?.status ? String(assign.status) : null,
          deadlineAt: assign?.deadline_at ? String(assign.deadline_at) : null,
        });
      return {
        assignmentTitle: String(assign?.title || ''),
        writingType: (assign?.writing_type || 'dusunce') as WritingType,
        submittedAt: r.submitted_at ? String(r.submitted_at) : null,
        wordCount: Number(r.word_count || 0),
        aiScore: visible && evalObj?.ai_score !== null && evalObj?.ai_score !== undefined ? Number(evalObj.ai_score) : null,
        teacherScore: visible && fbObj?.teacher_score !== null && fbObj?.teacher_score !== undefined ? Number(fbObj.teacher_score) : null,
        comment: visible && fbObj?.comment ? String(fbObj.comment) : '',
      };
    });

    const scored = history.filter((h) => (h.teacherScore ?? h.aiScore) !== null);
    const avg =
      scored.length > 0
        ? scored.reduce((a, b) => a + (b.teacherScore ?? b.aiScore ?? 0), 0) / scored.length
        : 0;

    const pdfBuffer = await generateStudentPdfBuffer({
      studentName: profile.full_name,
      className: clsObj?.name || 'Sınıf Belirtilmemiş',
      averageScore: avg,
      totalSubmissions: history.length,
      history,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="yazipusulasi-ogrenci-gelisimi.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    sendError(res, err, 'Öğrenci gelişim raporu oluşturulamadı.');
  }
});

/**
 * Weekly Podium: Returns 1st, 2nd, and 3rd place winners ("Haftanın Birincileri, İkincileri ve Üçüncüleri")
 * scoped to the student's class or teacher's selected class.
 */
router.get('/weekly-podium', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    await syncStudentTriggeredDeadlines().catch(() => {});
    const admin = requireSupabaseAdmin();
    const classIdFilter = typeof req.query.classId === 'string' ? req.query.classId.trim() : '';
    const isTeacher = req.user!.role === 'teacher' || req.user!.role === 'admin';

    let targetClassIds: string[] = [];
    if (isTeacher) {
      const { data: teacherClasses } = await admin
        .from('classes')
        .select('id')
        .eq('teacher_id', req.user!.id);
      const allIds = (teacherClasses ?? []).map((c) => c.id);
      targetClassIds = classIdFilter ? allIds.filter((id) => id === classIdFilter) : allIds;
    } else {
      const { data: memberships } = await admin
        .from('class_memberships')
        .select('class_id')
        .eq('student_id', req.user!.id)
        .eq('status', 'active');
      targetClassIds = (memberships ?? []).map((m) => m.class_id);
    }

    if (targetClassIds.length === 0) {
      res.json({ podium: null });
      return;
    }

    let assignQuery = admin
      .from('assignments')
      .select('id, class_id, title, writing_type, ranking_visible_to_students, show_student_names_in_ranking, published_at, classes(name)')
      .in('class_id', targetClassIds)
      .in('status', ['published', 'closed'])
      .order('published_at', { ascending: false, nullsFirst: false })
      .limit(10);

    if (!isTeacher) {
      assignQuery = assignQuery.eq('ranking_visible_to_students', true);
    }

    const { data: candidateAssignments } = await assignQuery;
    if (!candidateAssignments || candidateAssignments.length === 0) {
      res.json({ podium: null });
      return;
    }

    for (const assign of candidateAssignments) {
      const { data: rows } = await admin
        .from('submissions')
        .select('id, student_id, title, word_count, profiles(full_name), evaluations(ai_score), teacher_feedback(teacher_score, approved, published_at)')
        .eq('assignment_id', assign.id);

      const scoredRows = (rows ?? []).filter((r) => {
        const e = Array.isArray(r.evaluations) ? r.evaluations[0] : r.evaluations;
        const f = Array.isArray(r.teacher_feedback) ? r.teacher_feedback[0] : r.teacher_feedback;
        return Boolean(e || (f && f.teacher_score !== null && f.teacher_score !== undefined));
      });

      const showNames = isTeacher || Boolean(assign.show_student_names_in_ranking);
      const rankings = buildRankings(
        scoredRows.map((r) => {
          const prof = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
          const evalObj = Array.isArray(r.evaluations) ? r.evaluations[0] : r.evaluations;
          const fbObj = Array.isArray(r.teacher_feedback) ? r.teacher_feedback[0] : r.teacher_feedback;
          return {
            submissionId: String(r.id),
            studentId: String(r.student_id),
            studentName: String(prof?.full_name || ''),
            title: String(r.title || 'Başlıksız'),
            wordCount: Number(r.word_count || 0),
            aiScore: evalObj?.ai_score !== null && evalObj?.ai_score !== undefined ? Number(evalObj.ai_score) : null,
            teacherScore: fbObj?.teacher_score !== null && fbObj?.teacher_score !== undefined ? Number(fbObj.teacher_score) : null,
            approved: Boolean(fbObj?.approved),
            published: Boolean(fbObj?.published_at),
          };
        }),
        {
          showStudentNames: showNames,
          currentUserId: req.user!.id,
          includeUnapproved: isTeacher,
        }
      );

      if (rankings.length > 0) {
        const clsObj = Array.isArray(assign.classes) ? assign.classes[0] : assign.classes;
        const grouped = buildWeeklyPodium(rankings);
        res.json({
          podium: {
            assignmentId: String(assign.id),
            assignmentTitle: String(assign.title),
            className: clsObj?.name ? String(clsObj.name) : '',
            writingType: assign.writing_type as WritingType,
            showStudentNames: showNames,
            ...grouped,
          },
        });
        return;
      }
    }

    res.json({ podium: null });
  } catch (err) {
    sendError(res, err, 'Haftalık derece kürsüsü yüklenemedi.');
  }
});

async function buildCurrentTableReportData(params: {
  teacherId: string;
  classIdFilter?: string;
  assignmentIdFilter?: string;
}): Promise<CurrentTableReport> {
  await syncStudentTriggeredDeadlines(true).catch(() => {});
  const admin = requireSupabaseAdmin();

  const { data: teacherClasses } = await admin
    .from('classes')
    .select('id, name, grade_level')
    .eq('teacher_id', params.teacherId)
    .order('name', { ascending: true });

  const allClasses = teacherClasses ?? [];
  const scopedClasses = params.classIdFilter
    ? allClasses.filter((c) => c.id === params.classIdFilter)
    : allClasses;
  const scopedClassIds = scopedClasses.map((c) => c.id);
  const classNameMap = new Map(allClasses.map((c) => [c.id, c.name]));

  const classFilterName = params.classIdFilter
    ? classNameMap.get(params.classIdFilter) || 'Seçili Sınıf'
    : 'Tüm Sınıflar';

  if (scopedClassIds.length === 0) {
    const nowIso = new Date().toISOString();
    return {
      generatedAt: nowIso,
      lastRefreshedAt: nowIso,
      classFilterName,
      assignmentFilterTitle: null,
      totalRows: 0,
      submittedCount: 0,
      evaluatedCount: 0,
      averageScore: null,
      podiumWinners: [],
      rows: [],
    };
  }

  let assignQuery = admin
    .from('assignments')
    .select('id, class_id, title, writing_type, status, formatting_rules, published_at, deadline_at')
    .eq('teacher_id', params.teacherId)
    .in('class_id', scopedClassIds)
    .in('status', ['published', 'closed'])
    .order('created_at', { ascending: false });

  if (params.assignmentIdFilter) {
    assignQuery = assignQuery.eq('id', params.assignmentIdFilter);
  }

  const { data: assignmentRows } = await assignQuery;
  const assignments = assignmentRows ?? [];
  const assignmentIds = assignments.map((a) => a.id);
  const assignmentFilterTitle =
    params.assignmentIdFilter && assignments[0] ? String(assignments[0].title) : null;

  let latestRefreshMs = 0;
  for (const a of assignments) {
    const rules = parseJsonValue<Partial<FormattingRules>>(a.formatting_rules, {});
    const candidateIso = rules.lastTableRefreshedAt || rules.autoClosedAt || null;
    if (candidateIso) {
      const ms = Date.parse(candidateIso);
      if (!Number.isNaN(ms) && ms > latestRefreshMs) {
        latestRefreshMs = ms;
      }
    }
  }
  const nowIso = new Date().toISOString();
  const lastRefreshedAt = latestRefreshMs > 0 ? new Date(latestRefreshMs).toISOString() : nowIso;

  type MemProfile = { id: string; full_name: string; student_number?: string | null };
  type MemRow = {
    class_id: string;
    student_id: string;
    profiles: MemProfile | MemProfile[] | null;
  };

  let memberships: MemRow[] = [];
  const memRes = await admin
    .from('class_memberships')
    .select('class_id, student_id, profiles(id, full_name, student_number)')
    .in('class_id', scopedClassIds)
    .eq('status', 'active');

  if (memRes.error && isMissingColumnError(memRes.error, 'student_number')) {
    const fallbackMemRes = await admin
      .from('class_memberships')
      .select('class_id, student_id, profiles(id, full_name)')
      .in('class_id', scopedClassIds)
      .eq('status', 'active');
    memberships = (fallbackMemRes.data ?? []) as MemRow[];
  } else {
    memberships = (memRes.data ?? []) as MemRow[];
  }

  type SubRow = {
    id: string;
    assignment_id: string;
    student_id: string;
    title: string | null;
    word_count: number | null;
    submission_status: string | null;
    submitted_at: string | null;
    evaluations: { ai_score: number } | Array<{ ai_score: number }> | null;
    teacher_feedback: { teacher_score: number | null } | Array<{ teacher_score: number | null }> | null;
  };

  let subRows: SubRow[] = [];
  if (assignmentIds.length > 0) {
    const { data: fetchedSubs } = await admin
      .from('submissions')
      .select('id, assignment_id, student_id, title, word_count, submission_status, submitted_at, evaluations(ai_score), teacher_feedback(teacher_score)')
      .in('assignment_id', assignmentIds);
    subRows = (fetchedSubs ?? []) as SubRow[];
  }

  const subByKey = new Map<string, SubRow>();
  for (const s of subRows) {
    subByKey.set(`${s.assignment_id}::${s.student_id}`, s);
  }

  const membersByClass = new Map<string, Array<{ id: string; fullName: string; studentNumber: string | null }>>();
  for (const m of memberships) {
    const prof = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
    if (!prof) continue;
    const list = membersByClass.get(m.class_id) ?? [];
    list.push({
      id: String(prof.id),
      fullName: String(prof.full_name),
      studentNumber: prof.student_number ? String(prof.student_number) : null,
    });
    membersByClass.set(m.class_id, list);
  }

  const rawEntries: RawCurrentTableEntry[] = [];
  for (const a of assignments) {
    const clsName = classNameMap.get(a.class_id) || '';
    const students = membersByClass.get(a.class_id) ?? [];
    for (const st of students) {
      const sub = subByKey.get(`${a.id}::${st.id}`);
      const evalObj = sub && (Array.isArray(sub.evaluations) ? sub.evaluations[0] : sub.evaluations);
      const fbObj = sub && (Array.isArray(sub.teacher_feedback) ? sub.teacher_feedback[0] : sub.teacher_feedback);
      rawEntries.push({
        studentId: st.id,
        studentName: st.fullName,
        studentNumber: st.studentNumber,
        className: clsName,
        assignmentId: String(a.id),
        assignmentTitle: String(a.title),
        writingType: a.writing_type as WritingType,
        submissionId: sub ? String(sub.id) : null,
        submissionTitle: sub?.title ? String(sub.title) : '',
        wordCount: Number(sub?.word_count || 0),
        submissionStatus: sub?.submission_status ? (sub.submission_status as SubmissionStatus) : null,
        aiScore: evalObj?.ai_score !== null && evalObj?.ai_score !== undefined ? Number(evalObj.ai_score) : null,
        teacherScore: fbObj?.teacher_score !== null && fbObj?.teacher_score !== undefined ? Number(fbObj.teacher_score) : null,
        submittedAt: sub?.submitted_at ? String(sub.submitted_at) : null,
      });
    }
  }

  const rows = buildCurrentTableReportRows(rawEntries);
  const submittedCount = rows.filter((r) => Boolean(r.submittedAt)).length;
  const scoredRows = rows.filter((r) => r.finalScore !== null);
  const evaluatedCount = scoredRows.length;
  const averageScore =
    scoredRows.length > 0
      ? Math.round((scoredRows.reduce((acc, r) => acc + (r.finalScore ?? 0), 0) / scoredRows.length) * 10) / 10
      : null;

  const podiumWinners = scoredRows
    .filter((r) => r.rank !== null && r.rank <= 3)
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || (b.finalScore ?? 0) - (a.finalScore ?? 0))
    .slice(0, 6)
    .map((r) => ({
      rank: r.rank as number,
      studentName: r.studentName,
      finalScore: r.finalScore as number,
      assignmentTitle: r.assignmentTitle,
    }));

  return {
    generatedAt: nowIso,
    lastRefreshedAt,
    classFilterName,
    assignmentFilterTitle,
    totalRows: rows.length,
    submittedCount,
    evaluatedCount,
    averageScore,
    podiumWinners,
    rows,
  };
}

router.get('/current-table', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const classIdFilter = typeof req.query.classId === 'string' ? req.query.classId.trim() : '';
    const assignmentIdFilter = typeof req.query.assignmentId === 'string' ? req.query.assignmentId.trim() : '';
    const report = await buildCurrentTableReportData({
      teacherId: req.user!.id,
      classIdFilter,
      assignmentIdFilter,
    });
    res.json({ report });
  } catch (err) {
    sendError(res, err, 'Güncel öğrenci ve ödev tablosu oluşturulamadı.');
  }
});

router.get('/current-table/pdf', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const classIdFilter = typeof req.query.classId === 'string' ? req.query.classId.trim() : '';
    const assignmentIdFilter = typeof req.query.assignmentId === 'string' ? req.query.assignmentId.trim() : '';
    const report = await buildCurrentTableReportData({
      teacherId: req.user!.id,
      classIdFilter,
      assignmentIdFilter,
    });
    const pdfBuffer = await generateCurrentTablePdfBuffer(report);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="yazipusulasi-guncel-tablo.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    sendError(res, err, 'Güncel tablo PDF raporu oluşturulamadı.');
  }
});

export default router;
