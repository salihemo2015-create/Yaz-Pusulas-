import crypto from 'node:crypto';
import { Router } from 'express';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import {
  createSupabaseUserClient,
  ensureTeacherStudentClassLinks,
  isMissingColumnError,
  logActivity,
  requireSupabaseAdmin,
  SupabaseUnavailableError,
} from '../services/supabaseClient';
import { generateJoinCode } from '../utils/authCrypto';
import { hydrateSubmission } from './submissions';
import { syncStudentTriggeredDeadlines } from '../jobs/evaluationQueue';

const router = Router();

function sendError(res: import('express').Response, err: unknown, fallback = 'İşlem başarısız oldu.') {
  if (err instanceof SupabaseUnavailableError) {
    res.status(503).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: err instanceof Error ? err.message : fallback });
}

router.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userClient = createSupabaseUserClient(req.accessToken!);
    const admin = requireSupabaseAdmin();

    if (req.user!.role === 'teacher' || req.user!.role === 'admin') {
      const { data: classesRows, error } = await userClient
        .from('classes')
        .select('id, name, grade_level, teacher_id, join_code, join_code_active, created_at')
        .eq('teacher_id', req.user!.id)
        .order('created_at', { ascending: false });

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }

      const classIds = (classesRows ?? []).map((c) => c.id);
      const countMap = new Map<string, number>();

      if (classIds.length > 0) {
        const { data: memberships } = await admin
          .from('class_memberships')
          .select('class_id')
          .in('class_id', classIds)
          .eq('status', 'active');

        for (const m of memberships ?? []) {
          countMap.set(m.class_id, (countMap.get(m.class_id) ?? 0) + 1);
        }
      }

      res.json({
        classes: (classesRows ?? []).map((r) => ({
          id: r.id,
          name: r.name,
          gradeLevel: r.grade_level || '',
          teacherId: r.teacher_id,
          joinCode: r.join_code,
          joinCodeActive: Boolean(r.join_code_active),
          studentCount: countMap.get(r.id) ?? 0,
          createdAt: r.created_at,
        })),
      });
      return;
    }

    // Student reads only classes they actively belong to (via RLS)
    const { data: classesRows, error } = await userClient
      .from('classes')
      .select('id, name, grade_level, teacher_id, join_code_active, created_at');

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      classes: (classesRows ?? []).map((r) => ({
        id: r.id,
        name: r.name,
        gradeLevel: r.grade_level || '',
        teacherId: r.teacher_id,
        joinCode: '',
        joinCodeActive: Boolean(r.join_code_active),
        createdAt: r.created_at,
      })),
    });
  } catch (err) {
    sendError(res, err, 'Sınıflar yüklenemedi.');
  }
});

router.post('/', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const gradeLevel = typeof req.body?.gradeLevel === 'string' ? req.body.gradeLevel.trim() : '8. Sınıf';
    if (name.length < 2 || name.length > 60) {
      res.status(400).json({ error: 'Sınıf adı 2 ile 60 karakter arasında olmalıdır.' });
      return;
    }

    const userClient = createSupabaseUserClient(req.accessToken!);
    const admin = requireSupabaseAdmin();
    const joinCode = generateJoinCode();

    const { data: created, error } = await userClient
      .from('classes')
      .insert({
        name,
        grade_level: gradeLevel,
        teacher_id: req.user!.id,
        join_code: joinCode,
        join_code_active: true,
      })
      .select('id, name, grade_level, teacher_id, join_code, join_code_active, created_at')
      .single();

    if (error || !created) {
      res.status(400).json({ error: error?.message || 'Sınıf oluşturulamadı.' });
      return;
    }

    await ensureTeacherStudentClassLinks(admin, req.user!.id);

    const { count: studentCount } = await admin
      .from('class_memberships')
      .select('id', { count: 'exact', head: true })
      .eq('class_id', created.id)
      .eq('status', 'active');

    await logActivity(req.user!.id, 'class_created', 'class', created.id, { name, gradeLevel });
    res.status(201).json({
      classRoom: {
        id: created.id,
        name: created.name,
        gradeLevel: created.grade_level || '',
        teacherId: created.teacher_id,
        joinCode: created.join_code,
        joinCodeActive: Boolean(created.join_code_active),
        studentCount: studentCount ?? 0,
        createdAt: created.created_at,
      },
    });
  } catch (err) {
    sendError(res, err, 'Sınıf oluşturulamadı.');
  }
});

