import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AiChatRequestSchema,
  AiEvaluationSchema,
  ALLOWED_CLASS_NAMES,
  buildCurrentTableReportRows,
  buildRankings,
  buildWeeklyPodium,
  calculateDeadlineIso,
  canUserAccessAssignment,
  ChangePasswordSchema,
  computeTargetDeadlineIso,
  countParagraphsOrStanzas,
  countTurkishWords,
  DEFAULT_RUBRICS,
  DEFAULT_TYPE_CRITERIA,
  DemoEvaluateSchema,
  EmergencyReasonSchema,
  FIXED_GRADE_LEVEL,
  ForgotPasswordOtpSchema,
  getScoreBand,
  isPastDeadline,
  isSubmissionResultVisibleToStudent,
  normalizeFixedClassName,
  PushSubscriptionSchema,
  RegisterStudentSchema,
  sanitizePushPayload,
  shouldAutoCloseAssignment,
  TeacherAnnouncementSchema,
  TeacherLoginSchema,
  TeacherResetPasswordSchema,
  UserPreferencesSchema,
  validateRubricTotal,
  validateSubmissionRules,
  VerifyOtpResetPasswordSchema,
} from './validation';

function makeTurkishWords(count: number): string {
  const words = ['okumak', 'düşünce', 'öğrenci', 'kitaplık', 'çağdaş', 'özgürlük', 'gelişim', 'bilgi', 'yazı', 'kültür'];
  const result: string[] = [];
  for (let i = 0; i < count; i++) {
    result.push(words[i % words.length]);
  }
  return result.join(' ');
}

test('Unicode Turkish word counting distinguishes 249 vs 250 words accurately', () => {
  const text249 = makeTurkishWords(249);
  const text250 = makeTurkishWords(250);
  assert.equal(countTurkishWords(text249), 249);
  assert.equal(countTurkishWords(text250), 250);
  assert.equal(countTurkishWords("Türkiye'nin çağdaş eğitim sistemi 2026'da gelişiyor."), 6);
});

test('249 words fails validation while 250 words passes with title and 3 paragraphs', () => {
  const p1 = makeTurkishWords(80);
  const p2 = makeTurkishWords(80);
  const p3 = makeTurkishWords(89);
  const body249 = `${p1}\n${p2}\n${p3}`;

  const failRes = validateSubmissionRules({
    title: 'Okumanın Önemi',
    plainText: body249,
    writingType: 'dusunce',
    minimumWords: 250,
    minimumParagraphs: 3,
    formattingRules: { requireTitle: true, requireIndent: true, marginMm: 10, durationDays: 6 },
    hasIndentInEditor: true,
  });

  assert.equal(failRes.eligible, false);
  assert.equal(failRes.wordCount, 249);
  assert.equal(failRes.missingWords, 1);
  assert.equal(failRes.suggestedStatus, 'Invalid Word Count');

  const body250 = `${p1}\n${p2}\n${makeTurkishWords(90)}`;
  const passRes = validateSubmissionRules({
    title: 'Okumanın Önemi',
    plainText: body250,
    writingType: 'dusunce',
    minimumWords: 250,
    minimumParagraphs: 3,
    formattingRules: { requireTitle: true, requireIndent: true, marginMm: 10, durationDays: 6 },
    hasIndentInEditor: true,
  });

  assert.equal(passRes.eligible, true);
  assert.equal(passRes.wordCount, 250);
  assert.equal(passRes.missingWords, 0);
  assert.equal(passRes.suggestedStatus, 'Eligible');
});

test('Missing title and fewer than 3 paragraphs or stanzas are caught', () => {
  const body = `${makeTurkishWords(130)}\n${makeTurkishWords(130)}`;
  const resNoTitle = validateSubmissionRules({
    title: '   ',
    plainText: body,
    writingType: 'dusunce',
    minimumWords: 250,
    minimumParagraphs: 3,
    formattingRules: { requireTitle: true, requireIndent: true, marginMm: 10, durationDays: 6 },
    hasIndentInEditor: true,
  });
  assert.equal(resNoTitle.eligible, false);
  assert.equal(resNoTitle.hasTitle, false);
  assert.equal(resNoTitle.paragraphCount, 2);
  assert.equal(resNoTitle.suggestedStatus, 'Formatting Review');

  const poemTwoStanzas = `${makeTurkishWords(130)}\n\n${makeTurkishWords(130)}`;
  assert.equal(countParagraphsOrStanzas(poemTwoStanzas, 'siir'), 2);
});

