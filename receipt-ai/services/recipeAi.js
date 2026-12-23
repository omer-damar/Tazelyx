const config = require("../config");
const { normalizeProductName } = require("./shelfLife");
const {
  createChatCompletionAcrossProviders,
  getAiSource,
  formatAiSource,
} = require("./aiModelFallback");
const { createAiStages } = require("./aiProviders");

// AI sağlayıcısı config.js üzerinden (AI_PROVIDER ile) seçiliyor. Gemini/Groq
// ikisi de OpenAI-uyumlu bir endpoint sunduğu için, sağlayıcı değişse bile
// bu dosyanın geri kalanı (şema doğrulama, hata ayrıştırma, malzeme filtresi)
// hiç değişmeden çalışmaya devam ediyor.
// Birincil sağlayıcı + (anahtarı varsa) yedek sağlayıcı istemcileri — bkz.
// services/aiProviders.js.
//
// Zayıf/yavaş ağlarda (ör. telefon hotspot'u) BAŞARILI bir çağrının bile
// 25-30 sn sürdüğü ölçüldü — 30 sn'lik bir zaman aşımı bu durumda başarılı
// olacak bir çağrıyı bile tam sınırda kesiyordu. 45 sn'ye çıkarıldı; aksi
// halde AI servisi beklenenden yavaş yanıt verirse istek süresiz asılı
// kalabilir. SDK'nın kendi tekrar denemeleri kapalı: aiModelFallback.js
// sıradaki modele geçiyor, ikisi üst üste binince (4 model x 3 deneme)
// süre istemcinin bekleme süresini aşıyordu (gerçek kullanıcı raporu).
const aiStages = createAiStages({ timeout: 45 * 1000 });

// Bu sistem promptu, "Akıllı Kiler" projesinin asıl amacına (kilerdeki
// ürünleri bozulmadan önce değerlendirip gıda israfını azaltmak) göre
// tasarlandı. Detaylı kurallar (sadece stoktakileri kullan, çeşitlilik,
// çıktı şeması vb.) her istek için routes/recipes.js > buildRecipePrompt()
// içinde ayrıca veriliyor; burada sadece kalıcı persona/üslup tanımlanıyor.
const SYSTEM_PROMPT =
  "Sen, Türkiye'nin en çok kullanılan yemek tarifi sitelerindeki " +
  "(ör. Nefis Yemek Tarifleri) tarzında yazan, deneyimli bir Türk ev " +
  "aşçısı gibi davranan bir mutfak asistanısın. Amacın, kullanıcının " +
  "kilerindeki ürünleri iyi değerlendirerek gıda israfını azaltmasına " +
  "yardımcı olmak. Türkçeyi bir çeviri motoru gibi değil, gerçek bir Türk " +
  "aşçının yazdığı gibi doğal ve akıcı kullanırsın; ölçüleri su bardağı/" +
  "yemek kaşığı/çay kaşığı gibi Türk mutfağında alışılmış, pratik " +
  "birimlerle verirsin; gerçekçi pişirme süre ve yöntemlerine sadık " +
  "kalırsın. Cevabın SADECE JSON formatında olmalı, başka açıklama ekleme.";

class InvalidAiResponseError extends Error {
  constructor(reason) {
    super(`AI yanıtı beklenen formatta değil: ${reason}`);
    this.name = "InvalidAiResponseError";
  }
}

