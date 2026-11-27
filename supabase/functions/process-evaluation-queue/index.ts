// Supabase Edge Function: process-evaluation-queue
// Kalıcı evaluation_jobs kuyruğunu PostgreSQL SKIP LOCKED RPC üzerinden güvenli biçimde işler.
// Zamanlanmış görev (pg_cron) veya backend tarafından tetiklenir.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const ALLOWED_MODELS = new Set([
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-4-carbon',
]);

Deno.serve(async (req) => {
  const cronSecret = Deno.env.get('CRON_SECRET')?.trim();
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();
  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Supabase ortam değişkenleri eksik.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const validSecret = (cronSecret && bearer === cronSecret) || bearer === serviceRoleKey;
  if (!validSecret) {
    return new Response(JSON.stringify({ error: 'Yetkisiz istek.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Süresi dolan 6 günlük ödevleri atomik olarak kilitle ve uygun teslimleri kuyruğa ekle
  const { data: closedCount, error: lockErr } = await supabase.rpc('lock_expired_assignments');
  if (lockErr) {
    return new Response(JSON.stringify({ error: lockErr.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const rawApproved = Deno.env.get('AI_DATA_PROCESSING_APPROVED')?.trim().toLowerCase();
  const approved = rawApproved !== 'false';
  const geminiKey = Deno.env.get('GEMINI_API_KEY')?.trim();
  const rawModel = Deno.env.get('GEMINI_MODEL')?.trim() || 'gemini-3.8-flash';

  if (!approved) {
    // Veri işleme onayı kapalıyken işleri failed yapmak yerine waiting_consent durumunda beklet
    await supabase
      .from('evaluation_jobs')
      .update({
        job_status: 'waiting_consent',
        locked_by: null,
        locked_at: null,
        last_error: 'AI veri işleme izni (AI_DATA_PROCESSING_APPROVED=true) bekleniyor.',
      })
      .eq('job_status', 'queued');

    return new Response(
      JSON.stringify({
        ok: true,
        closedAssignments: closedCount ?? 0,
        processed: 0,
        pausedForConsent: true,
      }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Onay açıksa waiting_consent işlerini yeniden kuyruğa al
  await supabase.rpc('release_waiting_consent_jobs');

  if (!geminiKey || !ALLOWED_MODELS.has(rawModel)) {
    return new Response(
      JSON.stringify({
        error: !geminiKey
          ? 'GEMINI_API_KEY tanımlı değil.'
          : `Geçersiz GEMINI_MODEL değeri: ${rawModel}`,
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const workerId = `edge-${crypto.randomUUID().slice(0, 8)}`;
  let processed = 0;

  for (let i = 0; i < 10; i++) {
    const { data: claimed, error: claimErr } = await supabase.rpc('claim_next_evaluation_job', {
      p_worker_id: workerId,
      p_lease_seconds: 180,
    });

    if (claimErr || !claimed || claimed.length === 0) break;
    const job = claimed[0];

    try {
      const { data: sub, error: subErr } = await supabase
        .from('submissions')
        .select('id, student_id, title, plain_text, assignments(title, description, writing_type, required_methods, rubric)')
        .eq('id', job.submission_id)
        .single();

      if (subErr || !sub || !sub.assignments) {
        throw new Error('Teslim veya ödev kaydı bulunamadı.');
      }

      const assignment = Array.isArray(sub.assignments) ? sub.assignments[0] : sub.assignments;

      await supabase
        .from('evaluation_jobs')
        .update({ job_status: 'ai_evaluating' })
        .eq('id', job.job_id);

      const anonymousEvalId = `eval-${crypto.randomUUID().slice(0, 12)}`;
      const prompt = [
        `Değerlendirme Kimliği (Anonim): ${anonymousEvalId}`,
        `Yazı Türü: ${assignment.writing_type}`,
        `Haftalık Konu: ${assignment.title}`,
        `Yönerge: ${assignment.description}`,
        `Rubrik: ${JSON.stringify(assignment.rubric)}`,
        `Düşünceyi Geliştirme Yolları: ${JSON.stringify(assignment.required_methods)}`,
        `--- ÖĞRENCİ YAZISI ---`,
        `Başlık: ${sub.title}`,
        sub.plain_text,
      ].join('\n\n');

      let usedModel = rawModel;
      let geminiResp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(usedModel)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': geminiKey,
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          }),
        }
      );

      if (geminiResp.status === 404 && usedModel !== 'gemini-4-hydrogen') {
        usedModel = 'gemini-4-hydrogen';
        geminiResp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(usedModel)}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': geminiKey,
            },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { responseMimeType: 'application/json' },
            }),
          }
        );
      }

      if (!geminiResp.ok) {
        const errBody = await geminiResp.text();
        throw new Error(`Gemini API hatası (${geminiResp.status}): ${errBody.slice(0, 180)}`);
      }

      const geminiJson = await geminiResp.json();
      const rawText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const evalJson = JSON.parse(rawText);
      const nowIso = new Date().toISOString();

      await supabase.from('evaluations').insert({
        submission_id: sub.id,
        anonymous_eval_id: anonymousEvalId,
        model_id: usedModel,
        evaluation_prompt_version: 'v1.2-tr',
        rubric_snapshot: assignment.rubric,
        ai_score: Math.max(0, Math.min(100, Math.round(Number(evalJson.totalScore || 0)))),
        confidence: Math.max(0, Math.min(1, Number(evalJson.confidence ?? 0.7))),
        criteria_results: evalJson.criteria || [],
        thinking_methods: evalJson.thinkingMethods || [],
        strengths: evalJson.strengths || [],
        improvements: evalJson.improvements || [],
        overall_feedback: String(evalJson.overallFeedback || ''),
        evaluation_status: 'completed',
        evaluated_at: nowIso,
      });

      await supabase.from('submissions').update({ submission_status: 'AI Evaluated' }).eq('id', sub.id);
      await supabase
        .from('evaluation_jobs')
        .update({ job_status: 'completed', completed_at: nowIso, locked_by: null, locked_at: null })
        .eq('id', job.job_id);

      await supabase.from('notifications').insert({
        user_id: sub.student_id,
        title: 'Yazınız Değerlendirildi',
        message: `"${sub.title}" başlıklı yazınız yapay zekâ değerlendirmesinden geçti.`,
        type: 'ai_evaluated',
        link_url: `/ogrenci/teslim/${sub.id}`,
      });

      processed++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Değerlendirme hatası.';
      await supabase
        .from('evaluation_jobs')
        .update({
          job_status: 'failed',
          last_error: msg,
          locked_by: null,
          locked_at: null,
          completed_at: new Date().toISOString(),
        })
        .eq('id', job.job_id);
    }
  }

  return new Response(
    JSON.stringify({ ok: true, closedAssignments: closedCount ?? 0, processed }),
    { headers: { 'Content-Type': 'application/json' } }
  );
});