test('Six-day deadline is calculated accurately in UTC and enforced', () => {
  const published = '2026-11-24T09:00:00.000Z';
  const deadline = calculateDeadlineIso(published, 6);
  assert.equal(deadline, '2026-11-30T09:00:00.000Z');

  assert.equal(isPastDeadline(deadline, null, Date.parse('2026-11-30T08:59:59.000Z')), false);
  assert.equal(isPastDeadline(deadline, null, Date.parse('2026-11-30T09:00:01.000Z')), true);
  // Reopened window overrides expired assignment deadline
  assert.equal(
    isPastDeadline(deadline, '2026-12-01T12:00:00.000Z', Date.parse('2026-12-01T10:00:00.000Z')),
    false
  );
});

test('Role and class isolation rules deny cross-class access', () => {
  const assignment = { teacherId: 't1', classId: 'c1', status: 'published' as const };
  assert.equal(canUserAccessAssignment('student', 's1', ['c1'], assignment), true);
  assert.equal(canUserAccessAssignment('student', 's2', ['c2'], assignment), false);
  assert.equal(canUserAccessAssignment('teacher', 't2', [], assignment), false);
  assert.equal(canUserAccessAssignment('teacher', 't1', [], assignment), true);
});

test('Default rubrics sum to 100 and rubric validator rejects invalid totals', () => {
  assert.equal(validateRubricTotal(DEFAULT_RUBRICS.dusunce), true);
  assert.equal(validateRubricTotal(DEFAULT_RUBRICS.hikaye), true);
  assert.equal(validateRubricTotal(DEFAULT_RUBRICS.siir), true);
  assert.equal(validateRubricTotal([{ key: 'k', name: 'Test', maxScore: 90, description: '' }]), false);
});

test('AI JSON schema validates structured evaluation and rejects invalid payloads', () => {
  const valid = {
    eligible: true,
    totalScore: 88,
    confidence: 0.91,
    criteria: [
      {
        name: 'Konuya uygunluk',
        score: 18,
        maxScore: 20,
        reason: 'Konu baştan sona tutarlı işlenmiş.',
        evidence: 'Kitap okumak zihnimizi tazeleyen en güçlü araçtır.',
      },
    ],
    thinkingMethods: [
      {
        name: 'Tanımlama',
        found: true,
        quality: 'good',
        evidence: 'Okumak, insanın başka dünyalara açılan penceresidir.',
        explanation: 'Okuma kavramı açıklanmış.',
      },
    ],
    strengths: ['Akıcı anlatım'],
    improvements: ['Sayısal veri eklenebilir'],
    overallFeedback: 'Başarılı bir çalışma.',
  };

  assert.equal(AiEvaluationSchema.safeParse(valid).success, true);
  assert.equal(AiEvaluationSchema.safeParse({ ...valid, totalScore: 150 }).success, false);
});

test('Competition ranking gives identical rank to tied scores and masks names when hidden', () => {
  const ranked = buildRankings(
    [
      {
        submissionId: '1',
        studentId: 's1',
        studentName: 'Ayşe Yılmaz',
        title: 'Birinci',
        wordCount: 300,
        aiScore: 90,
        teacherScore: 95,
        approved: true,
        published: true,
      },
      {
        submissionId: '2',
        studentId: 's2',
        studentName: 'Mehmet Demir',
        title: 'İkinci',
        wordCount: 280,
        aiScore: 88,
        teacherScore: null,
        approved: true,
        published: true,
      },
      {
        submissionId: '3',
        studentId: 's3',
        studentName: 'Zeynep Kaya',
        title: 'Üçüncü',
        wordCount: 290,
        aiScore: 88,
        teacherScore: 88,
        approved: true,
        published: true,
      },
      {
        submissionId: '4',
        studentId: 's4',
        studentName: 'Can Öztürk',
        title: 'Dördüncü',
        wordCount: 260,
        aiScore: 80,
        teacherScore: null,
        approved: true,
        published: true,
      },
    ],
    { showStudentNames: false, currentUserId: 's3' }
  );

  assert.deepEqual(
    ranked.map((r) => r.rank),
    [1, 2, 2, 4]
  );
  assert.equal(ranked[0].displayName, 'Öğrenci #1');
  assert.equal(ranked[1].displayName, 'Öğrenci #2');
  assert.equal(ranked[2].displayName, 'Zeynep Kaya'); // current user always sees own name
});

