# YazıPusulası

**YazıPusulası**, 6. sınıf Türkçe öğretmenleri (`6-A`, `6-B`, `6-C`) ve öğrencileri için geliştirilmiş; **Supabase PostgreSQL + Supabase Auth + Private Storage** altyapılı haftalık ödev yönetimi, teslim takibi, A4 belge editörü, tek adımda doğrudan fotoğraf (Gemini Vision multimodal) okuyup rubrikle puanlama, Web Push bildirimleri ve arka plan değerlendirme kuyruğu sunan tam kapsamlı eğitim platformudur.

## Öne Çıkan Güvenlik ve Mimari Özellikler

- **Ahmet Hoca’ya Özel AI Araçları**: Yapay zekâ sohbet çekmecesi (`GeminiChatDrawer`) ve `/demo` alanı yalnızca yetkili öğretmen (`role IN ('teacher','admin')` ve tanımlıysa `INITIAL_TEACHER_EMAIL`) tarafından kullanılabilir; öğrenci hesaplarında gizlidir ve sunucuda `403` ile engellenir.
- **Kilitli `/sistem-durumu`**: Sistem tanı ekranı ve SQL şeması yalnızca öğretmene açıktır. Giriş öncesi durum denetimi yalnızca minimum alanları dönen `/api/system/bootstrap-status` üzerinden yapılır.
- **Sabit 3 Sınıf Mimarisi**: Sistem yalnızca `6-A`, `6-B` ve `6-C` (`6. Sınıf`) şubelerini kullanır; her şube için kayıt duraklatma ve davet kodu yönetimi bulunur.
- **Arka Plan Değerlendirme ve Gizlilik**: Öğrenci teslim ettiğinde değerlendirme arka planda işlenir; öğretmen yayımlayana kadar (veya ödevde `autoPublishAiOnDeadline` aktifse süre bitene kadar) puan ve geri bildirimler öğrenci API/arayüzünde maskelenir.
- **6 Haneli OTP Parola Sıfırlama, Web Push ve Güvenlik Merkezi**: E-posta ile 6 haneli kodla şifre yenileme, açık/koyu/sistem teması, erişilebilirlik ayarları, VAPID Web Push bildirimleri, SHA-256 teslim sürüm geçmişi ve öğretmen acil durum kontrol merkezi (`/ogretmen/guvenlik`).

## Hızlı Başlangıç

```bash
npm install
npm test
npm run dev
```

Uygulama varsayılan olarak `http://localhost:3000` adresinde çalışır. Supabase migration dosyaları, Edge Function, `pg_cron`, VAPID Web Push ve 6 haneli OTP e-posta şablonu kurulumu için `docs/SETUP.md` dosyasını inceleyin.
