import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';

import {
  checkSystemHealth,
  createSupabaseUserClient,
  isSupabaseConfigured,
  requireSupabaseAdmin,
  requireSupabaseAnon,
  resetSupabaseClientCache,
  SupabaseUnavailableError,
} from './services/supabaseClient';
import {
  getSignedFileUrl,
  readPrivateFileBuffer,
  storePrivateSubmissionFile,
} from './services/storage';
import { processEvaluationQueue, syncStudentTriggeredDeadlines } from './jobs/evaluationQueue';
import { safeCompareSecret } from './utils/authCrypto';
import { setAiDataProcessingOverride } from './ai/geminiService';

import authRoutes from './routes/auth';
import classRoutes from './routes/classes';
import assignmentRoutes from './routes/assignments';
import submissionRoutes, { filesRouter } from './routes/submissions';
import evaluationRoutes from './routes/evaluations';
import reportRoutes from './routes/reports';
import notificationRoutes from './routes/notifications';
import systemRoutes from './routes/system';
import demoRoutes from './routes/demo';

function buildTestApp() {
  const app = express();
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/classes', classRoutes);
  app.use('/api/assignments', assignmentRoutes);
  app.use('/api/submissions', submissionRoutes);
  app.use('/api/files', filesRouter);
  app.use('/api/evaluations', evaluationRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/system', systemRoutes);
  app.use('/api/demo', demoRoutes);
  return app;
}

async function withServer(fn: (baseUrl: string) => Promise<void>) {
  const app = buildTestApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function saveAndClearSupabaseEnv() {
  const saved = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    TEACHER_BOOTSTRAP_SECRET: process.env.TEACHER_BOOTSTRAP_SECRET,
    INITIAL_TEACHER_EMAIL: process.env.INITIAL_TEACHER_EMAIL,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL,
    AI_DATA_PROCESSING_APPROVED: process.env.AI_DATA_PROCESSING_APPROVED,
  };
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_ANON_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.TEACHER_BOOTSTRAP_SECRET;
  delete process.env.INITIAL_TEACHER_EMAIL;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_MODEL;
  delete process.env.AI_DATA_PROCESSING_APPROVED;
  setAiDataProcessingOverride(null);
  resetSupabaseClientCache();
  return () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v !== undefined) process.env[k] = v;
      else delete process.env[k];
    }
    setAiDataProcessingOverride(null);
    resetSupabaseClientCache();
  };
}

test('Supabase unconfigured: services throw 503 SupabaseUnavailableError without SQLite or local disk fallback', async () => {
  const restore = saveAndClearSupabaseEnv();
  try {
    assert.equal(isSupabaseConfigured(), false);
    assert.throws(() => requireSupabaseAdmin(), SupabaseUnavailableError);
    assert.throws(() => requireSupabaseAnon(), SupabaseUnavailableError);

    const health = await checkSystemHealth();
    assert.equal(health.configured, false);
    assert.equal(health.postgresOk, false);
    assert.equal(health.supabaseAuthOk, false);
    assert.equal(health.supabaseStorageOk, false);
    assert.equal(health.queueStatus.ready, false);

    await assert.rejects(
      () =>
        storePrivateSubmissionFile({
          studentId: 'student-1',
          submissionId: 'sub-1',
          pageNumber: 1,
          cleanBuffer: Buffer.from([0xff, 0xd8, 0xff]),
          mimeType: 'image/jpeg',
        }),
      SupabaseUnavailableError
    );

    await assert.rejects(
      () => getSignedFileUrl({ fileId: 'file-1', filePath: 'student-1/sub-1/page1.jpg' }),
      SupabaseUnavailableError
    );
    await assert.rejects(() => readPrivateFileBuffer('student-1/sub-1/page1.jpg'), SupabaseUnavailableError);
  } finally {
    restore();
  }
});