test('Student registration enforces fixed 6-A, 6-B, 6-C classes and 2-field teacher login rules', () => {
  assert.deepEqual([...ALLOWED_CLASS_NAMES], ['6-A', '6-B', '6-C']);
  assert.equal(FIXED_GRADE_LEVEL, '6. Sınıf');
  assert.equal(normalizeFixedClassName('6a'), '6-A');
  assert.equal(normalizeFixedClassName('8-A'), null);

  for (const cls of ALLOWED_CLASS_NAMES) {
    assert.equal(
      RegisterStudentSchema.safeParse({
        fullName: 'Elif Yılmaz',
        email: 'elif@gmail.com',
        password: 'Password123!',
        studentNumber: '412',
        gradeLevel: cls,
      }).success,
      true
    );
  }

  // Disallow classes outside 6-A, 6-B, 6-C
  for (const badClass of ['8-A', '7-B', '5-A', '6-D', 'custom']) {
    assert.equal(
      RegisterStudentSchema.safeParse({
        fullName: 'Elif Yılmaz',
        email: 'elif@gmail.com',
        password: 'Password123!',
        studentNumber: '412',
        gradeLevel: badClass,
      }).success,
      false
    );
  }

  // Missing studentNumber fails
  assert.equal(
    RegisterStudentSchema.safeParse({
      fullName: 'Elif Yılmaz',
      email: 'elif@gmail.com',
      password: 'Password123!',
      studentNumber: '',
      gradeLevel: '6-A',
    }).success,
    false
  );

  // Ahmet Hoca 2-field login requires only email and >=8 char password
  assert.equal(
    TeacherLoginSchema.safeParse({
      email: 'ahmethoca@gmail.com',
      password: 'TeacherPassword123!',
    }).success,
    true
  );
  assert.equal(
    TeacherLoginSchema.safeParse({
      email: 'ahmethoca@gmail.com',
      password: '123',
    }).success,
    false
  );

  // Security password renewal & authenticated password change
  assert.equal(
    TeacherResetPasswordSchema.safeParse({
      email: 'ahmethoca@gmail.com',
      bootstrapSecret: 'my-secret',
      newPassword: 'NewPassword123!',
    }).success,
    true
  );
  assert.equal(
    ChangePasswordSchema.safeParse({
      currentPassword: 'OldPassword123!',
      newPassword: 'NewPassword123!',
    }).success,
    true
  );

  // Demo evaluate schema requires >= 30 chars body
  assert.equal(
    DemoEvaluateSchema.safeParse({
      writingType: 'dusunce',
      essayTitle: 'Okuma Kültürü',
      essayBody: 'Kısa metin.',
    }).success,
    false
  );
  assert.equal(
    DemoEvaluateSchema.safeParse({
      writingType: 'dusunce',
      essayTitle: 'Okuma Kültürü',
      essayBody: 'Kitap okumak, insanın kelime dağarcığını ve düşünme ufkunu genişleten en güçlü alışkanlıktır.',
    }).success,
    true
  );
});

test('getScoreBand categorizes 0-50 Kötü, 50-70 Orta, 70-100 İyi accurately', () => {
  assert.equal(getScoreBand(0).label, 'Kötü');
  assert.equal(getScoreBand(49).label, 'Kötü');
  assert.equal(getScoreBand(50).label, 'Orta');
  assert.equal(getScoreBand(69).label, 'Orta');
  assert.equal(getScoreBand(70).label, 'İyi');
  assert.equal(getScoreBand(100).label, 'İyi');
});

test('Default rubrics allocate 20 points to Başlık and buildWeeklyPodium groups 1st/2nd/3rd including ties', () => {
  assert.equal(DEFAULT_RUBRICS.dusunce[0].maxScore, 20);
  assert.equal(DEFAULT_RUBRICS.hikaye[0].maxScore, 20);
  assert.equal(DEFAULT_RUBRICS.siir[0].maxScore, 20);

  const ranked = buildRankings(
    [
      { submissionId: '1', studentId: 's1', studentName: 'Ali', title: 'Birinci', wordCount: 260, aiScore: 95, teacherScore: 95, approved: true, published: true },
      { submissionId: '2', studentId: 's2', studentName: 'Ayşe', title: 'İkinci A', wordCount: 260, aiScore: 88, teacherScore: 88, approved: true, published: true },
      { submissionId: '3', studentId: 's3', studentName: 'Can', title: 'İkinci B', wordCount: 260, aiScore: 88, teacherScore: 88, approved: true, published: true },
      { submissionId: '4', studentId: 's4', studentName: 'Ece', title: 'Dördüncü', wordCount: 260, aiScore: 76, teacherScore: 76, approved: true, published: true },
    ],
    { showStudentNames: true }
  );

  const podium = buildWeeklyPodium(ranked);
  assert.equal(podium.firsts.length, 1);
  assert.equal(podium.seconds.length, 2);
  assert.equal(podium.thirds.length, 0); // standard competition ranking skips 3rd when two tie for 2nd
});

