// Tarif önerisi isteğinin seçenekleri (öğün, malzeme modu, süre, kişi sayısı)
// ve bunlara göre AI'ya gönderilen istem metni. Uygulamadaki tarif
// sihirbazı seçimleri GET /api/recipes/suggest?meal=...&mode=... olarak
// gönderiyor; parametre verilmezse eski davranış sürer (herhangi bir öğün,
// tarihi yaklaşanlara öncelik, yalnızca kilerdekiler).

const MEALS = {
  any: {
    label: "Fark etmez",
    task:
      "Bu malzemelerle BİRBİRİNDEN FARKLI 3 tarif öner — üçü de aynı pişirme " +
      "yöntemini (ör. üçü de sote/kavurma) kullanan benzer tarifler olmasın; " +
      "mümkünse çorba/sulu yemek, fırın/kavurma tarzı ana yemek ve hızlı/pratik " +
      "bir seçenek gibi farklı yemek türlerinden seç.",
  },
  breakfast: {
    label: "Kahvaltılık",
    task:
      "Kullanıcı KAHVALTI için öneri istiyor. Türk kahvaltısına uygun, " +
      "birbirinden farklı 3 kahvaltılık tarif öner (ör. yumurtalı bir yemek, " +
      "kahvaltılık bir hamur işi/tost/börek, bir kahvaltılık sos/ezme ya da " +
      "pratik bir tabak). Ana yemek ya da tatlı önerme.",
  },
  soup: {
    label: "Çorba",
    task:
      "Kullanıcı ÇORBA istiyor. Birbirinden farklı 3 çorba tarifi öner " +
      "(ör. bir sebze/bakliyat çorbası, bir kremalı/terbiyeli çorba, bir " +
      "pratik çorba). Çorba dışında bir şey önerme.",
  },
  main: {
    label: "Ana yemek",
    task:
      "Kullanıcı ANA YEMEK istiyor. Birbirinden farklı 3 ana yemek tarifi öner; " +
      "üçü de aynı pişirme yöntemini kullanmasın (ör. bir fırın yemeği, bir " +
      "tencere/sulu yemek, bir sote/tava yemeği). Çorba, salata ya da tatlı önerme.",
  },
  salad: {
    label: "Salata / Meze",
    task:
      "Kullanıcı SALATA veya MEZE istiyor. Birbirinden farklı 3 salata/meze " +
      "tarifi öner. Sıcak ana yemek ya da tatlı önerme.",
  },
  snack: {
    label: "Atıştırmalık",
    task:
      "Kullanıcı ATIŞTIRMALIK/APERATİF istiyor. Hızlı hazırlanan, birbirinden " +
      "farklı 3 atıştırmalık tarif öner. Ağır ana yemek önerme.",
  },
  dessert: {
    label: "Tatlı",
    task:
      "Kullanıcı TATLI istiyor. Birbirinden farklı 3 tatlı tarifi öner " +
      "(ör. bir sütlü tatlı, bir meyveli tatlı, bir pratik/fırınsız tatlı). " +
      "Tuzlu yemek önerme.",
  },
  menu: {
    label: "Tam menü",
    task:
      "Kullanıcı TAM BİR MENÜ istiyor. Birbiriyle uyumlu, aynı sofrada " +
      "sunulacak 3 tarif öner: 1) bir çorba ya da başlangıç, 2) bir ana yemek, " +
      "3) ana yemeğin yanına bir salata/meze ya da tatlı. Tarifleri bu sırayla " +
      "ver; aynı malzemeyi üç tarifte de ana malzeme yapma.",
  },
};

const MODES = {
  // Eski varsayılan davranış.
  expiring: { label: "Tarihi yaklaşanları kurtar", allowsMissing: false },
  pantry: { label: "Sadece kilerimdekiler", allowsMissing: false },
  flexible: { label: "Birkaç eksik olabilir", allowsMissing: true },
};

const MAX_MISSING_INGREDIENTS = 3;
const ALLOWED_MAX_MINUTES = [15, 30, 60];
const MAX_SERVINGS = 8;

class InvalidRecipeOptionsError extends Error {
  constructor(message) {
    super(message);
    this.name = "InvalidRecipeOptionsError";
  }
}