test('Supabase unconfigured: API routes return 503 and /api/system/status reports 8 distinct checks accurately', async () => {
  const restore = saveAndClearSupabaseEnv();
  try {
    await withServer(async (baseUrl) => {
      const statusRes = await fetch(`${baseUrl}/api/system/status`);
      assert.equal(statusRes.status, 200);
      const statusJson = (await statusRes.json()) as Record<string, unknown>;
      assert.equal(statusJson.dataSource, 'unconfigured');
      assert.equal(statusJson.supabaseConfigured, false);
      assert.equal(statusJson.supabaseAuthOk, false);
      assert.equal(statusJson.postgresOk, false);
      assert.equal(statusJson.supabaseStorageOk, false);
      assert.equal(statusJson.bootstrapSecretConfigured, false);
      assert.equal(statusJson.geminiModel, 'gemini-3.8-flash');
      assert.equal(statusJson.geminiModelValid, true);
      assert.equal(statusJson.aiDataProcessingApproved, false);
      assert.ok(Array.isArray(statusJson.missingEnvVars));
      assert.ok((statusJson.missingEnvVars as string[]).includes('INITIAL_TEACHER_EMAIL'));
      assert.ok((statusJson.missingEnvVars as string[]).includes('GEMINI_MODEL'));
      assert.ok(statusJson.queueStatus && typeof statusJson.queueStatus === 'object');
      assert.equal((statusJson.queueStatus as { ready: boolean }).ready, false);

      const meRes = await fetch(`${baseUrl}/api/auth/me`);
      assert.equal(meRes.status, 200);
      const meJson = (await meRes.json()) as { authenticated: boolean; supabaseConfigured: boolean };
      assert.equal(meJson.authenticated, false);
      assert.equal(meJson.supabaseConfigured, false);

      const sqlRes = await fetch(`${baseUrl}/api/system/schema-sql`);
      assert.equal(sqlRes.status, 200);
      const sqlText = await sqlRes.text();
      assert.match(sqlText, /CREATE TABLE/i);
      assert.match(sqlText, /NOTIFY pgrst/i);

      const demoRes = await fetch(`${baseUrl}/api/demo/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ writingType: 'dusunce', essayTitle: 'Test', essayBody: 'Kısa' }),
      });
      assert.equal(demoRes.status, 400);

      const failClosedEndpoints: Array<{ method: string; path: string; body?: unknown }> = [
        {
          method: 'POST',
          path: '/api/auth/bootstrap-teacher',
          body: {
            fullName: 'Test Öğretmen',
            email: 'teacher@example.com',
            password: 'Password123!',
            className: '6-A',
            gradeLevel: '6. Sınıf',
            bootstrapSecret: 'secret',
          },
        },
        {
          method: 'POST',
          path: '/api/auth/teacher-login',
          body: { email: 'ahmethoca@gmail.com', password: 'Password123!' },
        },
        {
          method: 'POST',
          path: '/api/auth/register',
          body: {
            fullName: 'Test Öğrenci',
            email: 'student@example.com',
            password: 'Password123!',
            studentNumber: '101',
            gradeLevel: '8-A',
            joinCode: 'ABC123',
          },
        },
        {
          method: 'POST',
          path: '/api/auth/login',
          body: { email: 'user@example.com', password: 'Password123!' },
        },
        { method: 'GET', path: '/api/classes' },
        { method: 'GET', path: '/api/assignments' },
        { method: 'GET', path: '/api/submissions/mine' },
        { method: 'GET', path: '/api/reports/teacher/dashboard' },
        { method: 'GET', path: '/api/reports/current-table' },
        { method: 'GET', path: '/api/reports/current-table/pdf' },
        { method: 'GET', path: '/api/notifications' },
        { method: 'POST', path: '/api/evaluations/jobs/job-1/retry' },
      ];

      for (const ep of failClosedEndpoints) {
        const res = await fetch(`${baseUrl}${ep.path}`, {
          method: ep.method,
          headers: ep.body ? { 'Content-Type': 'application/json' } : undefined,
          body: ep.body ? JSON.stringify(ep.body) : undefined,
        });
        assert.equal(res.status, 503, `Expected 503 for ${ep.method} ${ep.path}, got ${res.status}`);
      }
    });
  } finally {
    restore();
  }
});

test('Teacher bootstrap, reset-password, and user wipe stay closed (403) without secrets', async () => {
  const restore = saveAndClearSupabaseEnv();
  try {
    process.env.SUPABASE_URL = 'https://example-project.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'dummy-anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'dummy-service-role-key';
    delete process.env.TEACHER_BOOTSTRAP_SECRET;
    resetSupabaseClientCache();

    assert.equal(safeCompareSecret('abc', 'abc'), true);
    assert.equal(safeCompareSecret('abc', 'abd'), false);
    assert.equal(safeCompareSecret('abc', 'abcd'), false);

    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/auth/bootstrap-teacher`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Test Öğretmen',
          email: 'teacher@example.com',
          password: 'Password123!',
          className: '7-A',
          gradeLevel: '7. Sınıf',
          bootstrapSecret: 'anything',
        }),
      });
      assert.equal(res.status, 403);
      const body = (await res.json()) as { error: string };
      assert.match(body.error, /TEACHER_BOOTSTRAP_SECRET/);

      const resetPwRes = await fetch(`${baseUrl}/api/auth/teacher-reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'ahmethoca@gmail.com',
          bootstrapSecret: 'anything',
          newPassword: 'NewPassword123!',
        }),
      });
      assert.equal(resetPwRes.status, 403);

      const resetUsersRes = await fetch(`${baseUrl}/api/auth/reset-users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bootstrapSecret: 'anything' }),
      });
      assert.equal(resetUsersRes.status, 403);
    });
  } finally {
    restore();
  }
});