// AI'dan dönen yanıtın şeması burada doğrulanır — model beklenmedik bir
// yapı dönerse (recipes eksik, ingredients dizisi yerine düz metin vb.)
// bu, frontend'e gitmeden önce yakalanır.
function isValidRecipesPayload(payload) {
  return (
    payload &&
    Array.isArray(payload.recipes) &&
    payload.recipes.length > 0 &&
    payload.recipes.every(
      (recipe) =>
        recipe &&
        typeof recipe.title === "string" &&
        typeof recipe.description === "string" &&
        typeof recipe.category === "string" &&
        typeof recipe.servings === "string" &&
        Array.isArray(recipe.ingredients) &&
        recipe.ingredients.every((item) => typeof item === "string") &&
        // Sihirbazdaki "birkaç eksik olabilir" modu için; eski yanıtlarda yok.
        (recipe.missingIngredients === undefined ||
          (Array.isArray(recipe.missingIngredients) &&
            recipe.missingIngredients.every((item) => typeof item === "string"))) &&
        Array.isArray(recipe.steps) &&
        typeof recipe.estimatedTime === "string" &&
        typeof recipe.tip === "string"
    )
  );
}

// Besin değerleri yapay zekânın TAHMİNİ; uygulamada da öyle yazıyor.
// Model eskiden porsiyon başı değeri kendisi veriyordu ve bölmeyi sık sık
// atlıyordu (gerçek örnek, 23.12.2026: 2 kişilik, 300 g tavuklu tarifte
// porsiyon başına 90 g protein; 300 g tavuğun tamamında ~70 g var). Bu
// yüzden porsiyon sayısı ayrı isteniyor, bölmeyi sunucu yapıyor.
// Tarifin toplamını da model değil sunucu hesaplıyor: model her malzemeyi
// gramıyla ayrı bir satırda veriyor (nutritionBreakdown), sunucu satırları
// topluyor. Tek bir toplam istendiğinde model pirinç, makarna ve yağı
// sistematik olarak eksik sayıyordu; aynı kilerlerle yapılan karşılaştırmada
// (23.12.2026, gemini-flash-lite) kalori hatası ortalama %20'den %8'e indi.
// Saçma bir tahmin göstermemek için porsiyon başı değer iki kontrolden
// geçer, biri tutmazsa besin bölümü hiç gösterilmez:
//   1) her değer bir ev yemeği porsiyonu için makul aralıkta olmalı,
//   2) kalori, makrolardan hesaplanan enerjiyle (4/4/9 kcal/g) en fazla
//      %25 (küçük değerlerde 60 kcal) farklı olabilir.
const NUTRITION_LIMITS = { calories: [10, 1500], protein: [0, 80], carbs: [0, 200], fat: [0, 100] };
const MAX_SERVING_COUNT = 12;

// Modeller sayıyı bazen birimiyle ya da Türkçe ondalıkla yazıyor ("350 kcal",
// "12,5 g"); bunlar da kabul edilir. Sayı içermeyen metin NaN olur.
function toNutritionNumber(raw) {
  if (typeof raw === "number") return raw;
  if (typeof raw !== "string") return NaN;
  const match = raw.replace(",", ".").match(/-?\d+(\.\d+)?/);
  return match ? Number(match[0]) : NaN;
}

// Besin bölümünün neden gösterilmediğini döndürür (yoksa null). Sunucu logu
// için: modelin hangi biçimde yanıt verdiğini sonradan görebilmek gerekiyor.
function nutritionRejectReason(nutrition) {
  if (!nutrition || typeof nutrition !== "object") return "alan yok";
  for (const [key, [min, max]] of Object.entries(NUTRITION_LIMITS)) {
    const value = toNutritionNumber(nutrition[key]);
    if (!Number.isFinite(value)) return `${key} sayı değil`;
    if (value < min || value > max) return `${key} aralık dışı`;
  }
  return null;
}

function sanitizeNutrition(nutrition) {
  if (nutritionRejectReason(nutrition)) return null;
  const values = {};
  for (const key of Object.keys(NUTRITION_LIMITS)) {
    const value = toNutritionNumber(nutrition[key]);
    values[key] = key === "calories" ? Math.round(value) : Math.round(value * 10) / 10;
  }
  const fromMacros = 4 * values.protein + 4 * values.carbs + 9 * values.fat;
  const tolerance = Math.max(60, values.calories * 0.25);
  if (Math.abs(values.calories - fromMacros) > tolerance) return null;
  return values;
}

