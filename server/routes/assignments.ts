import { Router } from 'express';
import {
  computeTargetDeadlineIso,
  CreateAssignmentSchema,
  isSubmissionResultVisibleToStudent,
  validateRubricTotal,
} from '../../src/shared/validation';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import {
  createNotification,
  createSupabaseUserClient,
  logActivity,
  requireSupabaseAdmin,
  SupabaseUnavailableError,
} from '../services/supabaseClient';
import { processExpiredDeadlines } from '../jobs/evaluationQueue';
import type {
  Assignment,
  FormattingRules,
  RubricCriterion,
  ThinkingMethodKey,
  WritingType,
} from '../../src/shared/types';

const router = Router();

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

function mapAssignmentRow(row: Record<string, unknown>): Assignment {
  const cls = Array.isArray(row.classes) ? row.classes[0] : row.classes;
  const className =
    (cls && typeof cls === 'object' && 'name' in cls ? String((cls as { name: string }).name) : undefined) ||
    (row.class_name ? String(row.class_name) : undefined);

  return {
    id: String(row.id),
    classId: String(row.class_id),
    className,
    teacherId: String(row.teacher_id),
    title: String(row.title),
    description: String(row.description),
    extraNotes: String(row.extra_notes || ''),
    writingType: row.writing_type as WritingType,
    minimumWords: Number(row.minimum_words),
    minimumParagraphs: Number(row.minimum_paragraphs),
    requiredMethods: parseJsonValue<ThinkingMethodKey[]>(row.required_methods, []),
    formattingRules: parseJsonValue<FormattingRules>(row.formatting_rules, {
      requireTitle: true,
      requireIndent: true,
      marginMm: 10,
      durationDays: 6,
    }),
    rubric: parseJsonValue<RubricCriterion[]>(row.rubric, []),
    status: row.status as Assignment['status'],
    rankingVisibleToStudents: Boolean(row.ranking_visible_to_students),
    showStudentNamesInRanking: Boolean(row.show_student_names_in_ranking),
    autoPublishAiOnDeadline: Boolean(row.auto_publish_ai_on_deadline),
    publishedAt: row.published_at ? String(row.published_at) : null,
    deadlineAt: row.deadline_at ? String(row.deadline_at) : null,
    createdAt: String(row.created_at),
  };
}

async function notifyClassStudentsOnPublish(
  classId: string,
  assignmentId: string,
  title: string,
  durationDays: number
) {
  const admin = requireSupabaseAdmin();
  const { data: members } = await admin
    .from('class_memberships')
    .select('student_id')
    .eq('class_id', classId)
    .eq('status', 'active');

  for (const m of members ?? []) {
    await createNotification(
      m.student_id,
      'Yeni Ödev Yayınlandı',
      `"${title}" haftalık ödevi yayınlandı. Teslim süresi ${durationDays} gündür.`,
      'assignment_published',
      `/ogrenci/odevler/${assignmentId}`,
      {
        pushTitle: 'Yeni Haftalık Ödev',
        pushBody: 'Yeni bir haftalık ödev yayınlandı. Uygulamayı açarak ayrıntıları inceleyebilirsiniz.',
        category: 'assignment',
      }
    );
  }
}

router.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    await processExpiredDeadlines();
    const userClient = createSupabaseUserClient(req.accessToken!);

    if (req.user!.role === 'teacher' || req.user!.role === 'admin') {
      const { data: rows, error } = await userClient
        .from('assignments')
        .select('*, classes(name)')
        .eq('teacher_id', req.user!.id)
        .order('created_at', { ascending: false });

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }

      res.json({ assignments: (rows ?? []).map((r) => mapAssignmentRow(r as Record<string, unknown>)) });
      return;
    }

    // Student sees only published/closed assignments of active classes via RLS
    const { data: rows, error } = await userClient
      .from('assignments')
      .select('*, classes(name)')
      .in('status', ['published', 'closed'])
      .order('published_at', { ascending: false, nullsFirst: false });

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const assignmentById = new Map((rows ?? []).map((r) => [String(r.id), r]));
    const assignmentIds = (rows ?? []).map((r) => r.id);
    const mySubMap = new Map<
      string,
      { id: string; submissionStatus: string; wordCount: number; submittedAt: string | null; reopenedUntil: string | null }
    >();

    if (assignmentIds.length > 0) {
      const { data: mySubs } = await userClient
        .from('submissions')
        .select('id, assignment_id, submission_status, word_count, submitted_at, reopened_until, teacher_feedback(published_at)')
        .eq('student_id', req.user!.id)
        .in('assignment_id', assignmentIds);

      for (const s of mySubs ?? []) {
        const assignRow = assignmentById.get(String(s.assignment_id));
        const fbObj = Array.isArray(s.teacher_feedback) ? s.teacher_feedback[0] : s.teacher_feedback;
        const resultVisible = isSubmissionResultVisibleToStudent({
          publishedAt: fbObj?.published_at ? String(fbObj.published_at) : null,
          autoPublishAiOnDeadline: Boolean(assignRow?.auto_publish_ai_on_deadline),
          assignmentStatus: assignRow?.status ? String(assignRow.status) : null,
          deadlineAt: assignRow?.deadline_at ? String(assignRow.deadline_at) : null,
        });
        const safeStatus =
          s.submission_status === 'AI Evaluated' && !resultVisible
            ? 'Waiting for Evaluation'
            : String(s.submission_status);

        mySubMap.set(s.assignment_id, {
          id: s.id,
          submissionStatus: safeStatus,
          wordCount: Number(s.word_count || 0),
          submittedAt: s.submitted_at ? String(s.submitted_at) : null,
          reopenedUntil: s.reopened_until ? String(s.reopened_until) : null,
        });
      }
    }

    res.json({
      assignments: (rows ?? []).map((row) => ({
        ...mapAssignmentRow(row as Record<string, unknown>),
        mySubmission: mySubMap.get(row.id) ?? null,
      })),
    });
  } catch (err) {
    sendError(res, err, 'Ödevler listelenemedi.');
  }
});