router.post('/:classId/rotate-code', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const userClient = createSupabaseUserClient(req.accessToken!);
    const { data: cls, error: findErr } = await userClient
      .from('classes')
      .select('id, teacher_id')
      .eq('id', req.params.classId)
      .maybeSingle();

    if (findErr || !cls || (cls.teacher_id !== req.user!.id && req.user!.role !== 'admin')) {
      res.status(404).json({ error: 'Sınıf bulunamadı veya yetkiniz yok.' });
      return;
    }

    const newCode = generateJoinCode();
    const { error: updErr } = await userClient
      .from('classes')
      .update({ join_code: newCode, join_code_active: true })
      .eq('id', cls.id);

    if (updErr) {
      res.status(400).json({ error: updErr.message });
      return;
    }

    await logActivity(req.user!.id, 'class_join_code_rotated', 'class', cls.id);
    res.json({ joinCode: newCode, joinCodeActive: true });
  } catch (err) {
    sendError(res, err, 'Davet kodu yenilenemedi.');
  }
});

router.post('/:classId/toggle-code', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const userClient = createSupabaseUserClient(req.accessToken!);
    const { data: cls, error: findErr } = await userClient
      .from('classes')
      .select('id, teacher_id, join_code_active')
      .eq('id', req.params.classId)
      .maybeSingle();

    if (findErr || !cls || (cls.teacher_id !== req.user!.id && req.user!.role !== 'admin')) {
      res.status(404).json({ error: 'Sınıf bulunamadı veya yetkiniz yok.' });
      return;
    }

    const nextActive = !cls.join_code_active;
    const { error: updErr } = await userClient
      .from('classes')
      .update({ join_code_active: nextActive })
      .eq('id', cls.id);

    if (updErr) {
      res.status(400).json({ error: updErr.message });
      return;
    }

    await logActivity(req.user!.id, 'class_join_code_toggled', 'class', cls.id, { active: nextActive });
    res.json({ joinCodeActive: nextActive });
  } catch (err) {
    sendError(res, err, 'Davet kodu durumu güncellenemedi.');
  }
});

