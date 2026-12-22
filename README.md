# 🥬 Tazelyx — Akıllı Kiler

[![Testler](https://github.com/omer-damar/Tazelyx/actions/workflows/tests.yml/badge.svg?branch=master)](https://github.com/omer-damar/Tazelyx/actions/workflows/tests.yml)

**Tazelyx**, kilerinizdeki ürünleri takip eden, son kullanma tarihlerini yöneten, fiş
fotoğrafından ürünleri otomatik tanıyan ve israfı azaltmaya yönelik davranışsal geri
bildirim sunan bir akıllı kiler yönetim uygulamasıdır. React Native (Expo) tabanlı bir
mobil istemci ve Node.js/Express tabanlı bir REST API'den oluşur.

Sunucu bulutta (Render, Frankfurt) çalışır, veriler MongoDB Atlas'ta tutulur. Uygulama
Expo Go'nun yanı sıra iPhone'a (imzasız IPA) ve Android'e (APK) kurulabilen bağımsız
derlemeler olarak da dağıtılabilir.

Bu proje bir bitirme tezi kapsamında geliştirilmiştir.

---

## Ekran Görüntüleri

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/giris.jpeg" width="200"><br><sub><b>Giriş</b></sub></td>
    <td align="center"><img src="docs/screenshots/kiler.jpeg" width="200"><br><sub><b>Kiler</b></sub></td>
    <td align="center"><img src="docs/screenshots/tara.jpeg" width="200"><br><sub><b>Fiş Tara</b></sub></td>
    <td align="center"><img src="docs/screenshots/panel.jpeg" width="200"><br><sub><b>Panel</b></sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/tarif-sihirbazi.jpeg" width="200"><br><sub><b>Tarif Sihirbazı</b></sub></td>
    <td align="center"><img src="docs/screenshots/tarif-onerisi.jpeg" width="200"><br><sub><b>Tarif Önerisi</b></sub></td>
    <td align="center"><img src="docs/screenshots/tarif-besin.jpeg" width="200"><br><sub><b>Besin Değerleri</b></sub></td>
    <td align="center"><img src="docs/screenshots/tarif-yaptim.jpeg" width="200"><br><sub><b>"Bu tarifi yaptım"</b></sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/israfskoru1.jpeg" width="200"><br><sub><b>İsraf Skoru</b></sub></td>
    <td align="center"><img src="docs/screenshots/israfskoru2.jpeg" width="200"><br><sub><b>İsraf Skoru (devamı)</b></sub></td>
    <td align="center"><img src="docs/screenshots/alisveris-listesi.jpeg" width="200"><br><sub><b>Alışveriş Listesi</b></sub></td>
    <td align="center"><img src="docs/screenshots/yonetim-paneli.jpeg" width="200"><br><sub><b>Yönetim Paneli</b></sub></td>
  </tr>
</table>

---

## İçindekiler

- [Ekran Görüntüleri](#ekran-görüntüleri)
- [Özellikler](#özellikler)
- [Mimari ve Teknik Kararlar](#mimari-ve-teknik-kararlar)
- [Teknoloji Yığını](#teknoloji-yığını)
- [Proje Yapısı](#proje-yapısı)
- [Kurulum](#kurulum)
- [Bulutta Çalıştırma ve Dağıtım](#bulutta-çalıştırma-ve-dağıtım)
- [Ortam Değişkenleri](#ortam-değişkenleri)
- [API Genel Bakış](#api-genel-bakış)

---

## Özellikler

### 🔐 Kimlik Doğrulama
- E-posta/şifre ile kayıt, e-posta onayı: mailde düğme, açılan sayfada "E-postamı onayla"
  düğmesiyle doğrulama (bağlantıya tıklamak tek başına hesabı onaylamaz)
- Giriş — kayıtsız e-posta ve yanlış şifre için ayrı, net hata mesajları
- Doğrulama e-postasını yeniden gönderme
- Şifremi unuttum / şifre sıfırlama: mailde düğme, tarayıcıda (bilgisayar veya telefon)
  açılan şifre formu; token adreste `#` parçasında taşınır, sunucu kayıtlarına girmez ve
  sayfa açılınca adres çubuğundan silinir (süreli, tek kullanımlık, veritabanında özetli)
  - Telefonda sayfadaki "uygulamada aç" bağlantısı, kurulu uygulamayı doğrudan şifre
    belirleme ekranında açar (`tazelyx://` adresi)
- JWT tabanlı oturum (7 gün geçerli); süresi dolduğunda kullanıcı otomatik olarak
  giriş ekranına yönlendirilir ve nedeni açıkça belirtilir (hesap askıya alındıysa bu da
  ayrıca söylenir)
- Hesap silme — kullanıcıya ait tüm veriler (ürünler, tüketim geçmişi, fiş kayıtları)
  kalıcı olarak ve kademeli şekilde temizlenir

### 🥫 Kiler Yönetimi
- Ürünleri manuel veya fiş taratarak ekleme
- Otomatik raf ömrü tahmini (küratörlü referans tablosu + tanınmayan ürünler için
  AI destekli tahmin)
- Manuel son kullanma tarihi girme/geçersiz kılma
- Arama, çoklu kritere göre sıralama (yeni eklenen / isim / SKT / kategori)
- Ürün adına göre otomatik kategori sınıflandırması (Süt Ürünleri, Meyve & Sebze, vb.)
- Kaydırarak işlem: sağa = tükettim, sola = bozuldu — 4 saniyelik geri al penceresiyle
- Miktar azaltma/sıfırlama akışı: miktar 0'a inince "tükettin mi, bozuldu mu?" onayı

### 📸 Fiş Tarama (OCR + AI)
- Kameradan veya galeriden fiş fotoğrafı yükleme
- Google Cloud Vision ile metin çıkarımı (OCR)
- Market formatından bağımsız, AI destekli (Gemini) birincil ayrıştırma — ürün adı,
  miktar ve birimi gürültüden (mağaza unvanı, vergi no, toplam tutar vb.) ayıklar
- AI kullanılamazsa markete özel regex tabanlı yedek ayrıştırıcılara (A101, Hakmar,
  BİM, Happy Center...) otomatik düşüş
- Onay ekranı: ürünleri tek tek işaretleyip/çıkararak, her birine manuel SKT girerek,
  eksik okunan ürünleri elle ekleyerek kilere aktarma
- Aynı fişin tekrar yüklenmesini dosya özetiyle (hash) engelleme
- Fiş yükleme geçmişi

### 🍳 Tarifler (AI Önerisi)
- Kilerdeki ürünlere göre AI destekli tarif önerileri
- Tarif sihirbazı: öğün türü (kahvaltılık, çorba, ana yemek, salata/meze, atıştırmalık,
  tatlı, tam menü, fark etmez), malzeme yaklaşımı (tarihi yaklaşanları kurtar / sadece
  kilerimdekiler / birkaç eksik olabilir), en fazla hazırlama süresi (15 / 30 / 60 dk)
  ve kişi sayısı seçilerek öneri istenir
- Her öneri, kilerde en acil bozulacak malzemeyi hangi tarifin değerlendirdiğini
  vurgular; kilerde olmayan malzemeler ayrıca "eksik" olarak listelenir
- Porsiyon başına tahmini besin değerleri (kalori, protein, karbonhidrat, yağ)
- Gerçek, doğrulanabilir bir kaynak tarif linki (Tavily arama API'si) — AI'nin
  ürettiği tarifle karıştırılmadan, "ilgili gerçek tarif" olarak ayrıca sunulur
- Beğenilen tarifleri kaydetme
- "Bu tarifi yaptım": tarifin malzemeleri kilerdeki ürünlerle eşleştirilir, her ürün
  için kilerden ne kadar düşüleceği önerilir (g → kg, ml → lt, bardak/kaşık yaklaşık
  hacimle çevrilir); kullanıcı her satırı onaylamadan hiçbir şey düşülmez

### 📊 Panel
- Toplam ürün, yakında bozulacak, manuel/tahmini tarihli, tükenmek üzere olan ürün
  sayıları tek bakışta
- Her istatistik kutusu kendi detay ekranına açılır

### 🌱 İsraf Skoru — Oyunlaştırılmış Geri Bildirim
- Üstel sönümlü, ağırlıklı oran tabanlı skor algoritması (yakın zamandaki davranış
  daha ağırlıklı sayılır, ~15 günlük yarı ömür; keyfi sabit eşikler yerine matematiksel
  olarak açıklanabilir bir model)
- Bir ürünü bozulmasına az kala tüketmek "Kurtarma" bonusu kazandırır (skora küçük bir
  ek puan + ayrı, hiç sıfırlanmayan bir sayaç)
- Haftalık / aylık / yıllık / tüm zamanlar kırılımında, takvim birimine göre
  (gün/hafta/ay/yıl) gruplanmış, elle çizilmiş bir çubuk grafik
  (harici grafik kütüphanesi kullanılmadan `react-native` View'leriyle inşa edildi)
  - Bir zaman dilimine dokununca o dönemde tüketilen/bozulan ürünlerin kategori
    kırılımı (yüzdelik) görünür
- Skora göre 5 farklı ruh haline (kritik/düşük/orta/iyi/harika) bürünen özel
  tasarlanmış "Lyx" maskotu; her sekmenin kendi karakter varyasyonu var
- Algoritmanın nasıl çalıştığını anlatan uygulama içi bilgi ekranı

### 🛒 Tüketim Tahmini + Alışveriş Listesi
- Kullanıcının kendi geçmiş tüketim hızından (`toplam tüketilen miktar / gözlem günü`)
  bir ürünün ne zaman tükeneceğini tahmin eden, keyfi sabitlerden kaçınan basit ve
  açıklanabilir bir model
- Tükenmek üzere olan ürünler Panel'de vurgulanır, tek dokunuşla alışveriş listesine
  eklenebilir
- Alışveriş listesi zaten üzerindeyken aynı ürün tahminlerde tekrar gösterilmez
  (yinelenen uyarı/liste kalemi engellenir)
- Manuel ekleme (miktar/birim ile), kategoriye göre gruplanmış görünüm, işaretle/sil
- Hem son kullanma hem tükenme tahminleri için cihaz üzerinde zamanlanan yerel
  bildirimler (uzak push sunucusu gerektirmez, Expo Go'da da çalışır)

### 🛠️ Yönetici Paneli
Yalnızca yönetici rolündeki hesaplarda Ayarlar ekranında görünür; rol API'den
değiştirilemez, veritabanına erişimi olan biri `npm run set-role` ile verir.
- Genel bakış: kullanıcı sayıları ve tüm kullanıcıların israf etkisi (kurtarılan,
  tüketilen, bozulan ürünler)
- Yapay zekâ kullanımı: servislere ve yanıtı veren modele göre istek sayıları, günün
  sınırlarından kalan haklar, kotası dolduğu için beklemeye alınan modeller
- Son sunucu hataları (kasıtlı verilen yanıtlar, ör. bakım modu, hata sayılmaz)
- Kontroller: yapay zekâ özelliklerini tek dokunuşla kapatma (bakım modu) ve tüm
  kullanıcılara gösterilen bir duyuru yayınlama
- Kullanıcı listesi: arama, hesabı askıya alma/askıdan çıkarma, doğrulama e-postasını
  yeniden gönderme, hesabı silme
- Demo hesabını sunuma hazır örnek verilerle tek dokunuşla yenileme ve geri alma
- İşlem geçmişi: yöneticinin yaptığı her işlem kaydedilir (hedef e-postalar maskeli,
  kayıtlar 365 gün tutulur)

### 🎨 Diğer
- Sistem / Açık / Koyu tema desteği, tüm ekranlarda tutarlı uygulanmış
- Uçtan uca özel tasarlanmış arayüz: cam efektli (glassmorphism) giriş ekranları,
  yüzen özel tab bar, özel header bileşenleri
- Bulut sunucusu uykudan uyanırken bağlantı hatası yerine "Sunucu uyanıyor…" notu
  gösterilir (bkz. Mimari)
- Kurulu uygulamada sunucu adresi giriş ekranından değiştirilebilir; adres kaydedilmeden
  önce gerçekten Tazelyx sunucusu olduğu doğrulanır

---

## Mimari ve Teknik Kararlar

Projede karşılaşılan ve bilinçli olarak çözülen bazı mühendislik problemleri:

- **AI-öncelikli, deterministik yedekli tasarım** — Fiş ayrıştırma ve raf ömrü
  tahmini önce AI'ye (Gemini) başvurur; AI başarısız olursa (zaman aşımı, kota,
  geçersiz yanıt) sabit kural/regex tabanlı bir yedek sisteme sessizce düşer. Böylece
  sistem tek bir dış servise bağımlı kalmaz.
- **Sunucusuz yerel bildirimler** — Son kullanma ve tükenme hatırlatmaları tamamen
  cihaz üzerinde (`expo-notifications` ile) zamanlanır; uzak push altyapısı
  gerektirmediği için Expo Go'da (geliştirme sürümü) da tam olarak çalışır. Birden
  fazla bildirim türü, birbirini iptal etmeden bağımsız senkronize edilir.
  (`content.data.type` etiketleme deseni.)
- **Türkçe'ye duyarlı metin işleme** — `String.toLowerCase()` Türkçe "İ/I" harflerini
  yanlış dönüştürdüğü için (ör. "MISIR" → "misir" yerine "mısır" olması gerekirken),
  ürün adı normalize etme, arama ve kategori eşleştirme gibi tüm noktalarda
  `toLocaleLowerCase("tr")` tutarlı şekilde kullanılır.
- **Özel tab bar ve header bileşenleri** — React Navigation'ın varsayılan tab bar'ı ve
  native stack header'ının bazı iOS sürümlerinde çözülemeyen düzen kısıtlamaları
  (metin kesilmesi, sistem seviyesinde kapsül biçimli buton sarmalayıcıları) nedeniyle,
  her ikisi de sıfırdan, tam kontrol sağlayan özel bileşenler olarak yeniden yazıldı.
- **İyimser güncellemeler + geri al** — Kaydırarak silme işlemleri anında arayüzden
  kaldırılır, arka planda 4 saniyelik bir pencerede gerçek silme isteği gönderilir;
  bu süre içinde "Geri Al" ile işlem iptal edilebilir.
- **AI model zinciri ve yedek sağlayıcı** — Bir modelin kotası dolar ya da yanıt
  vermezse sıradaki modele geçilir; Gemini modellerinin hepsi kullanılamazsa isteğe
  bağlı yedek sağlayıcıya (Groq) düşülür. Kotası dolan model bir süre beklemeye alınır.
- **Maliyet koruması** — AI kullanan uç noktalarda kullanıcı başına istek sınırı ve tüm
  kullanıcılar için günlük tavanlar vardır. Tavan sayaçları MongoDB'de atomik olarak
  (`findOneAndUpdate` + benzersiz indeks) tutulur; ücretsiz bulut sunucusu yeniden
  başladığında sıfırlanmaz ve eşzamanlı isteklerde tavan aşılmaz. Yönetici, gerekirse AI
  özelliklerini panelden tamamen kapatabilir.
- **Uyuyan bulut sunucusuna dayanıklı istemci** — Render'ın ücretsiz katmanı 15 dakika
  boşta kalan sunucuyu uyutur ve ilk istek onu yaklaşık bir dakikada uyandırır. Uygulama
  açılışta sunucuyu arka planda uyandırır; sunucudan bir süredir yanıt alınmadıysa
  istekler daha uzun bekler ve kullanıcıya bilgi notu gösterilir. Yerel ağ adresinde bu
  davranış devre dışıdır, böylece yanlış ağdaki kullanıcı hatayı yine hızlıca görür.
- **Güvenlik** — Güvenlik başlıkları (`helmet`), izinli kaynak listesiyle CORS, şifreler
  `bcrypt` ile, e-posta doğrulama ve şifre sıfırlama token'ları veritabanında SHA-256
  özetiyle saklanır; kaynak kodda ve repoda hiçbir IP adresi ya da sır bulunmaz.
- **Basit, açıklanabilir algoritmalar** — İsraf skoru ve tüketim hızı tahmini, keyfi
  sabit puanlar yerine matematiksel olarak gerekçelendirilebilir (üstel sönüm, oran
  bazlı) formüllere dayanır — bir tez savunmasında kolayca açıklanabilir olması
  bilinçli bir tasarım tercihidir.

---

## Teknoloji Yığını

### İstemci (`client/`)
| Katman | Teknoloji |
|---|---|
| Çerçeve | React Native 0.88, Expo SDK 58 |
| Dil | TypeScript |
| Yönlendirme | Expo Router (dosya tabanlı) |
| Stil | NativeWind (Tailwind CSS for React Native) |
| Durum/kimlik | React Context (Auth, Theme, İsraf Skoru) + `expo-secure-store` |
| Bildirimler | `expo-notifications` (tamamen yerel/cihaz üzerinde) |
| Görsel | `expo-image`, `expo-blur`, `expo-linear-gradient`, `react-native-svg` |
| Jestler | `react-native-gesture-handler` |
| Diğer | `expo-image-picker`, `@react-native-community/datetimepicker` |

### Sunucu (`receipt-ai/`)
| Katman | Teknoloji |
|---|---|
| Çalışma zamanı | Node.js, Express 5 |
| Veritabanı | MongoDB + Mongoose |
| Kimlik doğrulama | JWT (`jsonwebtoken`), `bcryptjs` |
| Dosya yükleme | `multer` |
| E-posta | `nodemailer` (yerel), Brevo HTTPS API (bulut) |
| OCR | Google Cloud Vision API |
| AI (fiş ayrıştırma, tarif önerisi, raf ömrü tahmini) | Google Gemini, yedek olarak Groq (ikisi de OpenAI uyumlu istemci üzerinden, `openai` SDK) |
| Gerçek tarif kaynağı arama | Tavily API |
| Güvenlik | `helmet`, `express-rate-limit`, `cors` |

### Altyapı
| Katman | Teknoloji |
|---|---|
| Sunucu barındırma | Render (ücretsiz katman, Frankfurt), `render.yaml` Blueprint tanımı |
| Veritabanı barındırma | MongoDB Atlas |
| Sürekli entegrasyon | GitHub Actions: her push'ta testler; elle tetiklenen iOS derlemesi |
| Testler | Jest, `supertest`, `mongodb-memory-server` |

---

## Proje Yapısı

```
Tazelyx/
├── .github/workflows/           # CI: testler (her push) + iOS imzasız IPA (elle)
├── render.yaml                  # Render Blueprint: bulut sunucusu tanımı
├── client/                      # React Native (Expo) mobil uygulama
│   └── src/
│       ├── app/                 # Expo Router ekranları (dosya tabanlı yönlendirme)
│       │   ├── (auth)/          # Giriş, kayıt, şifremi unuttum, e-posta onayı, sunucu adresi
│       │   ├── reset-password   # Şifre sıfırlama (mail bağlantısı, oturumdan bağımsız açılır)
│       │   └── (app)/           # Ayarlar, ürün ekle/düzenle, alışveriş listesi, yönetici paneli...
│       │       └── (tabs)/      # Kiler, Fiş Tara, Tarifler, Panel
│       ├── components/          # Paylaşılan UI bileşenleri
│       ├── context/             # Auth / Tema / İsraf Skoru context'leri
│       └── lib/                 # API istemcisi, yardımcı fonksiyonlar (+ __tests__)
│
└── receipt-ai/                  # Node.js/Express REST API
    ├── routes/                  # Uç noktalar (auth, products, upload, recipes, admin, ...)
    ├── services/                # İş mantığı (AI istemcileri, fiş ayrıştırıcılar, ...)
    │   └── parsers/             # Markete özel regex tabanlı yedek ayrıştırıcılar
    ├── models/                  # Mongoose şemaları
    ├── middleware/              # JWT, yönetici yetkisi, AI anahtarı, günlük sınır, hata kaydı
    ├── tools/                   # Yönetici rolü verme betiği (npm run set-role)
    └── tests/                   # Birim + entegrasyon testleri (bellek içi MongoDB)
```

---

## Kurulum

### Gereksinimler
- Node.js 24+ (sunucunun `package.json`'daki `engines` alanı; Render da Node 24 kullanır)
- MongoDB (yerel veya Atlas)
- Bir Google Cloud Vision servis hesabı anahtarı (fiş OCR için)
- Bir Gemini API anahtarı (AI destekli özellikler için)
- Fiziksel bir telefonda test için: [Expo Go](https://expo.dev/go) — mağazadaki
  Expo Go yalnızca güncel SDK'yı açar; bu proje **SDK 58** ile uyumludur. iPhone'da
  Expo Go'nun kendiliğinden yeni bir SDK'ya güncellenmesi projeyi açılmaz hâle getirebilir;
  sunumdan önce otomatik güncellemeyi kapatmanız önerilir

### Sunucu (`receipt-ai/`)

```bash
cd receipt-ai
npm install
cp .env.example .env   # değerleri kendi bilgilerinizle doldurun
npm run dev
```

### İstemci (`client/`)

```bash
cd client
npm install
npx expo start --lan
```

Telefonunuzun kamerasıyla çıkan QR kodu okutup Expo Go'da açabilir, ya da bir
iOS/Android emülatöründe çalıştırabilirsiniz. (`client/.npmrc` içindeki
`legacy-peer-deps` ayarı, bir paketin isteğe bağlı peer bağımlılığı yüzünden
`npm install`'ın çakışma hatası vermesini önler.)

#### Yerel ağda sunucu adresi

Kaynak koda hiçbir IP adresi yazılmaz. Expo Go, sunucu adresini Metro'nun telefona
verdiği adresten kendisi bulur (backend aynı bilgisayarda, 4000 portunda çalışır); ağ
değişse de istemcide elle bir şey güncellemek gerekmez. Başka bir sunucu kullanmak için
`client/.env.local` içinde `EXPO_PUBLIC_API_URL` tanımlanabilir.

Yerelde yalnızca şu değerler bilgisayarın o anki yerel IP'sine göre ayarlanır:

| Dosya | Değişken | Neden |
|---|---|---|
| `receipt-ai/.env` | `APP_BASE_URL` (`http://<IP>:4000`) | E-postalardaki doğrulama/sıfırlama bağlantıları |
| `receipt-ai/.env` | `EXPO_APP_URL` (`exp://<IP>:8081`, isteğe bağlı) | Sıfırlama sayfasındaki "uygulamada aç" bağlantısının Expo Go'yu açması |

`.env` değiştiğinde sunucuyu elle yeniden başlatın (nodemon `.env`'i izlemez).
E-postadaki bağlantılar, mail gönderildiği andaki adresi içerir; ağ değiştikten sonra
eski maillerin bağlantıları çalışmaz.

### Testler

```bash
cd receipt-ai && npm test    # sunucu: Jest + bellek içi MongoDB
cd client && npm test        # istemci: Jest
cd client && npx tsc --noEmit
```

Aynı komutlar master'a yapılan her push'ta ve her pull request'te GitHub Actions
üzerinde otomatik çalışır (`.github/workflows/tests.yml`); sonuç README'nin başındaki
rozette görünür. Testler hiçbir sır gerektirmez.

---

## Bulutta Çalıştırma ve Dağıtım

### Sunucu (Render + MongoDB Atlas)
- Render panelinde **New > Blueprint** ile bu repo seçildiğinde sunucu `render.yaml`
  içindeki ayarlarla kurulur. Gizli değerler (`MONGO_URI`, API anahtarları) dosyada yer
  almaz, Render kurulum sırasında panelde ister; `JWT_SECRET` Render tarafından üretilir.
- Google Vision servis hesabı JSON'u Render'da `google-vision.json` adlı bir
  "Secret File" olarak eklenir.
- `master` dalına yapılan her push Render'da otomatik olarak yayına alınır.
- Bir hesaba yönetici rolü vermek için, `MONGO_URI` Atlas'ı gösterecek şekilde:
  `npm run set-role -- <e-posta> admin`

### Kurulabilir uygulama
- **iPhone:** GitHub > Actions > "iOS imzasız IPA" > Run workflow. Çıkan imzasız `.ipa`,
  Sideloadly gibi bir araçla kişinin kendi Apple hesabıyla imzalanarak kurulur (ücretsiz
  Apple hesabıyla imza 7 gün geçerlidir).
- **Android:** `client` klasöründe `npx expo prebuild --platform android`, ardından
  `EXPO_PUBLIC_API_URL=https://<sunucu-adresi>/api` ortam değişkeniyle
  `android/` içinde `./gradlew assembleRelease`.
- Her iki derlemede de bulut sunucusunun adresi derleme anında gömülür; kurulu uygulama
  açılır açılmaz ona bağlanır.

---

## Ortam Değişkenleri

Sunucu tarafının ihtiyaç duyduğu tüm değişkenler `receipt-ai/.env.example` içinde
örneklenmiştir. Gerçek değerlerinizi içeren `.env` dosyası asla commit edilmemelidir
(`.gitignore` ile hariç tutulmuştur).

| Grup | Değişkenler |
|---|---|
| Zorunlu | `MONGO_URI`, `JWT_SECRET`, `GOOGLE_APPLICATION_CREDENTIALS`, `GEMINI_API_KEY`, `APP_BASE_URL` |
| E-posta | yerelde `EMAIL_USER` + `EMAIL_APP_PASSWORD`, bulutta `BREVO_API_KEY` + `EMAIL_FROM` |
| İsteğe bağlı | `TAVILY_API_KEY` (gerçek tarif linki), `GROQ_API_KEY` (yedek AI), `DAILY_*_LIMIT` (günlük tavanlar), `TRUST_PROXY`, `ALLOWED_ORIGINS`, `EXPO_APP_URL` |

---

## API Genel Bakış

Tüm uç noktalar `/api` altında toplanır; `/api/auth` dışındakiler `Authorization:
Bearer <token>` başlığı gerektirir.

| Grup | Uç noktalar |
|---|---|
| Sağlık | `GET /api/health` (herkese açık) |
| Kimlik doğrulama | `POST /api/auth/register`, `/login`, `/forgot-password`, `/resend-verification`, `GET`+`POST /verify-email` (onay sayfası + doğrulama), `GET`+`POST /reset-password` (şifre formu + güncelleme), `GET /me`, `DELETE /account` |
| Ürünler | `GET/POST /api/products`, `POST /bulk`, `GET/PATCH/DELETE /:id`, `GET /expiring-soon`, `/usable-for-recipes`, `/summary-by-name`, `PATCH /:id/manual-expire-date` |
| Fiş yükleme | `POST /api/upload`, `GET /api/upload/history` |
| Tarifler | `GET /api/recipes/suggest`, `POST /cooked/preview`, `POST /cooked`, `GET/POST /saved`, `DELETE /saved/:id` |
| Panel | `GET /api/dashboard/summary` |
| Tüketim geçmişi | `GET /api/consumption-log` |
| İsraf Skoru | `GET /api/waste-score?range=week\|month\|year\|all` |
| Tüketim tahmini | `GET /api/predictions/running-low` |
| Alışveriş listesi | `GET/POST /api/shopping-list`, `PATCH/DELETE /api/shopping-list/:id` |
| Duyuru | `GET /api/announcement` |
| Yönetici (yalnızca admin) | `GET /api/admin/overview`, `/ai-usage`, `/errors`, `/actions`, `GET/PUT /settings`, `POST /demo/refresh`, `/demo/undo`, `GET /users`, `POST /users/:id/suspend`, `/users/:id/resend-verification`, `DELETE /users/:id` |