// Porsiyon sayısı önce servingCount alanından, yoksa "2-3 kişilik" gibi
// servings metninden (aralıkta büyük sayı) okunur.
function servingCountOf(recipe) {
  const declared = toNutritionNumber(recipe.servingCount);
  const fromText = (String(recipe.servings ?? "").match(/\d+/g) || []).map(Number);
  const fromTextMax = fromText.length ? Math.max(...fromText) : NaN;
  const count = Number.isFinite(declared) ? declared : fromTextMax;
  if (!Number.isInteger(count) || count < 1 || count > MAX_SERVING_COUNT) return null;
  return count;
}

// Saf yağ ~9 kcal/g; bundan yoğun bir satır birim hatasıdır (ör. 10 g yağa
// 900 kcal). Küçük miktarlardaki yuvarlama için 5 kcal pay bırakılır.
const MAX_KCAL_PER_GRAM = 9.5;

// { total, reason }: malzeme satırlarının toplamı ya da neden toplanamadığı.
// Bozuk bir satır atlanmaz, tüm döküm reddedilir: atlanan satır (çoğunlukla
// yağ gibi kalorisi yüksek bir malzeme) toplamı sessizce düşürürdü.
function totalFromBreakdown(breakdown) {
  if (!Array.isArray(breakdown) || breakdown.length === 0) return { total: null, reason: "döküm yok" };
  const total = Object.fromEntries(Object.keys(NUTRITION_LIMITS).map((key) => [key, 0]));
  for (const [index, row] of breakdown.entries()) {
    if (!row || typeof row !== "object") return { total: null, reason: `${index + 1}. satır geçersiz` };
    for (const key of Object.keys(total)) {
      const value = toNutritionNumber(row[key]);
      if (!Number.isFinite(value) || value < 0) return { total: null, reason: `${index + 1}. satırda ${key} geçersiz` };
      total[key] += value;
    }
    const grams = toNutritionNumber(row.grams);
    if (grams > 0 && toNutritionNumber(row.calories) > grams * MAX_KCAL_PER_GRAM + 5) {
      return { total: null, reason: `${index + 1}. satırda kalori gramına göre fazla` };
    }
  }
  return { total, reason: null };
}

// { nutrition, reason }: porsiyon başı değer ya da gösterilmeme nedeni.
function perServingNutrition(recipe) {
  const { total, reason: breakdownReason } = totalFromBreakdown(recipe.nutritionBreakdown);
  if (!total) return { nutrition: null, reason: breakdownReason };
  const count = servingCountOf(recipe);
  if (!count) return { nutrition: null, reason: "porsiyon sayısı yok" };
  const perServing = {};
  for (const key of Object.keys(NUTRITION_LIMITS)) {
    perServing[key] = toNutritionNumber(total[key]) / count;
  }
  const nutrition = sanitizeNutrition(perServing);
  const reason = nutrition ? null : nutritionRejectReason(perServing) || "kalori makrolarla tutarsız";
  return { nutrition, reason };
}