router.get('/students', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const classIdFilter = typeof req.query.classId === 'string' ? req.query.classId.trim() : '';

    const { data: classes, error: clsErr } = await admin
      .from('classes')
      .select('id, name, grade_level')
      .eq('teacher_id', req.user!.id);

    if (clsErr) {
      res.status(500).json({ error: clsErr.message });
      return;
    }

    const classMap = new Map((classes ?? []).map((c) => [c.id, c]));
    const classIds = (classes ?? []).map((c) => c.id);

    const targetClassIds = classIdFilter && classIdFilter !== 'unassigned'
      ? classIds.filter((id) => id === classIdFilter)
      : classIds;

    type MembershipProfile = {
      id: string;
      full_name: string;
      email: string;
      grade_level?: string | null;
      student_number?: string | null;
      is_active: boolean;
      created_at: string;
    };

    type RawMembership = {
      class_id: string;
      student_id: string;
      status: string;
      profiles: MembershipProfile | MembershipProfile[] | null;
    };

    let memberships: RawMembership[] = [];
    if (targetClassIds.length > 0 && classIdFilter !== 'unassigned') {
      const memRes = await admin
        .from('class_memberships')
        .select('class_id, student_id, status, profiles(id, full_name, email, grade_level, student_number, is_active, created_at)')
        .in('class_id', targetClassIds);

      if (memRes.error && isMissingColumnError(memRes.error, 'student_number')) {
        const fallbackMemRes = await admin
          .from('class_memberships')
          .select('class_id, student_id, status, profiles(id, full_name, email, grade_level, is_active, created_at)')
          .in('class_id', targetClassIds);
        if (fallbackMemRes.error) {
          res.status(500).json({ error: fallbackMemRes.error.message });
          return;
        }
        memberships = (fallbackMemRes.data ?? []) as RawMembership[];
      } else if (memRes.error) {
        res.status(500).json({ error: memRes.error.message });
        return;
      } else {
        memberships = (memRes.data ?? []) as RawMembership[];
      }
    }

    // Fallback metadata lookup for student_number if column wasn't migrated yet
    const authNumberMap = new Map<string, string>();
    const missingStudentNum = memberships.some((m) => {
      const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
      return p && !p.student_number;
    });

    if (missingStudentNum) {
      const { data: authUsersData } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 }).catch(() => ({ data: { users: [] } }));
      for (const u of authUsersData?.users ?? []) {
        const sn = u.user_metadata?.student_number;
        if (typeof sn === 'string' && sn.trim()) {
          authNumberMap.set(u.id, sn.trim());
        }
      }
    }

    const studentIds = memberships.map((m) => m.student_id);
    const submissionsByStudent = new Map<string, { submittedCount: number; scores: number[] }>();

    if (studentIds.length > 0) {
      const { data: subs } = await admin
        .from('submissions')
        .select('id, student_id, submitted_at, evaluations(ai_score), teacher_feedback(teacher_score)')
        .in('student_id', studentIds);

      for (const s of subs ?? []) {
        const entry = submissionsByStudent.get(s.student_id) ?? { submittedCount: 0, scores: [] };
        if (s.submitted_at) entry.submittedCount++;
        const evalArr = Array.isArray(s.evaluations) ? s.evaluations : s.evaluations ? [s.evaluations] : [];
        const fbObj = Array.isArray(s.teacher_feedback) ? s.teacher_feedback[0] : s.teacher_feedback;
        const score = fbObj?.teacher_score ?? evalArr[0]?.ai_score ?? null;
        if (score !== null && score !== undefined) {
          entry.scores.push(Number(score));
        }
        submissionsByStudent.set(s.student_id, entry);
      }
    }

    const students = memberships
      .map((m) => {
        const prof = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
        const cls = classMap.get(m.class_id);
        if (!prof || !cls) return null;
        const stat = submissionsByStudent.get(prof.id) ?? { submittedCount: 0, scores: [] };
        const avg =
          stat.scores.length > 0
            ? Math.round((stat.scores.reduce((a, b) => a + b, 0) / stat.scores.length) * 10) / 10
            : null;
        const studentNumber = prof.student_number || authNumberMap.get(prof.id) || null;
        return {
          id: prof.id,
          fullName: prof.full_name,
          email: prof.email,
          studentNumber,
          isActive: Boolean(prof.is_active),
          classId: cls.id,
          className: cls.name,
          gradeLevel: cls.grade_level || prof.grade_level || '',
          membershipStatus: m.status,
          totalSubmissions: stat.submittedCount,
          averageScore: avg,
          createdAt: prof.created_at,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .filter((r) => {
        if (!search) return true;
        return (
          r.fullName.toLowerCase().includes(search) ||
          r.email.toLowerCase().includes(search) ||
          (r.studentNumber || '').toLowerCase().includes(search) ||
          r.className.toLowerCase().includes(search)
        );
      })
      .sort((a, b) => a.className.localeCompare(b.className, 'tr') || a.fullName.localeCompare(b.fullName, 'tr'));

    res.json({ students });
  } catch (err) {
    sendError(res, err, 'Öğrenciler listelenemedi.');
  }
});

