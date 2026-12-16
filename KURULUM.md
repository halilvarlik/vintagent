# Vintagent sitesi — kurulum ve kullanım

Site: **https://vintagent.pages.dev**
Panel: **https://vintagent.pages.dev/admin**

## Nasıl çalışıyor?

- İlanlar `data/listings.json` dosyasında, fotoğraflar `images/` klasöründe durur. Hepsi bu GitHub deposunda.
- **Alış fiyatı, masraf, satış fiyatı ve notlar** ayrı ve **gizli** bir depoda (`vintagent-ozel`, dosya `finance.json`) durur. Sitede ve bu açık depoda hiç görünmez, sadece şifreli panelden okunur.
- Site **Cloudflare Pages** üzerinden yayınlanır. Depoya her değişiklik geldiğinde site 1–2 dakikada kendiliğinden güncellenir.
- Erkan abi panele **sadece şifreyle** girer. Git, GitHub ya da kod bilmesine gerek yok.
- GitHub erişim anahtarı ve panel şifresi Cloudflare'de **gizli değer (secret)** olarak durur. Tarayıcıya hiç gelmez, kodda ya da depoda yazmaz.
- Müşteriler hesap açamaz, hiçbir şey değiştiremez. Şifresiz gelen her kayıt isteğini sunucu reddeder.

## Dosyalar

| Dosya | Ne işe yarar |
|---|---|
| `index.html` | Vitrin |
| `admin.html` | Yönetim paneli |
| `functions/api/[[route]].js` | Panelin sunucu tarafı: şifre kontrolü ve GitHub'a yazma |
| `config.js` | Herkese açık ayarlar (WhatsApp numarası, Instagram, depo adı) |
| `data/listings.json` | İlanlar (panel yönetir) |
| `images/` | Fotoğraflar (panel yönetir) |

---

## Tek seferlik kurulum (Halil)

### 0. Gizli kayıt deposunu aç

1. https://github.com/new adresinde depo adı `vintagent-ozel`, görünürlük **Private** seç ve oluştur.
2. İçine bir şey koymana gerek yok, panel ilk kayıtta `finance.json` dosyasını kendisi oluşturur.

### 1. GitHub erişim anahtarı oluştur

1. https://github.com/settings/personal-access-tokens/new adresini aç.
2. Token name: `vintagent-panel`. Expiration: en uzun seçenek.
3. Repository access: **Only select repositories → vintagent ve vintagent-ozel** (ikisi birden).
4. Permissions → Repository permissions → **Contents: Read and write**. Başka izin verme.
5. **Generate token**'a bas ve `github_pat_…` ile başlayan anahtarı kopyala. Hiçbir yere yapıştırma, sadece 2. adımda kullan.

### 2. Cloudflare'e gizli değerleri gir

1. Cloudflare → **Workers & Pages → vintagent → Settings → Variables and Secrets**.
2. **Add** ile iki değer ekle. Her ikisinin türü **Secret** olsun:
   - `GITHUB_TOKEN` → 1. adımdaki anahtar
   - `ADMIN_PASSWORD` → Erkan abinin şifresi. En az 12 karakter olsun, kolay tahmin edilmesin (örnek biçim: `Amfi-Tuvit-1966-Bordo`).
3. Kaydet.
4. **Deployments** sekmesinde en üstteki yayında **⋯ → Retry deployment** de. Gizli değerler ancak yeni bir yayından sonra devreye girer.

### 3. Dene

`https://vintagent.pages.dev/admin` adresini aç, şifreyle gir ve bir deneme ilanı ekle. 1–2 dakika sonra sitede görünmeli. Sonra o ilanı sil.

---

## Erkan abi için kullanım

1. Telefonda **vintagent.pages.dev/admin** adresini aç, şifreyi gir. Bu cihaz 30 gün boyunca hatırlar.
2. Tarayıcı menüsünden **Ana ekrana ekle** dersen panel uygulama gibi açılır.
3. **+ Yeni enstrüman** → marka, model, yıl, menşei, kategori, fiyat → kondisyon ve orijinallik → fotoğraflar → **Kaydet**.
   - İlk fotoğraf kapak olur, **Kapak yap** ile değiştirilebilir.
   - **Teknik bilgiler**: her satıra bir bilgi, "Alan: Değer" biçiminde (ör. `Gövde: Dişbudak`). Sitede "Enstrüman pasaportu" tablosunda görünür.
   - **Taslak** seçilen ilan sitede görünmez.
   - **Öne çıkan** işaretlenen ilan ana sayfada büyük gösterilir. Aynı anda bir tane olur.
4. Satılınca listedeki menüden **Satıldı** seç: "Kaça sattın?" penceresi açılır, satış fiyatı ve tarihi kaydedilir. İlan silinmez, **Arşiv** bölümüne taşınır.
5. **Sil** ilanı ve fotoğraflarını tamamen kaldırır. Yanlışlıkla basılmasın diye iki kez basmak gerekir.

Her kayıttan sonra sitede görünmesi 1–2 dakika sürer.

### Alış, satış ve kâr / zarar