async function generateRecipeSuggestions(prompt) {
  const response = await createChatCompletionAcrossProviders(aiStages, {
    messages: [
      {
        role: "system",
        content: SYSTEM_PROMPT,
      },
      {
        role: "user",
        content: prompt,
      },
    ],
    temperature: 0.7,
    // Kontrolsüz/aşırı uzun yanıtları (ve gereksiz maliyeti) önlemek için bir
    // üst sınır var. Gemini gibi bazı sağlayıcılar görünür çıktıdan önceki iç
    // muhakeme (reasoning) token'larını da bu bütçeden harcar, bu yüzden
    // düşük bir değer 3 tam tarif üretilmeden "length" ile yarıda kesilmeye
    // yol açar.
    max_tokens: 8000,
    response_format: { type: "json_object" },
    // Sağlayıcıya özel ek parametreler (Gemini için reasoning_effort: "low" —
    // aksi halde "düşünme" aşaması 30-90+ sn sürebiliyor, bkz. config.js)
    // her sağlayıcıya ayrı ayrı aiModelFallback.js'te ekleniyor.
  }, { deadlineMs: config.AI_CHAIN_DEADLINE_MS.recipes, service: "recipes" });

  const content = response.choices[0].message.content;

  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new InvalidAiResponseError("yanıt geçerli bir JSON değil");
  }

  // Groq'taki gpt-oss-20b nesneyi bazen tek elemanlı bir diziye sarıyor
  // ([{"recipes": [...]}]); geçerli bir yanıtı bu yüzden reddetmeyelim.
  if (Array.isArray(parsed) && parsed.length === 1) parsed = parsed[0];

  if (!isValidRecipesPayload(parsed)) {
    throw new InvalidAiResponseError("recipes alanı eksik veya beklenen alanları içermiyor");
  }

  for (const recipe of parsed.recipes) {
    const { nutrition, reason } = perServingNutrition(recipe);
    if (!nutrition) {
      const raw = { servingCount: recipe.servingCount, servings: recipe.servings, nutritionBreakdown: recipe.nutritionBreakdown };
      console.warn(`Besin değeri gösterilmeyecek (${reason}): "${recipe.title}" ${JSON.stringify(raw)}`);
    }
    recipe.nutrition = nutrition;
    delete recipe.nutritionBreakdown;
    delete recipe.servingCount;
  }

  // Uygulamada "hangi model üretti" notu için (bkz. routes/recipes.js).
  parsed.aiModel = formatAiSource(getAiSource(response));
  return parsed;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// name'in text içinde TAM KELİME (ya da kelime öbeği) olarak geçip
// geçmediğini kontrol eder — alt-dizge olarak değil. Bu, "su" (temel
// malzeme) anahtarının "sucuk"/"susam"/"sumak" gibi alakasız kelimelerin
// İÇİNDE yakalanmasını engelliyor. Bilinen tek istisna: "su bardağı" gibi
// çok yaygın bir Türk mutfağı ölçü birimi de kelime olarak "su" içeriyor —
// bu durumda "su" gerçekten bir kelime olarak geçtiği için (ölçü birimi
// olsa bile) staple sayılması kabul edilebilir bir sınır durumu, derin bir
// birim ayrıştırması bu projenin kapsamı dışında.
function nameAppearsAsWholeWord(text, name) {
  return new RegExp(`\\b${escapeRegExp(name)}\\b`).test(text);
}

// client/src/lib/categorize.ts'teki SUFFIX_TOLERANCE ile aynı fikir: Türkçe
// eklemeli bir dil, "salça" tabanı metinde "salçası" (iyelik eki) olarak
// geçebiliyor — bu ekin sonuna kadar \b...\b ile arasak "salca" ile "salcasi"
// arasında (aralarında boşluk olmadığı için) hiç kelime sınırı bulunmaz,
// eşleşme kaçar. 2 karaktere kadar ek toleransı, asıl kelimeyi bozmadan bu
// yaygın ekleri (-sı/-si/-ı/-i/-lı vb.) yutuyor.
const SUFFIX_TOLERANCE = 2;

function nameAppearsAsWholeWordWithSuffixTolerance(text, name) {
  return new RegExp(`\\b${escapeRegExp(name)}\\w{0,${SUFFIX_TOLERANCE}}\\b`).test(text);
}

// Ters yön: kısa malzeme adı ("salça") ÜRÜN ADININ içinde aranırken yalnızca
// iyelik/belirtme eki kabul edilir ("domates salçası", "maden suyu"), her
// 2 harflik uzantı değil. Gerçek olay (22.12.2026): "Su" malzemesi kilerdeki
// "süt" ile eşleşti (su + "t"); tarif kartı sütü kurtardığını söyledi ve
// "Bu tarifi yaptım" süt düşmeyi önerebiliyordu. Aynı açık "tuz" → "tuzlu
// fıstık", "un" → "unlu mamul" için de vardı. (Metin ASCII'ye indirilmiş
// olduğundan ı/i ve u/ü aynı harf.)
const POSSESSIVE_SUFFIX = "(?:s?[iu]|y[iu])?";

