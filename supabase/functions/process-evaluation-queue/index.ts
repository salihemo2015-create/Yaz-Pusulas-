// Supabase Edge Function: process-evaluation-queue
// 100% Deno standardı — Node.js API'leri kullanılmaz.
// Kalıcı evaluation_jobs kuyruğunu PostgreSQL SKIP LOCKED RPC üzerinden işler.
// Metin teslimleri + doğrudan el yazısı fotoğraflarını tek multimodal Gemini isteğiyle değerlendirir.
// Render Free uyku modundayken bile pg_cron + pg_net ile kesintisiz çalışır.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const ALLOWED_MODELS = new Set([
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-4-carbon',
]);

const MAX_ATTEMPTS = 3;

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function isTransientStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

async function callGeminiWithRetry(
  geminiKey: string,
  preferredModel: string,
  parts: Array<Record<string, unknown>>
): Promise<{ usedModel: string; rawText: string }> {
  let usedModel = preferredModel;
  let lastError = 'Gemini API yanıt vermedi.';

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(usedModel)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': geminiKey,
          },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.2,
            },
          }),
        }
      );

      if (resp.status === 404 && usedModel !== 'gemini-4-hydrogen') {
        usedModel = 'gemini-4-hydrogen';
        continue;
      }

      if (!resp.ok) {
        const errBody = await resp.text();
        lastError = `Gemini API hatası (${resp.status}): ${errBody.slice(0, 180)}`;
        if (isTransientStatus(resp.status) && attempt < 3) {
          await new Promise((r) => setTimeout(r, 800 * Math.pow(2, attempt - 1)));
          continue;
        }
        throw new Error(lastError);
      }

      const json = await resp.json();
      const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      if (!rawText) {
        throw new Error('Gemini boş JSON yanıtı döndürdü.');
      }
      return { usedModel, rawText };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Gemini çağrı hatası.';
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 800 * Math.pow(2, attempt - 1)));
        continue;
      }
    }
  }

  throw new Error(lastError);
}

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

  // 1. Süresi dolan ödevleri atomik olarak kilitle ve uygun teslimleri kuyruğa ekle
  const { data: closedCount, error: lockErr } = await supabase.rpc('lock_expired_assignments');
  if (lockErr) {
    return new Response(JSON.stringify({ error: lockErr.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // GÜVENLİK: Varsayılan KAPALI — yalnızca açıkça 'true' olduğunda gerçek öğrenci verisi Gemini'ye gönderilir
  const rawApproved = Deno.env.get('AI_DATA_PROCESSING_APPROVED')?.trim().toLowerCase();
  const approved = rawApproved === 'true';
  const geminiKey = Deno.env.get('GEMINI_API_KEY')?.trim();
  const rawModel = Deno.env.get('GEMINI_MODEL')?.trim() || 'gemini-3.8-flash';

  if (!approved) {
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
        .select(
          'id, student_id, title, plain_text, assignment_id, assignments(title, description, writing_type, required_methods, rubric, teacher_id, status, deadline_at, auto_publish_ai_on_deadline)'
        )
        .eq('id', job.submission_id)
        .single();

      if (subErr || !sub || !sub.assignments) {
        throw new Error('Teslim veya ödev kaydı bulunamadı.');
      }

      const assignment = Array.isArray(sub.assignments) ? sub.assignments[0] : sub.assignments;

      const { data: files } = await supabase
        .from('submission_files')
        .select('id, page_number, file_path, mime_type')
        .eq('submission_id', sub.id)
        .order('page_number', { ascending: true });

      const hasPhotos = Array.isArray(files) && files.length > 0;
      const needsDirectVision = hasPhotos && (!sub.plain_text || sub.plain_text.trim().length < 50);

      await supabase
        .from('evaluation_jobs')
        .update({ job_status: 'ai_evaluating' })
        .eq('id', job.job_id);

      const anonymousEvalId = `eval-${crypto.randomUUID().slice(0, 12)}`;
      const parts: Array<Record<string, unknown>> = [];

      if (needsDirectVision && files) {
        for (const f of files.slice(0, 2)) {
          const { data: blob, error: dlErr } = await supabase.storage
            .from('submission-files')
            .download(f.file_path);
          if (dlErr || !blob) {
            throw new Error(`El yazısı fotoğrafı indirilemedi (${f.page_number}. sayfa).`);
          }
          const buf = new Uint8Array(await blob.arrayBuffer());
          parts.push({
            inlineData: {
              data: encodeBase64(buf),
              mimeType: f.mime_type || 'image/jpeg',
            },
          });
        }
      }

      const promptLines = [
        `Sen 6. sınıf Türkçe öğretmenine yardımcı olan titiz bir değerlendirme asistanısın.`,
        `Değerlendirme Kimliği (Anonim): ${anonymousEvalId}`,
        `Öğrenci Adı/Numarası kesinlikle kullanılmaz.`,
        `Yazı Türü: ${assignment.writing_type}`,
        `Haftalık Konu: ${assignment.title}`,
        `Yönerge: ${assignment.description}`,
        `Rubrik: ${JSON.stringify(assignment.rubric)}`,
        `Düşünceyi Geliştirme Yolları: ${JSON.stringify(assignment.required_methods)}`,
        `Öğrenci Başlığı: ${sub.title || '(Başlık fotoğraf içinde)'}`,
      ];

      if (needsDirectVision) {
        promptLines.push(
          `GÖREV: Ekteki el yazısı fotoğraflarını doğrudan okuyup tek seferde OCR + rubrik değerlendirmesi üret. JSON çıktısında hem extractedTitle, paragraphs, rawText, readable, readabilityIssues, formattingObservation hem de eligible, totalScore, confidence, criteria (percentScore, deductionReason dahil), thinkingMethods, strengths, improvements, overallFeedback alanlarını döndür.`
        );
      } else {
        promptLines.push(`--- ÖĞRENCİ YAZISI ---`, sub.plain_text);
      }

      parts.push({ text: promptLines.join('\n\n') });

      const { usedModel, rawText } = await callGeminiWithRetry(geminiKey, rawModel, parts);
      const evalJson = JSON.parse(rawText);
      const nowIso = new Date().toISOString();

      if (needsDirectVision && typeof evalJson.rawText === 'string' && evalJson.rawText.trim().length > 0) {
        const extractedBody = evalJson.rawText.trim();
        await supabase
          .from('submissions')
          .update({
            ocr_status: 'confirmed',
            ocr_raw_text: extractedBody,
            ocr_confidence: Number(evalJson.confidence ?? 0.8),
            plain_text: sub.plain_text && sub.plain_text.trim().length >= 50 ? sub.plain_text : extractedBody,
          })
          .eq('id', sub.id);
      }

      await supabase.from('evaluations').insert({
        submission_id: sub.id,
        anonymous_eval_id: anonymousEvalId,
        model_id: usedModel,
        evaluation_prompt_version: needsDirectVision ? 'v2.0-vision-tr' : 'v1.2-tr',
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

      // Sonuç gizliliği kuralı: Öğrenciye YALNIZCA son teslimde otomatik yayın açıksa ve süre dolmuşsa sonuç bildirimi göster
      const deadlinePassed =
        assignment.status === 'closed' ||
        (assignment.deadline_at ? Date.now() >= Date.parse(assignment.deadline_at) : false);
      const visibleToStudent = Boolean(assignment.auto_publish_ai_on_deadline && deadlinePassed);

      if (visibleToStudent) {
        await supabase.from('notifications').insert({
          user_id: sub.student_id,
          title: 'Değerlendirme Sonucunuz Açıklandı',
          message: `"${sub.title}" başlıklı çalışmanızın sonuçları görüntülenecek duruma getirildi.`,
          type: 'ai_evaluated_published',
          link_url: `/ogrenci/teslim/${sub.id}`,
        });
      }

      if (assignment.teacher_id) {
        await supabase.from('notifications').insert({
          user_id: assignment.teacher_id,
          title: 'Arka Plan AI Değerlendirmesi Tamamlandı',
          message: `"${sub.title}" başlıklı öğrenci çalışmasının ön değerlendirmesi incelemenize hazır.`,
          type: 'teacher_review_ready',
          link_url: `/ogretmen/incele/${sub.id}`,
        });
      }

      processed++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Değerlendirme hatası.';
      const attempts = Number(job.attempts || 1);
      const shouldRetry = attempts < MAX_ATTEMPTS;
      const backoffSeconds = 60 * Math.pow(2, attempts - 1);
      const nextRetryAt = new Date(Date.now() + backoffSeconds * 1000).toISOString();

      await supabase
        .from('evaluation_jobs')
        .update({
          job_status: shouldRetry ? 'queued' : 'failed',
          last_error: msg,
          locked_by: null,
          locked_at: null,
          next_retry_at: shouldRetry ? nextRetryAt : null,
          completed_at: shouldRetry ? null : new Date().toISOString(),
        })
        .eq('id', job.job_id);
    }
  }

  return new Response(
    JSON.stringify({ ok: true, closedAssignments: closedCount ?? 0, processed }),
    { headers: { 'Content-Type': 'application/json' } }
  );
});
