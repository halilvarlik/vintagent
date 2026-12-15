# Vintagent sitesi — kurulum (ücretsiz, GitHub + Cloudflare Pages)

Toplam süre: yaklaşık 20 dakika. Hiçbir adımda kart bilgisi gerekmez. Veritabanı yok: ilanlar `data/listings.json` dosyasında, fotoğraflar `images/` klasöründe, hepsi GitHub deposunda durur.

**Nasıl çalışıyor?**
- Müşteriler siteyi görür, hesap açamaz, hiçbir şey değiştiremez.
- Erkan abi `admin.html` panelinden ilan ekler. Panel değişikliği GitHub'a tek bir kayıt (commit) olarak yazar.
- Cloudflare Pages her kayıttan sonra siteyi kendiliğinden günceller (1–2 dakika).
- Yazma yetkisi sadece Erkan abinin cihazına bir kez girilen **GitHub erişim anahtarında** olur.

**Dosyalar**
- `index.html`: vitrin
- `admin.html`: yönetim paneli
- `config.js`: ayarlar (GitHub kullanıcı adı, WhatsApp numarası)
- `data/listings.json`: ilanlar (panel yönetir, elle düzenlemene gerek yok)
- `images/`: fotoğraflar (panel yönetir)

`index.html`'e bilgisayarda çift tıklarsan site örnek ürünlerle açılır. Bu sadece önizleme içindir.

---

## 1. GitHub hesabı ve depo

1. https://github.com/signup adresinden hesap aç. Dükkân Erkan abinin olduğu için onun e-postasıyla açman en iyisi.
2. Sağ üstteki **+ → New repository**:
   - Repository name: `vintagent`
   - **Public** seç. Ücretsiz bağlantı için gerekli; ilanlar zaten herkese açık bilgiler.
   - **Create repository**.

## 2. config.js'i doldur ve dosyaları yükle

1. Bilgisayardaki `config.js` dosyasını Not Defteri ile aç.
2. `GITHUB_OWNER` alanına GitHub kullanıcı adını yaz (örnek: `"erkanyaman"`). `GITHUB_REPO` olarak `"vintagent"` kalabilir. Kaydet.
3. GitHub'da yeni deponun sayfasında **uploading an existing file** bağlantısına tıkla.
4. VintagentSite klasörünün **içindekileri** (index.html, admin.html, config.js, data klasörü, images klasörü) sürükleyip bırak. KURULUM.md'yi de yükleyebilirsin.
5. Alttaki **Commit changes**'e bas.

> Klasörde eski kurulumdan kalan `supabase-kurulum.sql` dosyası varsa onu yükleme, silebilirsin.

## 3. Siteyi yayınla (Cloudflare Pages)

1. https://dash.cloudflare.com/sign-up adresinden ücretsiz hesap aç.
2. Sol menüde **Workers & Pages → Create → Pages → Connect to Git**.
3. GitHub hesabını bağla ve `vintagent` deposunu seç.
4. Ayarlar:
   - Framework preset: **None**
   - Build command: **boş bırak**
   - Build output directory: `/`
5. **Save and Deploy**. Bir dakika sonra site `https://vintagent.pages.dev` gibi bir adreste yayında olur (isim alınmışsa Cloudflare benzer bir ad verir).

Bundan sonra depoya gelen her değişiklik siteyi kendiliğinden günceller.

## 4. Panel için erişim anahtarı oluştur

Bu anahtar, panelin depoya yazabilmesini sağlar. **Sadece bu depoya** ve **sadece dosya yazmaya** yetkili olacak.

1. GitHub'da sağ üstte profil resmi → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Token name: `vintagent-panel`
3. Expiration: en uzun seçeneği seç. Süresi dolunca yenisini oluşturup panele girmek yeterli.
4. Repository access: **Only select repositories → vintagent**.
5. Permissions → Repository permissions → **Contents: Read and write**. Başka izin verme.
6. **Generate token**. Çıkan `github_pat_…` ile başlayan anahtarı kopyala. GitHub bunu bir daha göstermez.

**Bu anahtarı kimseyle paylaşma, config.js'e ya da başka bir dosyaya yazma, WhatsApp'tan gönderme.** Anahtarı kullanan herkes ilanları değiştirebilir. Kaybolursa ya da biri görürse aynı sayfadan silip yenisini oluştur.

## 5. Erkan abiye paneli kur

1. Telefonunda `https://SITE-ADRESI/admin.html` adresini aç.
2. Anahtarı yapıştırıp **Giriş yap**'a bas. Telefon bunu hatırlar, bir daha sormaz.
3. Tarayıcı menüsünden **Ana ekrana ekle** derse panel uygulama gibi açılır.

**Panel kullanımı:**
- **+ Yeni enstrüman** → marka, model, yıl, menşei, kategori ve fiyatı gir → kondisyonu (Mint … Project) ve orijinalliği ayrı ayrı seç → fotoğrafları ekle → **Kaydet**.
- **Teknik bilgiler** kutusuna her satıra bir bilgi yazılır ("Gövde: Dişbudak" gibi). Sitede bunlar "Enstrüman pasaportu" tablosunda görünür. Boş bırakılan temel alanlar sitede "Bilinmiyor" diye yazar.
- **Taslak** seçilen ilan sitede görünmez. İlanı hazırlayıp sonra yayınlamak için kullanılır.
- **Öne çıkan** işaretlenen enstrüman ana sayfadaki büyük bölümde gösterilir. Aynı anda sadece bir tane olur.
- Ürün satılınca listedeki açılır menüden **Satıldı** seçmek yeterli: ilan silinmez, sitedeki **Arşiv** bölümüne taşınır. **Sil** ise kaydı ve fotoğraflarını tamamen kaldırır (iki kez basmak gerekir).
- Her kayıttan sonra değişikliğin sitede görünmesi 1–2 dakika sürer.

---

## Bilinmesi gerekenler

- **Kotalar:** Cloudflare Pages'in ücretsiz planında ayda 500 güncelleme hakkı var. Paneldeki her kayıt bir güncelleme sayılır (fotoğraflar dahil tek kayıt). Bir dükkân için fazlasıyla yeterli.
- **Depo boyutu:** Fotoğraflar yüklenirken otomatik küçültülüyor. GitHub depoların 1 GB'ın altında kalmasını öneriyor; bu, yüzlerce ilan demek.
- **Taslaklar:** Sitede görünmez, ama depo herkese açık olduğu için teknik olarak `listings.json` içinde okunabilir. Gizli bir bilgi yazma.
- **Yedek:** Her değişiklik GitHub'da kayıtlı. Yanlışlıkla silinen bir ilan, deponun geçmişinden (History) geri alınabilir.
- **Alan adı (isteğe bağlı):** İleride `vintagent.com.tr` gibi bir adres istenirse Cloudflare Pages'e bağlanabilir. Bu tek ücretli kısım ve zorunlu değil.
