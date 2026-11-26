# YazıPusulası — Kurulum Kılavuzu

YazıPusulası, haftalık Türkçe yazı ödevleri, 6 günlük teslim takibi, biçim denetimi, el yazısı OCR ve Gemini destekli rubrik değerlendirmesi sunan tam kapsamlı eğitim platformudur. Gerçek kullanıcı verileri **yalnızca Supabase PostgreSQL, Supabase Auth ve özel Supabase Storage** üzerinde saklanır (yerel SQLite yedeği kullanılmaz).

## 1. Ortam Değişkenleri

`.env.example` dosyasını referans alarak sunucu Secrets / ortam değişkenlerini tanımlayın:

- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: **Zorunludur.** Supabase PostgreSQL veritabanı, Supabase Auth JWT doğrulaması ve private Storage erişimi için kullanılır. Eksik olduğunda uygulama veritabanı işlemlerini `503` hatasıyla durdurur.
- `TEACHER_BOOTSTRAP_SECRET`: **Zorunludur.** İlk öğretmen kurulumunu (`/kurulum`) etkinleştirmek için sunucu gizli anahtarı. Tanımlanmadığında ilk öğretmen kurulumu kapalı kalır.
- `INITIAL_TEACHER_EMAIL`: İlk öğretmen hesabının oluşturulabileceği e-posta adresini sınırlar (tanımlanması önerilir).
- `GEMINI_API_KEY`: Sunucu tarafında Gemini API çağrıları için gereklidir.
- `GEMINI_MODEL`: Varsayılan `gemini-3.8-flash` (ücretsiz kullanım hedefli varsayılan model).
- `AI_DATA_PROCESSING_APPROVED`: Gerçek öğrenci yazılarının Gemini'ye gönderilmesi için kurum onayı alındıktan sonra `true` yapılmalıdır (varsayılan `false`). `false` iken değerlendirme işleri `waiting_consent` durumunda bekletilir.
- `CRON_SECRET`: Supabase `pg_cron` veya zamanlanmış çağrılarla `process-evaluation-queue` Edge Function uç noktasını tetiklemek için gizli belirteç.

## 2. Veritabanı, Storage ve Zamanlayıcı Kurulumu

1. Supabase projenizde **SQL Editor** bölümünü açın.
2. `supabase/migrations/001_initial_schema.sql` dosyasını çalıştırın.
   - Tüm 11 tablo, indeksler, rol/sahiplik koruma tetikleyicileri, RLS politikaları, RPC fonksiyonları (`join_class_with_code`, `lock_expired_assignments`, `claim_next_evaluation_job`, `release_waiting_consent_jobs`) ve herkese kapalı `submission-files` Storage kovası oluşturulur.
3. Kalıcı arka plan değerlendirme kuyruğu için Edge Function ve zamanlanmış görevi kurun:
   - `supabase functions deploy process-evaluation-queue` komutuyla `supabase/functions/process-evaluation-queue/index.ts` fonksiyonunu yayınlayın.
   - Edge Function sırlarına `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.8-flash`, `AI_DATA_PROCESSING_APPROVED` ve `CRON_SECRET` ekleyin.
   - `supabase/migrations/002_pg_cron_schedule.sql` dosyasındaki proje URL'si ve `CRON_SECRET` yer tutucularını doldurup SQL Editor'de çalıştırın.

## 3. İlk Öğretmen Kurulumu

1. Uygulamayı başlatın (`npm run dev`).
2. `/sistem-durumu` sayfasından tüm bileşenlerin (PostgreSQL, Auth, Storage, Kuyruk, Gemini, Kurulum Anahtarı) yeşil olduğunu doğrulayın.
3. `/kurulum` adresine giderek `TEACHER_BOOTSTRAP_SECRET` ve (varsa) `INITIAL_TEACHER_EMAIL` ile eşleşen ilk öğretmen hesabınızı ve ilk sınıfınızı oluşturun.
4. İlk gerçek öğretmen oluşturulduktan sonra `/kurulum` rotası güvenlik gereği otomatik kilitlenir.
5. Oluşturulan sınıf davet kodunu öğrencilerinizle paylaşarak `/kayit` ekranından katılmalarını sağlayın.