router.get('/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    await processExpiredDeadlines();
    const userClient = createSupabaseUserClient(req.accessToken!);

    const { data: row, error } = await userClient
      .from('assignments')
      .select('*, classes(name)')
      .eq('id', req.params.id)
      .maybeSingle();

    if (error || !row) {
      res.status(404).json({ error: 'Ödev bulunamadı veya erişim yetkiniz yok.' });
      return;
    }

    const assignment = mapAssignmentRow(row as Record<string, unknown>);
    if (req.user!.role === 'teacher' && assignment.teacherId !== req.user!.id) {
      res.status(403).json({ error: 'Bu ödeve erişim yetkiniz yok.' });
      return;
    }

    res.json({ assignment });
  } catch (err) {
    sendError(res, err, 'Ödev yüklenemedi.');
  }
});

router.post('/', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = CreateAssignmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz ödev bilgileri.' });
      return;
    }

    if (!validateRubricTotal(parsed.data.rubric)) {
      res.status(400).json({ error: 'Değerlendirme ölçütlerinin puan toplamı tam olarak 100 olmalıdır.' });
      return;
    }

    const targetClassIds = Array.from(
      new Set(
        parsed.data.classIds && parsed.data.classIds.length > 0
          ? parsed.data.classIds
          : [parsed.data.classId]
      )
    );

    const userClient = createSupabaseUserClient(req.accessToken!);
    const { data: ownedClasses } = await userClient
      .from('classes')
      .select('id, name, teacher_id')
      .in('id', targetClassIds);

    const validClasses = (ownedClasses ?? []).filter((c) => c.teacher_id === req.user!.id);
    if (validClasses.length !== targetClassIds.length) {
      res.status(403).json({ error: 'Seçilen sınıflardan biri bulunamadı veya size ait değil.' });
      return;
    }

    const now = new Date().toISOString();
    const publish = Boolean(parsed.data.publishImmediately);
    const durationDays = parsed.data.formattingRules.durationDays || 6;
    const publishedAt = publish ? now : null;
    const deadlineAt = publish
      ? computeTargetDeadlineIso({
          publishedAtIso: now,
          durationDays,
          targetDateIso: parsed.data.formattingRules.targetDateIso,
        })
      : null;
    const status = publish ? 'published' : 'draft';

    const createdAssignments: Assignment[] = [];

    for (const cls of validClasses) {
      const { data: created, error } = await userClient
        .from('assignments')
        .insert({
          class_id: cls.id,
          teacher_id: req.user!.id,
          title: parsed.data.title,
          description: parsed.data.description,
          extra_notes: parsed.data.extraNotes || '',
          writing_type: parsed.data.writingType,
          minimum_words: parsed.data.minimumWords,
          minimum_paragraphs: parsed.data.minimumParagraphs,
          required_methods: parsed.data.requiredMethods,
          formatting_rules: parsed.data.formattingRules,
          rubric: parsed.data.rubric,
          status,
          ranking_visible_to_students: parsed.data.rankingVisibleToStudents ?? true,
          show_student_names_in_ranking: parsed.data.showStudentNamesInRanking ?? true,
          auto_publish_ai_on_deadline: parsed.data.autoPublishAiOnDeadline ?? false,
          published_at: publishedAt,
          deadline_at: deadlineAt,
        })
        .select('*, classes(name)')
        .single();

      if (error || !created) {
        res.status(400).json({ error: error?.message || 'Ödev oluşturulamadı.' });
        return;
      }

      if (publish) {
        await notifyClassStudentsOnPublish(cls.id, created.id, parsed.data.title, durationDays);
      }

      await logActivity(
        req.user!.id,
        publish ? 'assignment_created_and_published' : 'assignment_draft_created',
        'assignment',
        created.id,
        { title: parsed.data.title, classId: cls.id }
      );

      createdAssignments.push(mapAssignmentRow(created as Record<string, unknown>));
    }

    res.status(201).json({
      assignment: createdAssignments[0],
      assignments: createdAssignments,
    });
  } catch (err) {
    sendError(res, err, 'Ödev oluşturulamadı.');
  }
});