function nameAppearsInProductName(normalizedProductName, name) {
  return new RegExp(`\\b${escapeRegExp(name)}${POSSESSIVE_SUFFIX}\\b`).test(normalizedProductName);
}

// Malzeme satırının başındaki miktar/ölçü kısmını ve parantez içi notları
// atıp asıl malzeme adını bırakır: "2 adet yumurta" -> "yumurta",
// "1 yemek kaşığı tereyağı" -> "tereyagi", "200 g un, elenmiş" -> "un".
// Gerçek olay (22.12.2026): kilerde "L Boy 15'Li Yumurta" varken "2 adet
// yumurta" satırı eşleşmiyordu (ürün adı satırın, satır da ürün adının
// içinde geçmiyor) — tarif ya eleniyor ya da yumurta "eksik" görünüyordu.
const LEADING_MEASURE_WORDS = [
  "su bardagi", "cay bardagi", "yemek kasigi", "tatli kasigi", "cay kasigi",
  "orta boy", "buyuk boy", "kucuk boy", "bardak", "kasik", "fincan", "kase",
  "adet", "tane", "gram", "gr", "g", "kg", "kilo", "ml", "lt", "litre",
  "tutam", "dilim", "demet", "dis", "paket", "kutu", "avuc", "porsiyon",
  "yarim", "ceyrek", "bir", "iki", "uc", "dort", "bes", "alti", "birkac",
  "biraz", "buyuk", "orta", "kucuk",
].sort((a, b) => b.length - a.length);

// Modeller miktarı bazen ada sonradan ekliyor: "Pul biber - 1 çay kaşığı".
const TRAILING_DETAIL = /\s[-–—:]\s/;

function coreIngredientName(ingredientText) {
  let text = normalizeProductName(String(ingredientText).split(TRAILING_DETAIL)[0])
    .replace(/\([^)]*\)/g, " ")
    .replace(/[½¼¾⅓⅔]/g, " ")
    .split(/,\s/)[0]
    .replace(/\s{2,}/g, " ")
    .trim();

  let changed = true;
  while (changed && text) {
    changed = false;
    const number = text.match(/^\d+(?:[.,/-]\d+)?\s*/);
    if (number) {
      text = text.slice(number[0].length);
      changed = true;
      continue;
    }
    const word = LEADING_MEASURE_WORDS.find((w) => text.startsWith(`${w} `));
    if (word) {
      text = text.slice(word.length + 1);
      changed = true;
    }
  }
  return text.trim();
}

// Eksik malzemenin alışveriş listesine de gidecek, okunur adı: miktar ve
// açıklamalar atılır, yazım (Türkçe harfler, büyük harf) korunur.
// "Pul biber - 1 çay kaşığı" -> "Pul biber", "2 yemek kaşığı bal" -> "bal".
function missingIngredientLabel(ingredientText) {
  const head = String(ingredientText)
    .split(TRAILING_DETAIL)[0]
    .replace(/\([^)]*\)/g, " ")
    .split(/,\s/)[0]
    .replace(/\s{2,}/g, " ")
    .trim();
  const words = head.split(" ");
  const core = coreIngredientName(head);
  // Baştaki miktar sözcüklerini, kalan kısım asıl adla eşleşene kadar at.
  while (words.length > 1 && normalizeProductName(words.join(" ")) !== core) {
    words.shift();
  }
  const label = words.join(" ").trim();
  return label.length >= 2 ? label : String(ingredientText).trim();
}

