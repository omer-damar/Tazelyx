import { toAsciiLower } from "./turkish";

// Backend'deki Product modelinde "category" alanı yok; kategori burada
// client-side anahtar kelime eşleştirmesiyle tahmin ediliyor (receipt-ai/
// services/shelfLife.js'teki shelfLifeMap'e benzer bir yaklaşım). Kesin veya
// kullanıcı tanımlı kategori gerekirse ileride gerçek bir alan eklenebilir.
// SIRA ÖNEMLİ: bir ürün adı birden fazla kategorinin anahtarına uyabilir,
// ilk eşleşen kategori kazanır. Sıranın gerekçeleri:
//   - Yağ, Sos & Baharat en başta: "pul biber baharatı" Meyve & Sebze'ye
//     ("biber"), "hindistan cevizi baharatı" Atıştırmalık'a ("ceviz"),
//     "domates salçası" Meyve & Sebze'ye ("domates") düşmesin.
//   - Atıştırmalık erken: "patates cipsi" sebzeye, "Eti Gong" bisküvisi
//     (marka adı "Eti") Et & Tavuk'a düşmesin.
//   - Süt Ürünleri Et & Tavuk'tan önce: "tereyağı" içindeki "et" yüzünden.
//   - İçecek Meyve & Sebze'den önce: "maden suyu karpuz", "buzlu çay şeftali".
//   - Et & Tavuk Kahvaltılık'tan önce: "balık", "bal" anahtarına da uyar.
const CATEGORY_KEYWORDS: { category: string; keywords: string[] }[] = [
  {
    category: "Yağ, Sos & Baharat",
    keywords: [
      "baharat",
      "salca",
      "ketcap",
      "mayonez",
      "sirke",
      "tuz",
      "karabiber",
      "pul biber",
      "kimyon",
      "kekik",
      "yag",
      "zeytinyag",
    ],
  },
  {
    category: "Atıştırmalık",
    keywords: [
      "cikolata",
      "kek",
      "popkek",
      "kraker",
      "sakiz",
      "bisküvi",
      "gofret",
      "cips",
      "seker",
      "dondurma",
      "cekirdek",
      "aycekirdek",
      "ceviz",
      "findik",
      "fistik",
      "badem",
      "kuruyemis",
      // Bisküvi markaları: "Eti Gong", "Eti Nero" (marka adı "Eti", "et"e uyar)
      "gong",
      "nero",
    ],
  },
  {
    category: "Süt Ürünleri",
    keywords: ["sut", "yogurt", "peynir", "krema", "tereyag", "kefir", "ayran", "labne"],
  },
  {
    category: "İçecek",
    keywords: ["su", "cay", "kahve", "meyve suyu", "kola", "gazoz", "soda", "limonata"],
  },
  {
    category: "Et & Tavuk",
    keywords: [
      "tavuk",
      "pilic",
      "hindi",
      "kiyma",
      "et",
      "dana",
      "kuzu",
      "kofte",
      "sucuk",
      "sosis",
      "salam",
      "pastirma",
      "balik",
    ],
  },
  {
    category: "Kahvaltılık",
    keywords: ["yumurta", "bal", "recel", "zeytin", "tahin", "pekmez", "helva", "gevrek", "yulaf"],
  },
  {
    category: "Meyve & Sebze",
    keywords: [
      "domates",
      "salatalik",
      "biber",
      "sogan",
      "patates",
      "patlican",
      "kabak",
      "havuc",
      "marul",
      "lahana",
      "ispanak",
      "brokoli",
      "karnabahar",
      "pirasa",
      "mantar",
      "bezelye",
      "misir",
      "sarimsak",
      "maydanoz",
      "dereotu",
      "roka",
      "nane",
      "elma",
      "armut",
      "muz",
      "portakal",
      "mandalina",
      "limon",
      "kivi",
      "nar",
      "uzum",
      "cilek",
      "kiraz",
      "erik",
      "seftali",
      "kayisi",
      "ayva",
      "karpuz",
      "kavun",
    ],
  },
  {
    category: "Bakliyat & Tahıl",
    keywords: [
      "nohut",
      "mercimek",
      "fasulye",
      "barbunya",
      "pirinc",
      "bulgur",
      "makarna",
      "sehriye",
      "eriste",
      "un",
    ],
  },
  {
    category: "Fırın & Unlu",
    keywords: ["ekmek", "yufka", "simit", "lavas", "pide", "tortilla"],
  },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Anahtar kelimeler burada, tek seferde, ASCII'ye katlanmış hâliyle
// derleniyor — karşılaştırma zaten toAsciiLower(name) ile ASCII'ye katlanmış
// bir metne karşı yapılıyordu, ama anahtarların kendisi (ör. "bisküvi")
// katlanmamıştı ve hiçbir zaman eşleşemiyordu.
//
// Eşleşme deseni \bKEYWORD\w{0,2}\b: kelime SOLDAN bir sınırla başlamak
// zorunda (bu, "et"in "deterjan"/"peçete" içinde ya da "un"un "sabun"
// içinde bir alt-dizge olarak yakalanmasını engelliyor), ama sağda en
// fazla 2 harflik bir ek toleransı var — Türkçe eklemeli bir dil olduğu
// için "tereyağı" ("tereyağ" + hâl eki "ı") gibi meşru çekimli biçimlerin
// hâlâ doğru kategoriye düşmesi gerekiyor. Bu tolerans "susam"ın "su"
// anahtarına (3 harflik fazlalık: "sam") yanlışlıkla düşmesini engelleyecek
// kadar sıkı.
//
// İki Türkçe kuralı daha:
//   - Ünsüz yumuşaması: "k" ile biten bir kelime ünlüyle başlayan ek alınca
//     "ğ" olur ("balık" -> "balığı", "ekmek" -> "ekmeği"). ASCII'de bu
//     "k" -> "g" demek; bu yüzden k ile biten anahtarın son harfi [kg].
//   - "-lı/-li/-lu/-lü" eki "o şeyi içeren" demek: "muzlu", "ballı",
//     "tuzlu kraker", "yarım yağlı süt" ürünün kendisi değil, tadı ya da
//     içeriği. Bu ekle biten kelime o anahtara eşleşmiş sayılmaz; ürün,
//     adındaki diğer kelimelerle sınıflandırılır.
const SUFFIX_TOLERANCE = 2;

function keywordPattern(keyword: string): RegExp {
  const folded = escapeRegExp(toAsciiLower(keyword));
  const stem = folded.endsWith("k") ? `${folded.slice(0, -1)}[kg]` : folded;
  return new RegExp(`\\b${stem}(?!l[iu]\\b)\\w{0,${SUFFIX_TOLERANCE}}\\b`);
}

const CATEGORY_MATCHERS = CATEGORY_KEYWORDS.map(({ category, keywords }) => ({
  category,
  patterns: keywords.map(keywordPattern),
}));

export function categorizeProduct(name: string): string {
  const normalized = toAsciiLower(name);

  for (const { category, patterns } of CATEGORY_MATCHERS) {
    if (patterns.some((pattern) => pattern.test(normalized))) {
      return category;
    }
  }

  return "Diğer";
}
