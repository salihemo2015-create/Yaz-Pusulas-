# YazıPusulası — Kurulum Kılavuzu

YazıPusulası, haftalık Türkçe yazı ödevleri, 6 günlük teslim takibi, biçim denetimi, el yazısı OCR ve Gemini destekli rubrik değerlendirmesi sunan tam kapsamlı eğitim platformudur.

## 1. Ortam Değişkenleri

`.env.example` dosyasını referans alarak sunucu Secrets / ortam değişkenlerini tanımlayın:

- `GEMINI_API_KEY`: Sunucu tarafında Gemini API çağrıları için gereklidir.
- `GEMINI_MODEL`: Varsayılan `gemini-4-hydrogen`.
- `AI_DATA_PROCESSING_APPROVED`: Gerçek öğrenci yazılarının Gemini'ye gönderilmesi için kurum onayı alındıktan sonra `true` yapılmalıdır (varsayılan `false`).
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: Supabase PostgreSQL, Auth ve private Storage için gereklidir.
- `INITIAL_TEACHER_EMAIL` ve `TEACHER_BOOTSTRAP_SECRET`: İlk öğretmen hesabı kurulumunu kısıtlamak için isteğe bağlı sunucu güvenlik anahtarları.

> Supabase değişkenleri henüz tanımlanmadığında uygulama otomatik olarak kalıcı yerel SQLite veritabanı (`data/yazipusulasi.db`) ve imzalı özel dosya deposu (`data/private_uploads/`) ile çalışır ve `/sistem-durumu` sayfasında eksik ayarları bildirir.

## 2. Veritabanı Kurulumu

1. Supabase projenizde `SQL Editor` bölümünü açın.
2. `supabase/migrations/001_initial_schema.sql` dosyasını çalıştırın.
3. Tüm tablolar, indeksler, tetikleyiciler, `submission-files` özel Storage kovası ve RLS politikaları otomatik oluşturulacaktır.

## 3. İlk Öğretmen Kurulumu

1. Uygulamayı başlatın (`npm run dev`).
2. `/kurulum` adresine giderek ilk öğretmen hesabınızı ve ilk sınıfınızı oluşturun.
3. İlk gerçek öğretmen oluşturulduktan sonra `/kurulum` rotası güvenlik gereği otomatik kilitlenir.
4. Oluşturulan sınıf davet kodunu öğrencilerinizle paylaşarak `/kayit` ekranından katılmalarını sağlayın.