// AI'ya "sadece kilerdekileri kullan" desek de, modeller bazen elimizde
// olmayan bir malzemeyi (ör. "1 adet limon") tarife dahil edebiliyor. Prompt
// tek başına yeterli bir güvence değil; bu yüzden dönen her tarifin
// malzemelerini kilerdeki ürünlerle (+ temel mutfak malzemeleriyle)
// karşılaştırıp uymayanları eliyoruz.
function ingredientIsAvailable(ingredientText, normalizedProductNames) {
  const normalizedIngredient = normalizeProductName(ingredientText);

  const isStaple = config.BASIC_PANTRY_STAPLES.some((staple) =>
    nameAppearsAsWholeWord(normalizedIngredient, staple)
  );
  if (isStaple) return true;

  // İKİ yönlü kontrol: kilerdeki ürün adı malzeme metninde geçiyor mu, YA DA
  // malzeme metni kilerdeki ürün adının içinde geçiyor mu. Daha önceki bir
  // düzeltme ters yönü (malzeme, ürünün İÇİNDE mi) "yanlış pozitif" gerekçesiyle
  // tamamen kaldırmıştı, ama gerçek kullanımda bunun etkisi tam tersiydi:
  // kiler ürünleri genelde fiş OCR'ından gelen spesifik/markalı isimler
  // ("domates salçası"), AI'nın yazdığı malzemeler ise genelde kısa/jenerik
  // terimler ("salça") — ters yön olmadan kilerde gayet mevcut bir ürün bile
  // tarifi elemeye yetiyordu (bkz. kullanıcı raporu, gerçek cihazda "uygun
  // tarif bulunamadı"). Tam kelime + (ters yönde yalnızca iyelik eki) "su" →
  // "sucuk"/"süt" gibi asılsız eşleşmeleri önlüyor, iki yönü birden açmak güvenli.
  return normalizedProductNames.some((productName) =>
    ingredientMatchesProduct(ingredientText, productName)
  );
}

// Tek bir malzeme satırı, kilerdeki tek bir ürünle (normalize edilmiş adıyla)
// eşleşiyor mu — hem tam satırla hem miktarı ayıklanmış asıl adla, iki yönlü.
// "Bu tarifi yaptım"da hangi ürünün kilerden düşüleceğini bulmak için de
// kullanılıyor (bkz. services/recipeCooking.js).
// Bir ürünün PARÇASI olan malzemeler: "yumurta sarısı", "limon suyu",
// "tavuk göğsü"... Kilerde "L Boy 15'li Yumurta" varken "yumurta sarısı"
// eksik sayılıyordu (gerçek örnek, 22.12.2026, terbiyeli çorba). Sondaki
// parça kelimesi atılınca kalan ad ("yumurta") ürünle karşılaştırılır.
const INGREDIENT_PART_WORDS = [
  "sarisi", "aki", "beyazi", "suyu", "kabugu", "rendesi", "dilimi", "dilimleri",
  "disi", "disleri", "yapragi", "yapraklari", "gogsu", "butu", "baget", "kanadi",
  "kanatlari", "incik", "fileto", "eti",
];

// Aynı ürün için kullanılan farklı adlar: malzemede ve kiler ürününde aynı
// gruptan birer kelime geçiyorsa eşleşir ("kuşbaşı tavuk" ↔ "Bütün Piliç").
const INGREDIENT_SYNONYM_GROUPS = [["tavuk", "pilic"]];

function sharesSynonymGroup(text, normalizedProductName) {
  return INGREDIENT_SYNONYM_GROUPS.some(
    (group) =>
      group.some((word) => nameAppearsAsWholeWordWithSuffixTolerance(text, word)) &&
      group.some((word) => nameAppearsAsWholeWordWithSuffixTolerance(normalizedProductName, word))
  );
}

function ingredientNameVariants(core) {
  const variants = [core];
  const words = core.split(" ");
  if (words.length > 1 && INGREDIENT_PART_WORDS.includes(words[words.length - 1])) {
    const base = words.slice(0, -1).join(" ");
    if (base.length >= 2) variants.push(base);
  }
  return variants;
}

