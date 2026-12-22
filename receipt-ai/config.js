// Proje genelinde kullanılan sabit değerler.
// Amaç: aynı değerin (örn. "yakında bozulacak" eşiği) birden fazla
// dosyada tekrar tekrar hardcoded yazılmasını önlemek.

// Ortam değişkeninden pozitif tam sayı okur; geçersizse varsayılana düşer.
function positiveIntFromEnv(name, fallback) {
  const value = Number.parseInt(process.env[name], 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

// Sağlayıcıdan bağımsız AI istemci ayarları. AI_PROVIDER'ı (ve ilgili API
// anahtarını) .env üzerinden değiştirerek services/recipeAi.js'e hiç
// dokunmadan Gemini/Groq/OpenAI arasında geçiş yapılabilir — ileride
// kullanıcı planına göre model seçimi (ücretsiz/Pro) eklenecekse de tek
// genişletme noktası burası.
const AI_PROVIDER = process.env.AI_PROVIDER || "gemini";

// Her sağlayıcının, birincil model dolu/aşırı yüklüyse sırayla denenecek
// bir "yedek model zinciri" var. gemini-flash-latest gibi bir "latest"
// takma adı en yeni (ve genelde en düşük ücretsiz günlük kotalı) modele
// işaret ediyor — o kota dolunca bir öncekine, o da dolunca ondan bir
// öncekine düşülüyor.
//
// modelChain: sağlayıcı BİRİNCİL olduğunda AI_MODEL_CHAIN / AI_MODEL ile,
// YEDEK olduğunda <SAĞLAYICI>_MODEL_CHAIN ile (ör. GROQ_MODEL_CHAIN)
// değiştirilebilir — birincil için verilen model adı yedeğe taşınmasın diye.
const AI_PROVIDER_PRESETS = {
  gemini: {
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
    apiKey: process.env.GEMINI_API_KEY,
    // NOT: "gemini-2.5-flash"/"gemini-2.5-flash-lite" bilerek burada DEĞİL —
    // /v1beta/openai/models listesinde görünmelerine rağmen bu OpenAI-uyumlu
    // uç noktada gerçekten 404 dönüyorlar (canlı test edilip doğrulandı,
    // 2026-08-17). Buradaki 4 model, gerçekten çalıştığı doğrudan API
    // çağrısıyla test edilmiş modeller.
    //
    // SIRA, kalite/yenilik değil ÖLÇÜLEN hız ve kararlılığa göre (2026-10-18,
    // gerçek tarif isteği, reasoning_effort=low, 3'er tur): 3.6 → 3.7-5.2 sn,
    // 3.5 → 5.2-6.6 sn, lite → 2.6-2.8 sn, hepsinin 3/3 tarifi kilerde-olmayan-
    // malzeme filtresinden geçti. "gemini-flash-latest" (şu an 3.7) ise 13-33 sn
    // arasında oynadı ve sunucuda 45 sn'lik zaman aşımına düştü — en yeni model
    // bu iş için en yavaş ve en güvenilmezi, bu yüzden son çare olarak sonda.
    modelChain: ["gemini-3.6-flash", "gemini-3.5-flash", "gemini-flash-lite-latest", "gemini-flash-latest"],
    // Gemini'nin yeni modelleri yanıt vermeden önce uzun bir "düşünme"
    // aşaması yapıyor. Gerçek tarif isteğiyle ölçüldü (2026-10-18, 10 ürünlük
    // kiler): gemini-flash-latest varsayılan ayarlarla 31 sn / 62 sn / iki
    // kez 90 sn'lik zaman aşımı verdi — "bir çalışıp bir çalışmama"
    // şikayetinin asıl kaynağı buydu. reasoning_effort="low" bunu belirgin
    // biçimde kısaltıyor (3.6/3.5/lite için 3-7 sn); zincirdeki dört model de
    // parametreyi kabul ediyor (tek tek doğrulandı). .env >
    // AI_REASONING_EFFORT ile değiştirilebilir ("none" de çalışıyor).
    extraParams: { reasoning_effort: process.env.AI_REASONING_EFFORT || "low" },
  },
  // Gemini'nin tüm zinciri çöktüğünde (22.12.2026: dört model de 429/503/
  // yanıtsız) devreye giren yedek. Gerçek demo kileriyle (78 ürün) ölçüldü:
  // gpt-oss-120b 5,2 sn'de 3 tarif, üçü de malzeme filtresinden geçti, Türkçesi
  // düzgün. Eski varsayılan llama-3.3-70b-versatile artık Groq'ta yok (404).
  groq: {
    baseURL: "https://api.groq.com/openai/v1",
    apiKey: process.env.GROQ_API_KEY,
    modelChain: ["openai/gpt-oss-120b", "openai/gpt-oss-20b"],
    extraParams: { reasoning_effort: "low" },
  },
  openai: {
    baseURL: undefined,
    apiKey: process.env.OPENAI_API_KEY,
    modelChain: ["gpt-4.1-mini"],
    // reasoning_effort sadece OpenAI'ın muhakeme modellerinde geçerli —
    // gpt-4.1-mini gibi bir modele gönderilirse 400 döner, bu yüzden boş.
    extraParams: {},
  },
};

function listFromEnv(name) {
  const raw = process.env[name];
  if (!raw) return null;
  const list = raw.split(",").map((item) => item.trim()).filter(Boolean);
  return list.length ? list : null;
}

const primaryProviderName = AI_PROVIDER_PRESETS[AI_PROVIDER] ? AI_PROVIDER : "gemini";
const activeAiPreset = AI_PROVIDER_PRESETS[primaryProviderName];
// .env > AI_MODEL_CHAIN, virgülle ayrılmış bir liste olarak yukarıdaki
// varsayılan zincirin tamamını override edebilir (ör. farklı bir sıra ya
// da farklı modeller denemek için kod değişikliği gerekmesin diye).
const modelChain =
  listFromEnv("AI_MODEL_CHAIN") ||
  (process.env.AI_MODEL ? [process.env.AI_MODEL] : activeAiPreset.modelChain);

// Birincil sağlayıcının TÜM model zinciri başarısız olursa sırayla denenecek
// yedek sağlayıcılar. AI_FALLBACK_PROVIDERS (virgülle ayrılmış) verilmezse
// Groq varsayılan yedek; anahtarı tanımlı olmayan sağlayıcı sessizce atlanır,
// yani GROQ_API_KEY yoksa davranış eskisiyle aynı. "none" yedeği kapatır.
const fallbackProviderNames = (listFromEnv("AI_FALLBACK_PROVIDERS") || ["groq"]).filter(
  (name, index, all) =>
    name !== primaryProviderName && AI_PROVIDER_PRESETS[name] && all.indexOf(name) === index
);

const AI_PROVIDER_STAGES = [
  { name: primaryProviderName, ...activeAiPreset, modelChain },
  ...fallbackProviderNames
    .map((name) => ({
      name,
      ...AI_PROVIDER_PRESETS[name],
      modelChain:
        listFromEnv(`${name.toUpperCase()}_MODEL_CHAIN`) || AI_PROVIDER_PRESETS[name].modelChain,
    }))
    .filter((stage) => stage.apiKey),
];

module.exports = {
  // Bir ürün, son kullanma tarihine kaç gün kala "yakında bozulacak" sayılır
  EXPIRING_SOON_DAYS: 3,

  // Raf ömrü tablosunda eşleşme bulunamazsa kullanılacak varsayılan gün sayısı
  DEFAULT_SHELF_LIFE_DAYS: 7,

  // Fiş yükleme sırasında izin verilen maksimum dosya boyutu (MB)
  UPLOAD_MAX_FILE_SIZE_MB: 10,

  // Fiş yükleme sırasında izin verilen dosya türleri
  ALLOWED_UPLOAD_MIME_TYPES: [
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/pdf",
  ],

  // Tarif önerisinde, kilerde takip edilmese bile neredeyse her mutfakta
  // hazır bulunduğu varsayılan temel malzemeler. AI, tariflerinde SADECE
  // kilerdeki ürünleri ve bu listeyi kullanabilir — bkz. services/recipeAi.js
  // içindeki filterRecipesToAvailableIngredients.
  BASIC_PANTRY_STAPLES: ["tuz", "karabiber", "su", "sivi yag"],

  // Sistemin (parser'lar, raf ömrü hesaplama, özet gruplama) anlayabildiği
  // tek birim kümesi. Manuel ürün eklemede kullanıcı "Kg"/"litre" gibi farklı
  // yazımlar girerse services/productValidation.js bunu normalize edip bu
  // listeyle karşılaştırıyor.
  ALLOWED_UNITS: ["kg", "lt", "adet"],

  AI_PROVIDER,
  AI_BASE_URL: activeAiPreset.baseURL,
  AI_API_KEY: activeAiPreset.apiKey,
  // Geriye dönük uyumluluk için: zincirdeki İLK model. Yeni kod
  // AI_MODEL_CHAIN'i kullanmalı.
  AI_MODEL: modelChain[0],
  AI_MODEL_CHAIN: modelChain,
  // Model zincirinin TOPLAM süre bütçesi (ms) — bkz. services/aiModelFallback.js.
  // Her model kendi zaman aşımına kadar beklenirse, art arda yanıt vermeyen
  // birkaç model istemcinin 90 sn'lik bekleme süresini aşıyordu: uygulama
  // "zaman aşımı" derken sunucu hâlâ deniyordu. Bütçeler, istemci süresinden
  // AI dışındaki işler (tarif bağlantısı araması, OCR) için pay bırakır.
  AI_CHAIN_DEADLINE_MS: {
    recipes: 75 * 1000,
    receipt: 70 * 1000,
    // Raf ömrü tahmini ürün eklemeyi bekletir ve başarısız olursa varsayılan
    // güne düşer — tek bir zaman aşımından uzun beklemeye değmez.
    shelfLife: 20 * 1000,
  },
  // Her AI isteğine eklenen sağlayıcıya özel ek parametreler (ör. Gemini için
  // reasoning_effort) — çağıran servisler isteklerine bunu yayıyor.
  AI_EXTRA_PARAMS: activeAiPreset.extraParams || {},
  // Birincil + anahtarı tanımlı yedek sağlayıcılar, denenecekleri sırayla
  // (bkz. services/aiProviders.js).
  AI_PROVIDER_STAGES,

  // E-posta onayı henüz frontend'de karşılık bir ekranı olmadığı için
  // doğrudan backend'in kendi uç noktasına işaret ediyor (GET, tarayıcıda
  // açılınca JSON dönüyor — kabul edilebilir, kullanıcı sadece linke tıklayıp
  // onaylanıyor).
  APP_BASE_URL: process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || 4000}`,

  // Şifre sıfırlama linki ise gerçek bir form gerektiriyor (yeni şifreyi
  // girmek için), bu yüzden backend'e değil doğrudan Expo Go'da çalışan
  // uygulamaya (client/src/app/(auth)/reset-password.tsx) yönlendiriliyor.
  // "exp://<lan-ip>:8081" — Metro'nun QR ile bağlanmakta kullanılan aynı
  // adresi (bkz. client tarafındaki API_BASE_URL) — Wi-Fi ağı değişirse
  // burası da güncellenmeli.
  EXPO_APP_URL: process.env.EXPO_APP_URL || "exp://localhost:8081",
  EMAIL_TOKEN_EXPIRES_MS: 24 * 60 * 60 * 1000, // 24 saat
  PASSWORD_RESET_TOKEN_EXPIRES_MS: 60 * 60 * 1000, // 1 saat

  EMAIL_USER: process.env.EMAIL_USER,
  EMAIL_APP_PASSWORD: process.env.EMAIL_APP_PASSWORD,
  // Bulutta (ör. Render'ın ücretsiz planı) giden SMTP bağlantıları engelli
  // olduğundan Gmail SMTP çalışmaz. BREVO_API_KEY tanımlıysa e-postalar
  // Brevo'nun HTTPS API'si üzerinden gönderilir; tanımlı değilse yerelde
  // olduğu gibi Gmail SMTP kullanılır (bkz. services/email.js).
  // EMAIL_FROM, Brevo'da doğrulanmış gönderen adresi olmalı.
  BREVO_API_KEY: process.env.BREVO_API_KEY,
  EMAIL_FROM: process.env.EMAIL_FROM || process.env.EMAIL_USER,
  // Giden e-postalarda gösterilen gönderen adı — kişisel/proje adı değil,
  // markanın kendisi ("Tazelyx") olsun diye ayrı bir config değeri.
  EMAIL_SENDER_NAME: process.env.EMAIL_SENDER_NAME || "Tazelyx",

  // Tarif önerilerinin yanına GERÇEK bir kaynak linki eklemek için
  // (bkz. services/recipeSearch.js) — Tavily'nin ücretsiz kotası (ayda 1000
  // arama) bu projenin ölçeği için yeterli olmalı. Anahtar yoksa özellik
  // sessizce devre dışı kalır (tarifler linksiz gösterilir, hata vermez).
  TAVILY_API_KEY: process.env.TAVILY_API_KEY,

  // Kullanıcı başına istek sınırları: OCR ve AI çağrıları ücretli/kotalı
  // dış servislere gidiyor. Sunucu internete açıldığında tek bir hesabın
  // (ya da çalınmış bir token'ın) bu kotaları tüketmesini engeller. Normal
  // kullanımda (günde birkaç fiş, birkaç tarif isteği) hiç devreye girmez.
  USER_RATE_LIMITS: {
    receiptUpload: { windowMs: 60 * 60 * 1000, max: 20 },
    recipeSuggest: { windowMs: 60 * 60 * 1000, max: 15 },
  },

  // Tüm kullanıcılar toplamında günlük tavan (bkz. services/dailyQuota.js).
  // Çok sayıda hesap açılarak kotaların/ücretin şişirilmesine karşı; normal
  // kullanımda dolmaz. Render panelinden ortam değişkeniyle değiştirilebilir.
  GLOBAL_DAILY_LIMITS: {
    receiptUpload: positiveIntFromEnv("DAILY_RECEIPT_LIMIT", 100),
    recipeSuggest: positiveIntFromEnv("DAILY_RECIPE_LIMIT", 300),
    shelfLifeAi: positiveIntFromEnv("DAILY_SHELF_LIFE_AI_LIMIT", 300),
  },

  // İsraf Skoru: üstel-sönümlü ağırlıklı oran modelinin sönüm katsayısı
  // (~15 günlük yarı ömre denk geliyor) — bkz. services/wasteScore.js
  WASTE_SCORE_DECAY: 0.955,

  // Kurtarma bonusu: ürün bozulmadan hemen önce tüketilirse ana skora
  // eklenen küçük ek puan (olay başına), toplamda sınırlı bir tavanla.
  RESCUE_BONUS_PER_EVENT: 0.5,
  RESCUE_BONUS_CAP: 5,

  // Tüketim hızı tahmini (bkz. services/consumptionPrediction.js): bir
  // ürün, tahmini kalan gün sayısı bu değere eşit veya altına düştüğünde
  // "tükenmek üzere" sayılır.
  RUNNING_LOW_DAYS: 1,

  // Güvenilir bir tüketim hızı hesaplayabilmek için bir ürünün en az kaç
  // gündür gözlemleniyor (ilk tüketim/miktar-azaltma logundan bugüne)
  // olması gerektiği — çok yeni eklenmiş bir ürün için tek bir olaydan
  // abartılı bir hız çıkarılmasın diye.
  MIN_CONSUMPTION_OBSERVATION_DAYS: 2,
};
