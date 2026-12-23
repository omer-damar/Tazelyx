const config = require("../config");
const { normalizeProductName } = require("./shelfLife");

// Tavily'den birkaç sonuç alınıp aralarından tarifin adına en çok benzeyen
// seçiliyor; arama motorunun ilk sonucu her zaman ilgili olmuyor (gerçek
// örnek, 23.12.2026: "Fırında Piliç ve Havuç" için ilk sonuç "Parmak
// Yedirten Karışık Mücver (Fırında)" idi, tek ortak kelime "fırında").
const MAX_RESULTS = 5;

// Benzerlik sayılırken atlanan kelimeler: bağlaçlar, sitenin başlık eki,
// övgü/öğün sözcükleri ve pişirme yeri ("fırında" iki tarifi tek başına
// ilişkili yapmıyor). ASCII'ye indirilmiş hâlleri.
const IGNORED_WORDS = new Set([
  "ve", "ile", "icin", "en", "bir", "cok", "tarif", "tarifi", "tarifleri",
  "nefis", "yemek", "ev", "yapimi", "yapilisi", "nasil", "yapilir", "usulu", "kolay", "pratik",
  "lezzetli", "enfes", "super", "farkli", "ozel", "klasik", "hafif",
  "doyurucu", "diyet", "videolu", "parmak", "yedirten", "kahvalti",
  "kahvaltilik", "sahur", "iftar", "aksam", "cocuklar", "firinda", "firin",
  "tavada", "ocakta", "buharda",
]);

// Başlığın anlamlı kelimeleri: " - Nefis Yemek Tarifleri", "#123" gibi
// ekler ve IGNORED_WORDS atılır.
function titleWords(title) {
  return normalizeProductName(String(title).split(" - ")[0])
    .replace(/#\d+/g, " ")
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 2 && !IGNORED_WORDS.has(word));
}

// Türkçe ekler yüzünden "sucuk" ile "sucuklu", "omlet" ile "omleti" aynı
// kelime sayılır: biri ötekiyle başlıyorsa ve kısası en az 4 harfse.
function sameWord(a, b) {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 4 && long.startsWith(short);
}

// Sonucun tarif adına ne kadar benzediği; benzemiyorsa null. Türkçe yemek
// adlarında asıl yemek genelde son kelimedir ("... Omleti", "... Sote"), o
// eşleşirse bir puan fazladan verilir. Genelde en az iki ortak kelime
// gerekir: "Tavuk Sote" ile "Mantar Sote" ilişkili sayılmamalı. Tek ortak
// kelime yalnızca o kelime asıl yemekse ve sonuç yemeğin yalın hâliyse
// ("Fırında Kaşarlı Makarna" → "Fırında Makarna") yeter.
function relevance(recipeWords, resultTitle) {
  const resultWords = titleWords(resultTitle);
  const shared = recipeWords.filter((word) => resultWords.some((other) => sameWord(word, other)));
  if (shared.length === 0) return null;
  const head = recipeWords[recipeWords.length - 1];
  const unmatched = resultWords.filter((other) => !recipeWords.some((word) => sameWord(word, other)));
  const plainDish = shared.length === 1 && shared[0] === head && unmatched.length === 0;
  if (shared.length < Math.min(2, recipeWords.length) && !plainDish) return null;
  return { score: shared.length + (shared.includes(head) ? 1 : 0), unmatched: unmatched.length };
}

// Puanı en yüksek sonuç; eşitlikte tarif adında olmayan kelimesi az olan,
// o da eşitse aramanın kendi sırası.
function pickRelatedResult(recipeTitle, results) {
  const recipeWords = titleWords(recipeTitle);
  if (!recipeWords.length) return null;
  let best = null;
  for (const result of results) {
    if (!result || typeof result.title !== "string" || typeof result.url !== "string") continue;
    const match = relevance(recipeWords, result.title);
    if (!match) continue;
    if (
      !best ||
      match.score > best.match.score ||
      (match.score === best.match.score && match.unmatched < best.match.unmatched)
    ) {
      best = { result, match };
    }
  }
  return best ? { title: best.result.title, url: best.result.url } : null;
}

// AI'nin ürettiği tarif, gerçek bir siteden alınmıyor (Gemini kendi
// bilgisinden üretiyor) — bu yüzden ona sahte bir "kaynak" iddia etmek
// yanıltıcı olurdu. Bunun yerine Tavily (AI uygulamaları için bir arama
// API'si) ile nefisyemektarifleri.com'da GERÇEKTEN var olan, ilgili bir
// tarifi arayıp, bulursa dürüstçe "ilgili gerçek tarif" olarak sunuyoruz —
// AI'nin ürettiği tarifin "kaynağı" olduğunu iddia etmeden. İlgili bir
// sonuç yoksa bağlantı hiç gösterilmez.
async function findRelatedRealRecipe(recipeTitle) {
  if (!config.TAVILY_API_KEY) return null;

  try {
    const response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.TAVILY_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: `${recipeTitle} tarifi`,
        include_domains: ["nefisyemektarifleri.com"],
        max_results: MAX_RESULTS,
      }),
      // Bu, tarif önerisinin "bonus" bir zenginleştirmesi (gerçek bir kaynak
      // linki) — hiç zaman aşımı yoksa, Tavily nadiren yavaşladığında AI
      // kısmı çoktan bitmiş olsa bile tüm /recipes/suggest isteği bunun
      // yüzünden süresiz bekleyebiliyordu.
      signal: AbortSignal.timeout(10 * 1000),
    });

    if (!response.ok) return null;

    const data = await response.json();
    return pickRelatedResult(recipeTitle, data.results || []);
  } catch (error) {
    // Arama başarısız olursa tarif önerisinin tamamını bozmuyoruz —
    // sadece o tarif için kaynak linki olmadan devam ediyoruz.
    console.warn("Tavily tarif araması başarısız:", error.message);
    return null;
  }
}

module.exports = { findRelatedRealRecipe, pickRelatedResult };
