# YazıPusulası — Veritabanı Mimarisi

Tek gerçek veri kaynağı **Supabase PostgreSQL**'dir. Şema `supabase/migrations/001_initial_schema.sql` içinde tanımlıdır ve 11 temel ilişkisel tablodan oluşur:

1. `profiles`: Supabase Auth `auth.users(id)` ile birebir eşleşen kullanıcı kimliği, ad-soyad, e-posta, sınıf seviyesi (`grade_level`) ve rol (`teacher`, `student`, `admin`). Rol ve aktiflik alanları veritabanı tetikleyicisiyle (`protect_profile_immutable_fields`) kullanıcının kendi isteğiyle değiştirilemez.
2. `classes`: Öğretmene bağlı sınıflar ve benzersiz davet kodları (`join_code`). Sınıf sahipliği (`teacher_id`) tetikleyiciyle (`protect_class_ownership`) korunur.
3. `class_memberships`: Öğrenci-sınıf eşleşmeleri (`active`, `suspended`, `removed`).
4. `assignments`: Haftalık ödevler, minimum kelime (en az 250), minimum paragraf/kıta, gerekli 6 düşünceyi geliştirme yolu, biçim kuralları, 100 puanlık rubrik JSON ve UTC `published_at` / `deadline_at`.
5. `submissions`: Öğrenci yazıları (`content_json`, `plain_text`), Unicode kelime ve paragraf sayıları, teslim durumu, `locked_at` ve öğretmen yeniden açma penceresi (`reopened_until`).
6. `submission_files`: Private `submission-files` Storage kovasında saklanan 1. ve 2. sayfa el yazısı fotoğraflarının meta kayıtları.
7. `evaluations`: Anonim değerlendirme kimliği, model sürümü, rubrik anlık görüntüsü, ölçüt kanıtları ve 6 düşünceyi geliştirme yolu analizi.
8. `teacher_feedback`: Öğretmen puanı, yorumu, sıralama onayı ve öğrenciye yayınlanma tarihi.
9. `notifications`: Okundu bilgili bildirim merkezi.
10. `activity_logs`: Öğretmen/öğrenci/sistem eylemlerinin denetim kayıtları.
11. `evaluation_jobs`: Kalıcı yapay zekâ değerlendirme kuyruğu (`submission_id` üzerinde tekil kısıt `UNIQUE`, durumlar: `queued`, `waiting_consent`, `processing`, `ocr_running`, `ai_evaluating`, `completed`, `failed`).

## Güvenli PostgreSQL RPC Fonksiyonları

- `join_class_with_code(p_join_code)`: Sunucu tarafında davet kodunu doğrular ve yalnızca öğrencinin kendi üyeliğini açar.
- `lock_expired_assignments()`: 6 günlük UTC teslim süresi dolan ödevlerdeki açık teslimleri atomik olarak kilitler ve tekil `evaluation_jobs` işlerini kuyruğa ekler.
- `claim_next_evaluation_job(p_worker_id)`: `FOR UPDATE SKIP LOCKED` ile aynı işin birden fazla sunucu veya Edge Function tarafından eşzamanlı çalıştırılmasını engeller.
- `release_waiting_consent_jobs()`: `AI_DATA_PROCESSING_APPROVED=true` etkinleştiğinde `waiting_consent` durumundaki işleri tekrar `queued` durumuna geçirir.
