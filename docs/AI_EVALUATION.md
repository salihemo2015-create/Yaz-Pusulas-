# YazıPusulası — Yapay Zekâ Değerlendirme ve Gizlilik Politikası

## 1. Gizlilik Kilidi (`AI_DATA_PROCESSING_APPROVED`)

- Gemini API çağrıları yalnızca sunucu tarafında (`server/ai/geminiService.ts`) yapılır.
- Öğrencinin adı, soyadı, e-postası veya sınıfı asla yapay zekâ istemine eklenmez; her yazı rastgele `anonim değerlendirme kimliği` ile gönderilir.
- `AI_DATA_PROCESSING_APPROVED=true` tanımlanmadıkça gerçek öğrenci yazıları dış API'ye gönderilmez; öğretmen panelinde yalnızca sentetik test metniyle bağlantı doğrulaması yapılabilir.

## 2. Biçim ve Kelime Ön Kontrolü

- Başlık hariç Unicode uyumlu Türkçe kelime sayısı **en az 250 kelime** olmalıdır.
- Düşünce yazısı ve hikâyede en az 3 paragraf, şiirde en az 3 kıta aranır.
- Şartları sağlamayan yazılar silinmez, eksik kelime sayısı öğrenciye gösterilir ve değerlendirme kuyruğuna alınmaz.

## 3. Rubrik ve 6 Düşünceyi Geliştirme Yolu

- Düşünce yazısı, hikâye ve şiir için ayrı 100 puanlık rubrikler uygulanır.
- Gemini çıktısı `Zod` şeması (`AiEvaluationSchema`) ile doğrulanır; ölçüt ve yöntem kanıtları yalnızca metinde gerçekten geçen ifadelerden seçilir.
- Yapay zekâ puanı yalnızca öğretmene sunulan bir öneridir; nihai puanlama ve yayımlama yetkisi öğretmene aittir.