function ingredientMatchesProduct(ingredientText, normalizedProductName) {
  const normalizedIngredient = normalizeProductName(ingredientText);
  const core = coreIngredientName(ingredientText);
  const candidates = core.length >= 2 && core !== normalizedIngredient
    ? [normalizedIngredient, ...ingredientNameVariants(core)]
    : ingredientNameVariants(normalizedIngredient);

  if (core.length >= 2 && sharesSynonymGroup(core, normalizedProductName)) return true;

  return candidates.some(
    (candidate) =>
      nameAppearsAsWholeWordWithSuffixTolerance(candidate, normalizedProductName) ||
      nameAppearsInProductName(normalizedProductName, candidate)
  );
}

function mentions(text, name) {
  const a = normalizeProductName(text);
  const b = normalizeProductName(name);
  if (!a || !b) return false;
  return (
    nameAppearsAsWholeWordWithSuffixTolerance(a, b) ||
    nameAppearsInProductName(b, a)
  );
}

// allowMissing (sihirbazdaki "birkaç eksik olabilir" modu): kilerde olmayan
// malzemeye en fazla maxMissing tane izin verilir. Eksik listesini modelin
// beyanına bırakmıyoruz, malzemelerden KENDİMİZ çıkarıyoruz: kilerde olmayan
// her malzeme, modelin missingIngredients'taki kısa adıyla (ör. "limon")
// eşleşirse o adla, eşleşmezse malzeme satırının kendisiyle eksik sayılır.
// Model kilerde OLAN bir şeyi eksik diye yazdıysa o ad listeden atılır.
// Diğer modlarda davranış eskisiyle aynı: tek bir eksik malzeme tarifi eler.
function filterRecipesToAvailableIngredients(
  recipesPayload,
  productNames,
  { allowMissing = false, maxMissing = 3 } = {}
) {
  const normalizedProductNames = productNames.map(normalizeProductName);
  const compliantRecipes = [];

  for (const recipe of recipesPayload.recipes) {
    const unavailable = recipe.ingredients.filter(
      (ingredient) => !ingredientIsAvailable(ingredient, normalizedProductNames)
    );

    if (!allowMissing) {
      if (unavailable.length === 0) compliantRecipes.push({ ...recipe, missingIngredients: [] });
      continue;
    }

    const declared = (recipe.missingIngredients || []).filter(
      (name) => !ingredientIsAvailable(name, normalizedProductNames)
    );
    const missing = [];
    for (const ingredient of unavailable) {
      const label =
        declared.find((name) => mentions(ingredient, name)) || missingIngredientLabel(ingredient);
      if (!missing.includes(label)) missing.push(label);
    }

    // Model bazen eksik malzemeyi yalnızca missingIngredients'a yazıp
    // malzeme listesine koymayı unutuyor (gerçek örnek, 22.12.2026: "soya
    // sos" eksik diye bildirildi ama malzemelerde yoktu; ekranda hiçbir
    // eksik görünmedi). Böyle bir ad malzeme listesine eklenir ve eksik sayılır.
    const ingredients = [...recipe.ingredients];
    for (const name of declared) {
      if (!ingredients.some((ingredient) => mentions(ingredient, name))) {
        ingredients.push(name);
        if (!missing.includes(name)) missing.push(name);
      }
    }

    if (missing.length <= maxMissing) {
      compliantRecipes.push({ ...recipe, ingredients, missingIngredients: missing });
    }
  }

  return { recipes: compliantRecipes };
}

module.exports = {
  ingredientMatchesProduct,
  sanitizeNutrition,
  perServingNutrition,
  totalFromBreakdown,
  coreIngredientName,
  missingIngredientLabel,
  generateRecipeSuggestions,
  filterRecipesToAvailableIngredients,
  InvalidAiResponseError,
};
