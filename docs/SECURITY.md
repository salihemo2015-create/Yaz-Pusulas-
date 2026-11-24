# YazıPusulası — Güvenlik Mimarisi

- **Rol Yetkilendirmesi**: Her API isteği sunucuda doğrulanmış oturum (`HttpOnly; Secure; SameSite=None; Partitioned` çerez veya `Authorization: Bearer`) ve veritabanındaki gerçek `role` alanı üzerinden denetlenir. Öğrenciler kendi rollerini yükseltemez.
- **Sınıf ve Öğrenci İzolasyonu**: Supabase RLS politikaları ve backend sorguları, öğrencilerin yalnızca üyesi oldukları sınıfların yayınlanmış ödevlerini ve kendi yazılarını görmesini sağlar.
- **Gizli Anahtar Sınırları**: `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TEACHER_BOOTSTRAP_SECRET` yalnızca sunucu tarafında okunur, tarayıcı koduna asla aktarılmaz.
- **Fotoğraf Gizliliği ve EXIF Temizliği**: Yüklenen JPEG/PNG sayfaların sihirli baytları doğrulanır, tüm EXIF/GPS/kamera metadata segmentleri (`stripImageMetadata`) yükleme sırasında temizlenir, dosyalar herkese açık olmayan özel depoya kaydedilir ve yalnızca kısa süreli imzalı URL (`createSignedUrl` veya HMAC token) ile sunulur.
- **CSRF ve Hız Sınırlama**: Durum değiştiren API istekleri özel başlık/Origin doğrulamasından ve kayan pencereli hız sınırlamasından geçer.
- **Süre Kilidi**: 6 günlük teslim süresi sunucu tarafında UTC saatine göre denetlenir; tarayıcıdaki geri sayım yalnızca görseldir.