- Her ilanın formunda **"Alış ve satış · sadece sen görürsün"** bölümü var: alış fiyatı, alış tarihi, masraf (tamir, bakım, kargo), satış fiyatı, satış tarihi, not. Kâr ve marj yazarken anında hesaplanır.
- Paneldeki **Kâr / zarar** sekmesi: bu ay, geçen ay, son 3 ay, bu yıl ya da tüm zamanlar için satılan adet, ciro, maliyet, net kâr ve ortalama marj; son 12 ayın kâr grafiği; satılan her enstrümanın tablosu; stoktaki malın alış değeri.
- **Excel'e aktar (CSV)** butonu tüm kayıtları Excel'in açabileceği bir dosya olarak indirir (muhasebeci için).
- **Satılmış** bir ilan silinse bile kâr/zarar kaydı silinmez, raporda "ilan silindi" notuyla kalır. Satılmamış bir ilan silinirse alış kaydı da silinir.
- Alış fiyatı girilmemiş satışlar kâra dahil edilmez; rapor bunları ayrıca uyarır.

---

### Dolar / euro fiyat

İlan fiyatının yanındaki menüden **$ Dolar** ya da **€ Euro** seçilebilir. Sitede fiyat güncel kurla TL olarak gösterilir, altında dolar fiyatı da yazar. Kur TCMB'nin günlük döviz satış kurudur (hafta içi her gün 15:30'da güncellenir); TCMB'ye ulaşılamazsa ücretsiz yedek kaynaklar kullanılır. TL karşılığı 10 TL'ye yuvarlanır.

Alış, masraf, satış ve kâr-zarar her zaman TL tutulur. Dolarlı bir ilan "Satıldı" yapılınca satış fiyatı o günün kuruyla hazır gelir; eline geçen TL'yi yazarsın. O günkü kur da kayda geçer ve Excel çıktısında görünür.

### Excel'den aktarma

Panelde **Excel'den aktar** sekmesine gir, Excel dosyasını (.xlsx ya da CSV) seç veya sürükleyip bırak.

1. Panel sütunları kendisi tanır (Ürün, Marka, Model, Alış, Satış, Tarih, Masraf, Not…). Yanlış tanıdığı sütunu menüden düzelt. Seçimin bu bilgisayarda hatırlanır.
2. Önizlemede her satırın ne olacağı yazar: yeni taslak ilan, yeni satış kaydı, güncellenecek ya da atlanacak (sebebiyle).
3. **Aktar**'a bas.

- Satılmamış satırlar **taslak** ilan olur. Fotoğraf ve fiyat ekleyip "Satışta" yapınca sitede görünür.
- Satılmış satırlar sadece Kâr / zarar sayfasına girer. İstersen kutucuğu işaretleyip sitedeki Arşiv'e de ekleyebilirsin.
- Aynı dosyayı tekrar yüklemek güvenli: önceden aktarılan satırlar ikinci kez eklenmez. Excel'e sonradan yazılan satış fiyatı ve tarihi güncellenir, ilan da "Satıldı" olur.
- Dosya bilgisayarda okunur, Excel'in kendisi hiçbir yere yüklenmez. Eski .xls dosyasını önce Excel'de "Farklı Kaydet → .xlsx" ile kaydet. Numbers kullanıyorsan Dosya → Dışa Aktar → Excel.

## Güvenlik

- **Şifre:** Sadece Erkan abi bilsin. Değiştirmek için Cloudflare'de `ADMIN_PASSWORD`'ü güncelle ve yeniden yayınla. Şifre değişince açık olan bütün oturumlar kapanır.
- **Telefon:** Giriş 30 gün hatırlandığı için kilidi açık telefonu eline alan biri ilan girebilir. Paneldeki **Çıkış** butonu oturumu kapatır.
- **Yanlış şifre:** Her denemeden sonra sunucu bekletir. Uzun bir şifre tahminle bulunamaz.
- **Alış fiyatları gizli:** `vintagent-ozel` deposu Private olmalı. Bu depoyu kimseyle paylaşma.
- **GitHub anahtarı:** Sadece bu iki depoya ve sadece dosya yazmaya yetkili. Süresi dolunca panel "GitHub anahtarı geçersiz" der: yeni anahtar oluşturup Cloudflare'deki `GITHUB_TOKEN`'ı güncelle ve yeniden yayınla.
- **GitHub hesabı:** Asıl kilit `halilvarlik` hesabı. İki adımlı doğrulama (2FA) açık olsun, depoya başka collaborator ekleme.
- **Depo herkese açık:** Kodu ve `listings.json`'u herkes okuyabilir (taslaklar dahil). Ama sahibi dışında kimse yazamaz. Gizli bir bilgi yazma.
- **Yedek:** Her değişiklik GitHub geçmişinde kayıtlı. Yanlışlıkla silinen bir ilan oradan geri alınabilir.

## Kotalar (ücretsiz plan)

- Cloudflare Pages: ayda 500 yayın. Paneldeki her kayıt bir yayın sayılır, fotoğraflar dahil tek kayıt.
- GitHub: deponun 1 GB altında kalması öneriliyor. Fotoğraflar otomatik küçültüldüğü için bu yüzlerce ilan demek.
- Alan adı (isteğe bağlı): `vintagent.com.tr` gibi bir adres istenirse Cloudflare Pages'e bağlanabilir. Bu tek ücretli kısım ve zorunlu değil.