router.get('/students/:studentId/detail', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    await syncStudentTriggeredDeadlines().catch(() => {});
    const admin = requireSupabaseAdmin();
    const studentId = req.params.studentId;

    const { data: teacherClasses, error: clsErr } = await admin
      .from('classes')
      .select('id, name, grade_level')
      .eq('teacher_id', req.user!.id);

    if (clsErr) {
      res.status(500).json({ error: clsErr.message });
      return;
    }

    const teacherClassIds = (teacherClasses ?? []).map((c) => c.id);
    if (teacherClassIds.length === 0) {
      res.status(404).json({ error: 'Öğretmen sınıfı bulunamadı.' });
      return;
    }

    const { data: memberships } = await admin
      .from('class_memberships')
      .select('class_id, status')
      .eq('student_id', studentId)
      .in('class_id', teacherClassIds);

    if (!memberships || memberships.length === 0) {
      res.status(404).json({ error: 'Öğrenci sınıflarınızda bulunamadı.' });
      return;
    }

    const activeMembership = memberships.find((m) => m.status === 'active') ?? memberships[0];
    const studentClass = (teacherClasses ?? []).find((c) => c.id === activeMembership.class_id);
    const studentClassIds = memberships.map((m) => m.class_id);

    let profileRow: {
      id: string;
      full_name: string;
      email: string;
      grade_level?: string | null;
      student_number?: string | null;
      is_active: boolean;
      created_at: string;
    } | null = null;

    const profRes = await admin
      .from('profiles')
      .select('id, full_name, email, grade_level, student_number, is_active, created_at')
      .eq('id', studentId)
      .maybeSingle();

    if (profRes.error && isMissingColumnError(profRes.error, 'student_number')) {
      const fbProf = await admin
        .from('profiles')
        .select('id, full_name, email, grade_level, is_active, created_at')
        .eq('id', studentId)
        .maybeSingle();
      profileRow = fbProf.data;
    } else {
      profileRow = profRes.data;
    }

    if (!profileRow) {
      res.status(404).json({ error: 'Öğrenci profili bulunamadı.' });
      return;
    }

    let studentNumber = profileRow.student_number || null;
    if (!studentNumber) {
      const authUserRes = await admin.auth.admin.getUserById(studentId).catch(() => null);
      const metaSn = authUserRes?.data?.user?.user_metadata?.student_number;
      if (typeof metaSn === 'string' && metaSn.trim()) {
        studentNumber = metaSn.trim();
      }
    }

    const { data: assignmentRows } = await admin
      .from('assignments')
      .select('id, class_id, title, writing_type, minimum_words, minimum_paragraphs, status, published_at, deadline_at, created_at')
      .in('class_id', studentClassIds)
      .in('status', ['published', 'closed'])
      .order('created_at', { ascending: false });

    const classNameMap = new Map((teacherClasses ?? []).map((c) => [c.id, c.name]));
    const assignments = (assignmentRows ?? []).map((a) => ({
      id: String(a.id),
      classId: String(a.class_id),
      className: classNameMap.get(a.class_id) || '',
      title: String(a.title),
      writingType: a.writing_type,
      minimumWords: Number(a.minimum_words || 250),
      minimumParagraphs: Number(a.minimum_paragraphs || 3),
      status: a.status,
      publishedAt: a.published_at ? String(a.published_at) : null,
      deadlineAt: a.deadline_at ? String(a.deadline_at) : null,
    }));

    const assignmentIds = assignments.map((a) => a.id);
    let submissions: Array<Awaited<ReturnType<typeof hydrateSubmission>> & { assignmentTitle?: string }> = [];

    if (assignmentIds.length > 0) {
      const { data: subRows } = await admin
        .from('submissions')
        .select('*')
        .eq('student_id', studentId)
        .in('assignment_id', assignmentIds)
        .order('updated_at', { ascending: false });

      const titleMap = new Map(assignments.map((a) => [a.id, a.title]));
      submissions = await Promise.all(
        (subRows ?? []).map(async (row) => {
          const hydrated = await hydrateSubmission(row, req.accessToken);
          return {
            ...hydrated,
            assignmentTitle: titleMap.get(String(row.assignment_id)) || '',
          };
        })
      );
    }

    const completedSubs = submissions.filter((s) => Boolean(s.submittedAt));
    const scoredValues = submissions
      .map((s) => s.teacherFeedback?.teacherScore ?? s.evaluation?.aiScore ?? null)
      .filter((v): v is number => v !== null && v !== undefined);
    const averageScore =
      scoredValues.length > 0
        ? Math.round((scoredValues.reduce((acc, v) => acc + v, 0) / scoredValues.length) * 10) / 10
        : null;
    const lastSubmittedAt = completedSubs
      .map((s) => s.submittedAt!)
      .sort()
      .reverse()[0] ?? null;

    res.json({
      student: {
        id: profileRow.id,
        fullName: profileRow.full_name,
        email: profileRow.email,
        studentNumber,
        isActive: Boolean(profileRow.is_active),
        classId: studentClass?.id || activeMembership.class_id,
        className: studentClass?.name || '',
        gradeLevel: studentClass?.grade_level || profileRow.grade_level || '',
        createdAt: profileRow.created_at,
        stats: {
          totalAssigned: assignments.length,
          completedCount: completedSubs.length,
          evaluatedCount: scoredValues.length,
          averageScore,
          lastSubmittedAt,
        },
      },
      assignments,
      submissions,
    });
  } catch (err) {
    sendError(res, err, 'Öğrenci ayrıntıları yüklenemedi.');
  }
});