test('AiChatRequestSchema and DemoEvaluateSchema validate poem typeCriteria', () => {
  assert.equal(
    AiChatRequestSchema.safeParse({
      messages: [{ role: 'user', text: "Şiirim için 11'li hece ölçüsü örneği verir misin?" }],
      writingType: 'siir',
      typeCriteria: DEFAULT_TYPE_CRITERIA.siir,
    }).success,
    true
  );

  assert.equal(
    AiChatRequestSchema.safeParse({
      messages: [],
    }).success,
    false
  );

  assert.equal(
    DemoEvaluateSchema.safeParse({
      writingType: 'siir',
      essayTitle: 'Zaman ve Kelimeler',
      essayBody: 'Sessiz bir defterin beyaz yüzünde\nBirikir usulca günlerin izi',
      typeCriteria: {
        stanzaCount: 3,
        rhymeScheme: 'Çapraz (abab)',
        syllableMeter: "11'li hece ölçüsü",
      },
      paperLayoutNote: 'Kâğıt düzeni dağınık',
    }).success,
    true
  );
});

test('computeTargetDeadlineIso and shouldAutoCloseAssignment enforce target date and remaining-time buffer', () => {
  const published = '2026-11-20T09:00:00.000Z';
  const fromDate = computeTargetDeadlineIso({
    publishedAtIso: published,
    durationDays: 6,
    targetDateIso: '2026-11-28',
  });
  assert.equal(fromDate, '2026-11-28T20:59:00.000Z'); // 23:59 Istanbul = 20:59 UTC

  const fallbackDays = computeTargetDeadlineIso({
    publishedAtIso: published,
    durationDays: 4,
  });
  assert.equal(fallbackDays, '2026-11-24T09:00:00.000Z');

  // 30 minutes buffer: 31 minutes remaining -> stays open; 29 minutes remaining -> closes automatically
  const deadline = '2026-11-28T20:59:00.000Z';
  const thirtyOneMinBefore = Date.parse(deadline) - 31 * 60_000;
  const thirtyMinBefore = Date.parse(deadline) - 30 * 60_000;
  const closedDraftCheck = shouldAutoCloseAssignment({
    status: 'closed',
    deadlineAt: deadline,
    closeBeforeMinutes: 30,
    nowMs: thirtyMinBefore,
  });
  assert.equal(closedDraftCheck.shouldClose, false);

  assert.equal(
    shouldAutoCloseAssignment({
      status: 'published',
      deadlineAt: deadline,
      closeBeforeMinutes: 30,
      nowMs: thirtyOneMinBefore,
    }).shouldClose,
    false
  );
  assert.equal(
    shouldAutoCloseAssignment({
      status: 'published',
      deadlineAt: deadline,
      closeBeforeMinutes: 30,
      nowMs: thirtyMinBefore,
    }).shouldClose,
    true
  );
});

test('buildCurrentTableReportRows ranks students per assignment and marks missing submissions', () => {
  const rows = buildCurrentTableReportRows([
    {
      studentId: 's1',
      studentName: 'Zeynep Kaya',
      studentNumber: '101',
      className: '8-A',
      assignmentId: 'a1',
      assignmentTitle: 'Okuma Kültürü',
      writingType: 'dusunce',
      submissionId: 'sub1',
      submissionTitle: 'Kitapların Gücü',
      wordCount: 310,
      submissionStatus: 'AI Evaluated',
      aiScore: 92,
      teacherScore: null,
      submittedAt: '2026-11-25T10:00:00.000Z',
    },
    {
      studentId: 's2',
      studentName: 'Ali Demir',
      studentNumber: '102',
      className: '8-A',
      assignmentId: 'a1',
      assignmentTitle: 'Okuma Kültürü',
      writingType: 'dusunce',
      submissionId: null,
      submissionTitle: '',
      wordCount: 0,
      submissionStatus: null,
      aiScore: null,
      teacherScore: null,
      submittedAt: null,
    },
    {
      studentId: 's3',
      studentName: 'Mert Yılmaz',
      studentNumber: '103',
      className: '8-A',
      assignmentId: 'a1',
      assignmentTitle: 'Okuma Kültürü',
      writingType: 'dusunce',
      submissionId: 'sub3',
      submissionTitle: 'Okumak',
      wordCount: 270,
      submissionStatus: 'Published',
      aiScore: 80,
      teacherScore: 92,
      submittedAt: '2026-11-25T11:00:00.000Z',
    },
  ]);

  assert.equal(rows.length, 3);
  assert.equal(rows[0].rank, 1);
  assert.equal(rows[1].rank, 1); // tied at 92
  assert.equal(rows[2].rank, null);
  assert.equal(rows[2].submissionStatusLabel, 'Teslim Edilmedi');
});