test('processEvaluationQueue and syncStudentTriggeredDeadlines are safe no-ops when Supabase is unconfigured', async () => {
  const restore = saveAndClearSupabaseEnv();
  try {
    await assert.doesNotReject(() => processEvaluationQueue());
    await assert.doesNotReject(() => syncStudentTriggeredDeadlines(true));
  } finally {
    restore();
  }
});

const hasLiveSupabase = Boolean(
  process.env.SUPABASE_URL?.trim() &&
    process.env.SUPABASE_ANON_KEY?.trim() &&
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
);

test(
  'Live Supabase integration: Health, Auth, RLS, Private Storage & Persistent Queue',
  { skip: !hasLiveSupabase },
  async (t) => {
    const health = await checkSystemHealth();
    assert.equal(health.configured, true);
    if (!health.postgresOk || !health.queueStatus.ready) {
      t.skip(`Supabase schema migration has not been run yet (${health.postgresDetail})`);
      return;
    }
    assert.equal(health.postgresOk, true);
    assert.equal(health.supabaseAuthOk, true);
    assert.equal(health.supabaseStorageOk, true);
    assert.equal(health.queueStatus.ready, true);

    const admin = requireSupabaseAdmin();
    const anon = requireSupabaseAnon();
    const unique = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const teacherEmail = `teacher-${unique}@yazipusulasi.test`;
    const student1Email = `student1-${unique}@yazipusulasi.test`;
    const student2Email = `student2-${unique}@yazipusulasi.test`;
    const password = 'TestPassword123!';

    const { data: tUser } = await admin.auth.admin.createUser({
      email: teacherEmail,
      password,
      email_confirm: true,
    });
    const { data: s1User } = await admin.auth.admin.createUser({
      email: student1Email,
      password,
      email_confirm: true,
    });
    const { data: s2User } = await admin.auth.admin.createUser({
      email: student2Email,
      password,
      email_confirm: true,
    });

    assert.ok(tUser.user && s1User.user && s2User.user);
    const teacherId = tUser.user.id;
    const s1Id = s1User.user.id;
    const s2Id = s2User.user.id;

    try {
      await admin.from('profiles').insert([
        { id: teacherId, full_name: 'Test Öğretmen', email: teacherEmail, grade_level: '7. Sınıf', role: 'teacher' },
        { id: s1Id, full_name: 'Öğrenci Bir', email: student1Email, grade_level: '7. Sınıf', role: 'student' },
        { id: s2Id, full_name: 'Öğrenci İki', email: student2Email, grade_level: '7. Sınıf', role: 'student' },
      ]);

      const { data: s1SignIn } = await anon.auth.signInWithPassword({ email: student1Email, password });
      assert.ok(s1SignIn.session);
      const s1Client = createSupabaseUserClient(s1SignIn.session.access_token);

      // Verify student role immutability trigger via RLS user client
      const { error: roleEscErr } = await s1Client
        .from('profiles')
        .update({ role: 'teacher' })
        .eq('id', s1Id);
      assert.ok(roleEscErr, 'Student must not be able to elevate own role');

      // Verify student cannot see another student's profile
      const { data: otherProfiles } = await s1Client.from('profiles').select('id').eq('id', s2Id);
      assert.equal(otherProfiles?.length ?? 0, 0);
    } finally {
      await admin.from('profiles').delete().in('id', [teacherId, s1Id, s2Id]);
      await admin.auth.admin.deleteUser(teacherId);
      await admin.auth.admin.deleteUser(s1Id);
      await admin.auth.admin.deleteUser(s2Id);
    }
  }
);