router.put('/:id', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = CreateAssignmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz ödev bilgileri.' });
      return;
    }
    if (!validateRubricTotal(parsed.data.rubric)) {
      res.status(400).json({ error: 'Değerlendirme ölçütlerinin puan toplamı tam olarak 100 olmalıdır.' });
      return;
    }

    const userClient = createSupabaseUserClient(req.accessToken!);
    const admin = requireSupabaseAdmin();

    const { data: existing } = await userClient
      .from('assignments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!existing || existing.teacher_id !== req.user!.id) {
      res.status(404).json({ error: 'Ödev bulunamadı.' });
      return;
    }

    let nextDeadlineAt = existing.deadline_at ? String(existing.deadline_at) : null;
    if (existing.status === 'published' && existing.published_at) {
      nextDeadlineAt = computeTargetDeadlineIso({
        publishedAtIso: String(existing.published_at),
        durationDays: parsed.data.formattingRules.durationDays || 6,
        targetDateIso: parsed.data.formattingRules.targetDateIso,
      });
    }

    const { data: updated, error } = await userClient
      .from('assignments')
      .update({
        class_id: parsed.data.classId,
        title: parsed.data.title,
        description: parsed.data.description,
        extra_notes: parsed.data.extraNotes || '',
        writing_type: parsed.data.writingType,
        minimum_words: parsed.data.minimumWords,
        minimum_paragraphs: parsed.data.minimumParagraphs,
        required_methods: parsed.data.requiredMethods,
        formatting_rules: parsed.data.formattingRules,
        rubric: parsed.data.rubric,
        deadline_at: nextDeadlineAt,
        ranking_visible_to_students: parsed.data.rankingVisibleToStudents ?? existing.ranking_visible_to_students,
        show_student_names_in_ranking: parsed.data.showStudentNamesInRanking ?? existing.show_student_names_in_ranking,
        auto_publish_ai_on_deadline: parsed.data.autoPublishAiOnDeadline ?? existing.auto_publish_ai_on_deadline ?? false,
      })
      .eq('id', req.params.id)
      .select('*, classes(name)')
      .single();

    if (error || !updated) {
      res.status(400).json({ error: error?.message || 'Ödev güncellenemedi.' });
      return;
    }

    const { count: subCount } = await admin
      .from('submissions')
      .select('id', { count: 'exact', head: true })
      .eq('assignment_id', req.params.id);

    await logActivity(req.user!.id, 'assignment_updated', 'assignment', req.params.id, {
      existingStatus: existing.status,
      submissionCount: subCount ?? 0,
    });

    res.json({ assignment: mapAssignmentRow(updated as Record<string, unknown>) });
  } catch (err) {
    sendError(res, err, 'Ödev güncellenemedi.');
  }
});

router.post('/:id/publish', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const userClient = createSupabaseUserClient(req.accessToken!);
    const { data: existing } = await userClient
      .from('assignments')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!existing || existing.teacher_id !== req.user!.id) {
      res.status(404).json({ error: 'Ödev bulunamadı.' });
      return;
    }

    const rules = parseJsonValue<FormattingRules>(existing.formatting_rules, {
      requireTitle: true,
      requireIndent: true,
      marginMm: 10,
      durationDays: 6,
    });
    const durationDays = rules.durationDays || 6;
    const now = new Date().toISOString();
    const deadlineAt = computeTargetDeadlineIso({
      publishedAtIso: now,
      durationDays,
      targetDateIso: rules.targetDateIso,
    });

    const { data: updated, error } = await userClient
      .from('assignments')
      .update({
        status: 'published',
        published_at: now,
        deadline_at: deadlineAt,
      })
      .eq('id', req.params.id)
      .select('*, classes(name)')
      .single();

    if (error || !updated) {
      res.status(400).json({ error: error?.message || 'Ödev yayınlanamadı.' });
      return;
    }

    await notifyClassStudentsOnPublish(existing.class_id, existing.id, existing.title, durationDays);
    await logActivity(req.user!.id, 'assignment_published', 'assignment', req.params.id, {
      publishedAt: now,
      deadlineAt,
    });

    res.json({ assignment: mapAssignmentRow(updated as Record<string, unknown>) });
  } catch (err) {
    sendError(res, err, 'Ödev yayınlanamadı.');
  }
});