function parseRecipeOptions(query = {}) {
  const meal = query.meal ? String(query.meal) : "any";
  if (!MEALS[meal]) throw new InvalidRecipeOptionsError("Geçersiz öğün seçimi.");

  const mode = query.mode ? String(query.mode) : "expiring";
  if (!MODES[mode]) throw new InvalidRecipeOptionsError("Geçersiz malzeme seçimi.");

  let maxMinutes = null;
  if (query.maxMinutes !== undefined && query.maxMinutes !== "") {
    maxMinutes = Number(query.maxMinutes);
    if (!ALLOWED_MAX_MINUTES.includes(maxMinutes)) {
      throw new InvalidRecipeOptionsError("Geçersiz süre seçimi.");
    }
  }

  let servings = null;
  if (query.servings !== undefined && query.servings !== "") {
    servings = Number(query.servings);
    if (!Number.isInteger(servings) || servings < 1 || servings > MAX_SERVINGS) {
      throw new InvalidRecipeOptionsError("Kişi sayısı 1 ile 8 arasında olmalı.");
    }
  }

  return { meal, mode, maxMinutes, servings };
}

function ingredientRules(mode) {
  const quantityRule =
    "Belirtilen miktarların gerçekçi bir porsiyon için yeterli olup olmadığını " +
    "dikkate al; bir malzeme çok az miktardaysa (ör. 1 adet biber, 0.1 kg soğan) " +
    "o tarifte ana malzeme değil, tamamlayıcı/az miktarda kullanılan bir " +
    "malzeme olarak öner.";

  if (mode === "flexible") {
    return [
      "Tarifleri yukarıdaki listeyi TEMEL alarak kur; malzemelerin çoğu listeden gelsin.",
      `Her tarifte listede OLMAYAN en fazla ${MAX_MISSING_INGREDIENTS} malzeme ` +
        "kullanabilirsin (tuz, karabiber, su ve sıvı yağ zaten var sayılır, eksik " +
        "sayılmaz). Listede olmayan her malzemeyi, o tarifin missingIngredients " +
        "dizisine kısa adıyla (ör. \"limon\", \"krema\") MUTLAKA yaz; aynı " +
        "malzeme miktarıyla birlikte ingredients listesinde de yer almalı. Listede " +
        "olan bir malzemeyi missingIngredients'a yazma.",
      "Kullanıcı bu modu, kilerine birkaç malzeme ekleyerek daha zengin tarifler " +
        "görmek için seçti: önerdiğin tariflerden EN AZ BİRİ, kilerde olmayan 1-2 " +
        "malzemeyle zenginleştirilmiş olsun.",
      "Mümkünse bozulma tarihi yakın olan ürünleri de değerlendir.",
      quantityRule,
    ];
  }

  const rules = [
    "SADECE yukarıdaki listede olan malzemeleri kullan. Tuz, karabiber, su ve " +
      "sıvı yağ dışında, listede OLMAYAN HİÇBİR malzemeyi tarife dahil etme — " +
      "eksik malzeme isteme, \"şunu da eklerseniz\" gibi öneri de yapma. " +
      "missingIngredients her tarifte boş dizi ([]) olsun.",
  ];
  if (mode === "expiring") {
    rules.push(
      "Bozulma tarihi daha yakın olan ürünlere öncelik ver; önerdiğin tariflerden " +
        "en az biri, listedeki en kısa süre kalan ürünü kullansın."
    );
  }
  rules.push(
    quantityRule,
    "Yukarıdaki malzemelerle iyi bir tarif çıkaramıyorsan, elindeki " +
      "malzemelerin daha azını kullanan daha basit bir tarif öner; yine de " +
      "listede olmayan bir malzemeye başvurma."
  );
  return rules;
}

