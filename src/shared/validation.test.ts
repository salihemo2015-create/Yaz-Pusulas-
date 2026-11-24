import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AiEvaluationSchema,
  buildRankings,
  calculateDeadlineIso,
  canUserAccessAssignment,
  countParagraphsOrStanzas,
  countTurkishWords,
  DEFAULT_RUBRICS,
  isPastDeadline,
  validateRubricTotal,
  validateSubmissionRules,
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