router.post('/students/:studentId/assign-class', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const targetClassId = typeof req.body?.classId === 'string' ? req.body.classId.trim() : '';
    if (!targetClassId) {
      res.status(400).json({ error: 'Hedef sınıf seçilmelidir.' });
      return;
    }

    const { data: targetClass, error: clsErr } = await admin
      .from('classes')
      .select('id, name, grade_level, teacher_id')
      .eq('id', targetClassId)
      .maybeSingle();

    if (clsErr || !targetClass || (targetClass.teacher_id !== req.user!.id && req.user!.role !== 'admin')) {
      res.status(404).json({ error: 'Hedef sınıf bulunamadı veya size ait değil.' });
      return;
    }

    const { data: studentProfile } = await admin
      .from('profiles')
      .select('id, role')
      .eq('id', req.params.studentId)
      .eq('role', 'student')
      .maybeSingle();

    if (!studentProfile) {
      res.status(404).json({ error: 'Öğrenci bulunamadı.' });
      return;
    }

    await admin.from('class_memberships').delete().eq('student_id', studentProfile.id);

    const { error: insErr } = await admin.from('class_memberships').insert({
      class_id: targetClass.id,
      student_id: studentProfile.id,
      status: 'active',
    });

    if (insErr) {
      res.status(400).json({ error: insErr.message });
      return;
    }

    await admin
      .from('profiles')
      .update({ grade_level: targetClass.name })
      .eq('id', studentProfile.id);

    await logActivity(req.user!.id, 'student_class_changed', 'profile', studentProfile.id, {
      classId: targetClass.id,
      className: targetClass.name,
    });

    res.json({ ok: true, classId: targetClass.id, className: targetClass.name });
  } catch (err) {
    sendError(res, err, 'Öğrencinin sınıfı güncellenemedi.');
  }
});

