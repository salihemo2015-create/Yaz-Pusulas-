# YazıPusulası — Kurulum ve Üretim Kılavuzu

YazıPusulası, yalnızca **Supabase PostgreSQL, Supabase Auth ve özel Supabase Storage** üzerinde çalışan kalıcı veri mimarisine sahiptir (yerel SQLite yedeği kullanılmaz).

## 1. Ortam Değişkenleri

`.env.example` dosyasını referans alarak sunucu Secrets / ortam değişkenlerini tanımlayın:

- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: **Zorunludur.** Veritabanı, JWT doğrulaması ve gizli Storage erişimi için gereklidir. Eksik olduğunda veri uç noktaları `503` ile güvenli durur.
- `TEACHER_BOOTSTRAP_SECRET`: **Zorunludur.** İlk öğretmen kurulumu (`/kurulum`) ve öğretmen parola kurtarma (`teacher-reset-password`) uç noktalarını korur.
- `INITIAL_TEACHER_EMAIL`: İlk öğretmen (Ahmet Hoca) e-posta adresini sınırlar. Tanımlandığında AI sohbet ve `/demo` araçlarına yalnızca bu hesaba izin verilir.
- `GEMINI_API_KEY`: Sunucu tarafında Gemini API çağrıları için gereklidir.
- `GEMINI_MODEL`: Varsayılan `gemini-3.8-flash`.
- `AI_DATA_PROCESSING_APPROVED`: Gerçek öğrenci metin ve el yazısı fotoğraflarının Gemini API’ye gönderilmesi için `true` yapılmalıdır. `false` iken kuyruk işleri `waiting_consent` durumunda bekletilir.
- `CRON_SECRET`: Supabase `pg_cron` veya zamanlayıcı tarafından `process-evaluation-queue` Edge Function çağrılarını doğrulamak için gizli belirteç.
- `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_SUBJECT`: Arka plan Web Push bildirimleri için VAPID anahtar çifti (`npx web-push generate-vapid-keys` ile üretilir).

## 2. Veritabanı, Storage ve `pg_cron` Kurulumu

1. Supabase projenizde **SQL Editor** bölümünü açın ve migration dosyalarını **sırasıyla** çalıştırın:
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/003_student_number_and_helpers.sql`
   - `supabase/migrations/004_security_push_prefs_6abc.sql` (Sabit `6-A`, `6-B`, `6-C` şube kısıtlaması, `user_preferences`, `push_subscriptions`, `content_sha256`, `version_history` ve `auto_publish_ai_on_deadline` sütunlarını ekler.)
2. Arka plan değerlendirme kuyruğu için Edge Function ve zamanlayıcıyı yayınlayın:
   - `supabase functions deploy process-evaluation-queue` komutunu çalıştırın.
   - Edge Function Secrets içerisine `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.8-flash`, `AI_DATA_PROCESSING_APPROVED`, `CRON_SECRET` ve (isteğe bağlı) `WEB_PUSH_*` değişkenlerini ekleyin.
   - `supabase/migrations/002_pg_cron_schedule.sql` dosyasındaki `<PROJECT_REF>` ve `<CRON_SECRET>` yer tutucularını kendi değerlerinizle değiştirip SQL Editor'de çalıştırın (`pg_cron` + `pg_net`).

## 3. Supabase 6 Haneli OTP Parola Sıfırlama Şablonu

Şifre sıfırlama akışı (`/sifremi-unuttum`) e-posta ile **6 haneli doğrulama kodu** gönderir. Supabase Dashboard üzerinde:
1. **Authentication → Email Templates → Reset Password** bölümünü açın.
2. Şablon içerisinde bağlantı yerine `{{ .Token }}` değişkeninin yer aldığından emin olun (örn. *"Şifre sıfırlama kodunuz: **{{ .Token }}**"*).

## 4. Render Free / Kesintisiz Çalışma ve İlk Kurulum

1. Render Web Service için build komutu `npm install && npm run build`, start komutu `npm start` olarak ayarlayın.
2. Render Free planında uyku modunu önlemek için **UptimeRobot** üzerinden `https://<site-adresiniz>/api/health` uç noktasına 5 dakikalık HTTP ping tanımlayın.
3. İlk öğretmen hesabını `/kurulum` üzerinden oluşturduktan sonra giriş yapıp `/sistem-durumu` sayfasından tüm bileşenlerin yeşil olduğunu doğrulayın.
4. Öğrenciler `/kayit` ekranından yalnızca `6-A`, `6-B` veya `6-C` şubelerine kayıt olabilirler.