router.post('/:id/extend-deadline', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const extraDays = Number(req.body?.extraDays || 0);
    if (!Number.isInteger(extraDays) || extraDays < 1 || extraDays > 14) {
      res.status(400).json({ error: 'Ek süre 1 ile 14 gün arasında tam sayı olmalıdır.' });
      return;
    }

    const userClient = createSupabaseUserClient(req.accessToken!);
    const admin = requireSupabaseAdmin();
    const { data: existing } = await userClient
      .from('assignments')
      .select('id, teacher_id, deadline_at')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!existing || existing.teacher_id !== req.user!.id) {
      res.status(404).json({ error: 'Ödev bulunamadı.' });
      return;
    }

    const baseMs = Math.max(Date.now(), existing.deadline_at ? Date.parse(String(existing.deadline_at)) : Date.now());
    const newDeadline = new Date(baseMs + extraDays * 24 * 60 * 60 * 1000).toISOString();

    const { error: updErr } = await userClient
      .from('assignments')
      .update({ deadline_at: newDeadline, status: 'published' })
      .eq('id', req.params.id);

    if (updErr) {
      res.status(400).json({ error: updErr.message });
      return;
    }

    await admin.from('submissions').update({ locked_at: null }).eq('assignment_id', req.params.id);

    await logActivity(req.user!.id, 'assignment_deadline_extended', 'assignment', req.params.id, {
      extraDays,
      newDeadline,
    });

    res.json({ ok: true, deadlineAt: newDeadline });
  } catch (err) {
    sendError(res, err, 'Süre uzatılamadı.');
  }
});

router.post('/:id/status', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const nextStatus = req.body?.status;
    if (!['closed', 'archived', 'published'].includes(nextStatus)) {
      res.status(400).json({ error: 'Geçersiz ödev durumu.' });
      return;
    }
    const userClient = createSupabaseUserClient(req.accessToken!);
    const { data: existing } = await userClient
      .from('assignments')
      .select('id, teacher_id')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!existing || existing.teacher_id !== req.user!.id) {
      res.status(404).json({ error: 'Ödev bulunamadı.' });
      return;
    }

    const { error: updErr } = await userClient
      .from('assignments')
      .update({ status: nextStatus })
      .eq('id', existing.id);

    if (updErr) {
      res.status(400).json({ error: updErr.message });
      return;
    }

    await logActivity(req.user!.id, 'assignment_status_changed', 'assignment', existing.id, { nextStatus });
    res.json({ ok: true, status: nextStatus });
  } catch (err) {
    sendError(res, err, 'Ödev durumu değiştirilemedi.');
  }
});

router.patch('/:id/ranking-settings', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const userClient = createSupabaseUserClient(req.accessToken!);
    const admin = requireSupabaseAdmin();
    const { data: existing } = await userClient
      .from('assignments')
      .select('id, teacher_id, class_id, title')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!existing || existing.teacher_id !== req.user!.id) {
      res.status(404).json({ error: 'Ödev bulunamadı.' });
      return;
    }

    const visible = Boolean(req.body?.rankingVisibleToStudents);
    const showNames = Boolean(req.body?.showStudentNamesInRanking);

    const { error: updErr } = await userClient
      .from('assignments')
      .update({
        ranking_visible_to_students: visible,
        show_student_names_in_ranking: showNames,
      })
      .eq('id', existing.id);

    if (updErr) {
      res.status(400).json({ error: updErr.message });
      return;
    }

    if (visible) {
      const { data: members } = await admin
        .from('class_memberships')
        .select('student_id')
        .eq('class_id', existing.class_id)
        .eq('status', 'active');

      for (const m of members ?? []) {
        await createNotification(
          m.student_id,
          'Sıralama ve Sonuçlar Açıklandı',
          `"${existing.title}" ödevinin sınıf sıralaması öğretmeniniz tarafından yayımlandı.`,
          'results_published',
          '/ogrenci/sonuclarim',
          {
            pushTitle: 'Sınıf Sıralaması Açıklandı',
            pushBody: 'Bir ödevin sonuçları ve sıralaması öğretmeniniz tarafından yayımlandı.',
            category: 'result',
          }
        );
      }
    }

    await logActivity(req.user!.id, 'ranking_visibility_updated', 'assignment', existing.id, {
      visible,
      showNames,
    });
    res.json({ ok: true, rankingVisibleToStudents: visible, showStudentNamesInRanking: showNames });
  } catch (err) {
    sendError(res, err, 'Sıralama ayarları güncellenemedi.');
  }
});

export default router;