router.patch('/students/:studentId/status', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const isActive = Boolean(req.body?.isActive);

    const { data: memberships, error: memErr } = await admin
      .from('class_memberships')
      .select('id, classes!inner(teacher_id)')
      .eq('student_id', req.params.studentId)
      .eq('classes.teacher_id', req.user!.id)
      .limit(1);

    if (memErr || !memberships || memberships.length === 0) {
      res.status(404).json({ error: 'Öğrenci sınıfınızda bulunamadı.' });
      return;
    }

    const { error: updErr } = await admin
      .from('profiles')
      .update({ is_active: isActive })
      .eq('id', req.params.studentId);

    if (updErr) {
      res.status(400).json({ error: updErr.message });
      return;
    }

    await logActivity(req.user!.id, 'student_status_changed', 'profile', req.params.studentId, { isActive });
    res.json({ ok: true, isActive });
  } catch (err) {
    sendError(res, err, 'Öğrenci durumu güncellenemedi.');
  }
});

router.post('/:classId/import-csv', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const csvText: string = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
    if (!csvText.trim()) {
      res.status(400).json({ error: 'CSV içeriği boş olamaz.' });
      return;
    }

    const { data: cls, error: clsErr } = await admin
      .from('classes')
      .select('id, teacher_id, grade_level')
      .eq('id', req.params.classId)
      .maybeSingle();

    if (clsErr || !cls || cls.teacher_id !== req.user!.id) {
      res.status(404).json({ error: 'Sınıf bulunamadı.' });
      return;
    }

    const lines: string[] = csvText
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((l: string) => l.trim())
      .filter(Boolean);

    let imported = 0;
    let skipped = 0;
    const activationTokens: Array<{ fullName: string; email: string; resetToken: string }> = [];
    const baseUrl =
      process.env.APP_URL?.trim().replace(/\/+$/, '') || `${req.protocol}://${req.get('host')}`;

    for (let i = 0; i < lines.length; i++) {
      const cols: string[] = lines[i].split(/[,;]/).map((c: string) => c.trim().replace(/^"|"$/g, ''));
      if (cols.length < 2) {
        skipped++;
        continue;
      }
      const [fullName, rawEmail] = cols;
      const email = rawEmail.toLowerCase();
      if (i === 0 && (email === 'email' || email === 'e-posta' || email === 'eposta')) {
        continue;
      }
      if (!email.includes('@') || fullName.length < 2) {
        skipped++;
        continue;
      }

      const { data: existing } = await admin
        .from('profiles')
        .select('id')
        .eq('email', email)
        .maybeSingle();

      if (existing) {
        skipped++;
        continue;
      }

      const tempPassword = crypto.randomBytes(24).toString('base64url');
      const { data: createdAuth, error: authErr } = await admin.auth.admin.createUser({
        email,
        password: tempPassword,
        email_confirm: true,
        user_metadata: { full_name: fullName, role: 'student' },
      });

      if (authErr || !createdAuth.user) {
        skipped++;
        continue;
      }

      const studentId = createdAuth.user.id;
      const { error: profErr } = await admin.from('profiles').insert({
        id: studentId,
        full_name: fullName,
        email,
        grade_level: cls.grade_level,
        role: 'student',
        is_active: true,
      });

      if (profErr) {
        await admin.auth.admin.deleteUser(studentId);
        skipped++;
        continue;
      }

      const { error: memErr } = await admin.from('class_memberships').insert({
        class_id: cls.id,
        student_id: studentId,
        status: 'active',
      });

      if (memErr) {
        await admin.from('profiles').delete().eq('id', studentId);
        await admin.auth.admin.deleteUser(studentId);
        skipped++;
        continue;
      }

      const { data: linkData } = await admin.auth.admin.generateLink({
        type: 'recovery',
        email,
        options: { redirectTo: `${baseUrl}/sifre-sifirla` },
      });

      activationTokens.push({
        fullName,
        email,
        resetToken: linkData?.properties?.action_link || 'Parolamı Unuttum ekranından sıfırlama bağlantısı alınabilir',
      });
      imported++;
    }

    await logActivity(req.user!.id, 'students_csv_imported', 'class', cls.id, { imported, skipped });
    res.json({ imported, skipped, activationTokens });
  } catch (err) {
    sendError(res, err, 'CSV içe aktarma başarısız oldu.');
  }
});

export default router;
