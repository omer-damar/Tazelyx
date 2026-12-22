// Türkçe metinleri karşılaştırma amacıyla ASCII'ye indirger; categorize.ts ve
// recipes.tsx'teki malzeme eşleştirmesi bu fonksiyonu paylaşır. Yalnızca iç
// karşılaştırma içindir — kaydedilen ve gösterilen adlar Türkçe karakterleri korur.
export function toAsciiLower(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c");
}

// Türkçe ekler için adın sonunda en fazla bu kadar harfe izin verilir
// ("limon" → "limonun"); sunucudaki eşleştirmeyle aynı kural
// (receipt-ai/services/recipeAi.js > SUFFIX_TOLERANCE).
const SUFFIX_TOLERANCE = 2;

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// name, text içinde TAM KELİME olarak (küçük bir ek toleransıyla) geçiyor mu.
// Düz alt dize araması yanlış eşleşiyordu: eksik "un", "bütün piliç" ve
// "limonun suyu" satırlarını da eksik gösteriyordu.
export function mentionsAsWord(text: string, name: string) {
  const normalizedName = toAsciiLower(name).trim();
  if (!normalizedName) return false;
  return new RegExp(`\\b${escapeRegExp(normalizedName)}\\w{0,${SUFFIX_TOLERANCE}}\\b`).test(
    toAsciiLower(text)
  );
}

// Ters yön için: kısa bir ad ("salça") ürün adının içinde yalnızca iyelik/
// belirtme ekiyle aranır ("domates salçası", "maden suyu"); "su" → "süt",
// "tuz" → "tuzlu fıstık" eşleşmez. Sunucudaki POSSESSIVE_SUFFIX ile aynı kural
// (receipt-ai/services/recipeAi.js).
const POSSESSIVE_SUFFIX = "(?:s?[iu]|y[iu])?";

function productNameContains(productName: string, name: string) {
  const normalizedName = toAsciiLower(name).trim();
  if (!normalizedName) return false;
  return new RegExp(`\\b${escapeRegExp(normalizedName)}${POSSESSIVE_SUFFIX}\\b`).test(
    toAsciiLower(productName)
  );
}

// Bir tarif malzeme satırı kilerdeki bir ürüne karşılık geliyor mu: ürün adı
// satırda kelime olarak geçiyor ("1 su bardağı süt" ↔ "süt") ya da satırın
// kendisi ürün adının içinde geçiyor ("Süt" ↔ "Pınar yarım yağlı süt").
export function ingredientMatchesProductName(ingredient: string, productName: string) {
  return mentionsAsWord(ingredient, productName) || productNameContains(productName, ingredient);
}