function buildRecipePrompt(products, options = parseRecipeOptions()) {
  const now = new Date();

  // products, getUsableForRecipeProducts() tarafından zaten effectiveExpireDate'e
  // göre artan sırada döndürülür; burada tekrar sıralama yapılmaz.
  const productLines = products.map((product) => {
    const expireDate = new Date(product.effectiveExpireDate);
    const diffDays = Math.ceil((expireDate - now) / (1000 * 60 * 60 * 24));
    return `- ${product.name} (${product.quantity} ${product.unit}), yaklaşık ${diffDays} gün içinde bozulabilir`;
  });

  const rules = ingredientRules(options.mode)
    .map((rule, index) => `${index + 1}. ${rule}`)
    .join("\n");

  const preferences = [];
  if (options.maxMinutes) {
    preferences.push(
      `- Her tarifin toplam hazırlama + pişirme süresi EN FAZLA ${options.maxMinutes} dakika olsun.`
    );
  }
  if (options.servings) {
    preferences.push(
      `- Tarifler ${options.servings} kişilik olsun; malzeme miktarlarını buna göre ver.`
    );
  }

  return `
KİLERDEKİ MALZEMELER (miktar ve tahmini bozulma süresiyle birlikte):
${productLines.join("\n")}

Bu liste sadece evdeki mevcut stok durumunu gösteriyor. Bir tarifte listedeki
malzemelerin TAMAMINI kullanman gerekmiyor; her tarif için farklı, uygun bir
alt küme seçebilirsin. Tek kısıtlama, aşağıdaki KESİN KURALLAR'ın dışına hiç
çıkmaman.

KESİN KURALLAR:
${rules}

GÖREV:
${MEALS[options.meal].task} Tarifleri, bir çeviri motoru gibi değil, gerçek bir
Türk aşçının yazdığı gibi doğal ve akıcı Türkçeyle yaz.
${preferences.length ? `\nKULLANICI TERCİHLERİ:\n${preferences.join("\n")}\n` : ""}
Her tarif için şu alanları ver:
- title: Tarif adı
- description: Kısa açıklama (1-2 cümle)
- category: Yemek türü (ör. "Kahvaltılık", "Çorba", "Ana Yemek", "Salata", "Atıştırmalık", "Tatlı")
- servings: Kaç kişilik olduğu (ör. "2-3 kişilik")
- ingredients: Gerekli malzemeler, miktarlarıyla birlikte
- missingIngredients: Kilerde OLMAYAN malzemelerin kısa adları (yoksa boş dizi)
- steps: Numaralı, kısa ve uygulanabilir hazırlanış adımları; gerçekçi pişirme süre ve yöntemlerine sadık kal
- estimatedTime: Tahmini süre
- tip: Varsa kısa ve işe yarar bir püf noktası (yoksa boş string bırak)
- servingCount: Tarifin kaç porsiyon olduğu, tek bir tam sayı; servings ile
  uyumlu olsun ("2-3 kişilik" ise 3)
- nutritionBreakdown: ingredients listesindeki HER malzeme için bir satır,
  değerler yalnızca sayı olarak: item (malzemenin kısa adı), grams (tarifteki
  miktarın gram karşılığı; sıvılarda ml≈g), calories (kcal), protein (g),
  carbs (karbonhidrat, g), fat (yağ, g). Değerler o malzemenin tarifteki
  MİKTARININ TAMAMI için olsun; porsiyona BÖLME, toplamı ve bölmeyi biz
  yapacağız. Sıvı yağ, tereyağı, peynir, şeker gibi az kullanılan ama
  kalorisi yüksek malzemeleri atlama; su ve tuz için 0 yaz.

Cevabın SADECE JSON formatında olsun, başka hiçbir açıklama ekleme. Tam olarak
şu yapıda cevap ver:
{
  "recipes": [
    {
      "title": "...",
      "description": "...",
      "category": "...",
      "servings": "...",
      "ingredients": ["..."],
      "missingIngredients": [],
      "steps": ["..."],
      "estimatedTime": "...",
      "tip": "...",
      "servingCount": 0,
      "nutritionBreakdown": [
        { "item": "...", "grams": 0, "calories": 0, "protein": 0, "carbs": 0, "fat": 0 }
      ]
    }
  ]
}
`;
}

module.exports = {
  MEALS,
  MODES,
  MAX_MISSING_INGREDIENTS,
  InvalidRecipeOptionsError,
  parseRecipeOptions,
  buildRecipePrompt,
};