test('isSubmissionResultVisibleToStudent hides unpublished results and honors autoPublishAiOnDeadline', () => {
  assert.equal(
    isSubmissionResultVisibleToStudent({
      publishedAt: null,
      autoPublishAiOnDeadline: false,
      assignmentStatus: 'closed',
      deadlineAt: '2020-01-01T00:00:00.000Z',
    }),
    false
  );

  assert.equal(
    isSubmissionResultVisibleToStudent({
      publishedAt: '2026-11-29T10:00:00.000Z',
      autoPublishAiOnDeadline: false,
      assignmentStatus: 'published',
    }),
    true
  );

  assert.equal(
    isSubmissionResultVisibleToStudent({
      publishedAt: null,
      autoPublishAiOnDeadline: true,
      assignmentStatus: 'published',
      deadlineAt: '2026-12-05T20:00:00.000Z',
      nowMs: Date.parse('2026-12-01T10:00:00.000Z'),
    }),
    false
  );

  assert.equal(
    isSubmissionResultVisibleToStudent({
      publishedAt: null,
      autoPublishAiOnDeadline: true,
      assignmentStatus: 'published',
      deadlineAt: '2026-12-05T20:00:00.000Z',
      nowMs: Date.parse('2026-12-05T20:00:01.000Z'),
    }),
    true
  );
});

test('sanitizePushPayload strips emails, tokens, and long numbers and keeps safe relative URLs', () => {
  const sanitized = sanitizePushPayload({
    title: 'Bildirim ogrenci@gmail.com',
    body: 'Kodunuz 123456 ve Bearer secretTokenXYZ123 gönderildi.',
    url: 'https://evil.example.com/phish',
    tag: 'test tag!@#',
  });

  assert.equal(sanitized.title.includes('ogrenci@gmail.com'), false);
  assert.equal(sanitized.title.includes('[e-posta]'), true);
  assert.equal(sanitized.body.includes('123456'), false);
  assert.equal(sanitized.body.includes('secretTokenXYZ123'), false);
  assert.equal(sanitized.url, '/bildirimler');
  assert.equal(sanitized.tag, 'testtag');
});

test('OTP password reset, emergency reasons, class announcements, preferences, and push subscription schemas validate strictly', () => {
  assert.equal(ForgotPasswordOtpSchema.safeParse({ email: 'elif@gmail.com' }).success, true);
  assert.equal(ForgotPasswordOtpSchema.safeParse({ email: 'gecersiz' }).success, false);

  assert.equal(
    VerifyOtpResetPasswordSchema.safeParse({
      email: 'elif@gmail.com',
      token: '482910',
      password: 'NewPassword123!',
    }).success,
    true
  );
  assert.equal(
    VerifyOtpResetPasswordSchema.safeParse({
      email: 'elif@gmail.com',
      token: '48291',
      password: 'NewPassword123!',
    }).success,
    false
  );
  assert.equal(
    VerifyOtpResetPasswordSchema.safeParse({
      email: 'elif@gmail.com',
      token: 'ABCDEF',
      password: 'NewPassword123!',
    }).success,
    false
  );

  assert.equal(EmergencyReasonSchema.safeParse('Kısa').success, false);
  assert.equal(EmergencyReasonSchema.safeParse('Ödev süresi yanlış girildiği için geri çekildi.').success, true);

  assert.equal(
    TeacherAnnouncementSchema.safeParse({
      targetClass: '6-B',
      title: 'Yarınki Ders',
      message: 'Lütfen defterlerinizi getirin.',
    }).success,
    true
  );
  assert.equal(
    TeacherAnnouncementSchema.safeParse({
      targetClass: '8-A',
      title: 'Yarınki Ders',
      message: 'Lütfen defterlerinizi getirin.',
    }).success,
    false
  );

  assert.equal(
    UserPreferencesSchema.safeParse({
      theme: 'dark',
      fontScale: 'large',
      highContrast: true,
      reducedMotion: false,
      pushEnabled: true,
    }).success,
    true
  );

  assert.equal(
    PushSubscriptionSchema.safeParse({
      endpoint: 'https://fcm.googleapis.com/fcm/send/example',
      keys: {
        p256dh: 'BOr7jK1234567890abcdef',
        auth: 'authKey1234',
      },
    }).success,
    true
  );
});



