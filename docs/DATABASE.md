# YazıPusulası — Veritabanı Mimarisi

Veritabanı şeması `supabase/migrations/001_initial_schema.sql` içinde tanımlıdır ve 11 temel ilişkisel tablodan oluşur:

1. `profiles`: Kullanıcı kimliği, ad-soyad, e-posta ve rol (`teacher`, `student`, `admin`).
2. `classes`: Öğretmene bağlı sınıflar ve benzersiz davet kodları (`join_code`).
3. `class_memberships`: Öğrenci-sınıf eşleşmeleri (`active`, `suspended`, `removed`).
4. `assignments`: Haftalık ödevler, minimum kelime (en az 250), minimum paragraf/kıta, gerekli 6 düşünceyi geliştirme yolu, biçim kuralları, 100 puanlık rubrik JSON ve UTC `published_at` / `deadline_at`.
5. `submissions`: Öğrenci yazıları (`content_json`, `plain_text`), Unicode kelime ve paragraf sayıları, 11 aşamalı teslim durumu, `locked_at` ve öğretmen yeniden açma penceresi (`reopened_until`).
6. `submission_files`: Private Storage içinde saklanan 1. ve 2. sayfa el yazısı fotoğrafları.
7. `evaluations`: Anonim değerlendirme kimliği, model sürümü, rubrik anlık görüntüsü, ölçüt kanıtları ve 6 düşünceyi geliştirme yolu analizi.
8. `teacher_feedback`: Öğretmen puanı, yorumu, sıralama onayı ve öğrenciye yayınlanma tarihi.
9. `notifications`: Okundu bilgili bildirim merkezi.
10. `activity_logs`: Öğretmen/öğrenci/sistem eylemlerinin denetim kayıtları.
11. `evaluation_jobs`: Sıralı yapay zekâ değerlendirme kuyruğu (`queued`, `processing`, `ai_evaluating`, `completed`, `failed`).
