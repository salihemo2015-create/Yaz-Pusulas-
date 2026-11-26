# YazıPusulası — Yapay Zekâ Değerlendirme ve Gizlilik Politikası

## 1. Gizlilik Kilidi (`AI_DATA_PROCESSING_APPROVED`)

- Gemini API çağrıları yalnızca sunucu tarafında (`server/ai/geminiService.ts`) ve Supabase Edge Function (`supabase/functions/process-evaluation-queue/index.ts`) içinde yapılır.
- Öğrencinin adı, soyadı, e-postası veya sınıfı asla yapay zekâ istemine eklenmez; her yazı rastgele `anonim değerlendirme kimliği` ile gönderilir.
- Varsayılan model ücretsiz kullanım hedefli `gemini-3.8-flash` modelidir ve `GEMINI_MODEL` ortam değişkeni yalnızca izinli model listesi içinden seçilebilir.
- `AI_DATA_PROCESSING_APPROVED=true` tanımlanmadıkça gerçek öğrenci yazıları Gemini API'ye gönderilmez. Kuyruktaki işler `failed` olarak işaretlenmez; `waiting_consent` durumunda güvenle bekletilir ve onay verildiğinde tekrar kuyruğa alınır.
- Öğretmen panelinde gerçek öğrenci verisi kullanmadan yalnızca sentetik test metniyle API ve model bağlantı doğrulaması yapılabilir.

## 2. Biçim ve Kelime Ön Kontrolü

- Başlık hariç Unicode uyumlu Türkçe kelime sayısı **en az 250 kelime** olmalıdır.
- Düşünce yazısı ve hikâyede en az 3 paragraf, şiirde en az 3 kıta aranır.
- Şartları sağlamayan yazılar silinmez, eksik kelime sayısı öğrenciye gösterilir ve değerlendirme kuyruğuna alınmaz.

## 3. Kalıcı Kuyruk, Rubrik ve 6 Düşünceyi Geliştirme Yolu

- Değerlendirme kuyruğu Supabase PostgreSQL `evaluation_jobs` tablosunda (`UNIQUE(submission_id)`) saklanır; sunucu yeniden başlasa da işler kaybolmaz ve `claim_next_evaluation_job` RPC'si (`FOR UPDATE SKIP LOCKED`) sayesinde aynı yazı eşzamanlı olarak iki kez değerlendirilmez.
- Düşünce yazısı, hikâye ve şiir için ayrı 100 puanlık rubrikler uygulanır; Gemini çıktısı `Zod` şeması (`AiEvaluationSchema`) ile doğrulanır.
- Yapay zekâ puanı yalnızca öğretmene sunulan bir öneridir; nihai puanlama ve yayımlama yetkisi öğretmene aittir.
