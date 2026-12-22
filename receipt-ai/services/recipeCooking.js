// "Bu tarifi yaptım": tarifin malzemelerini kilerdeki ürünlerle eşleştirir,
// her ürün için kilerden ne kadar düşüleceğine dair bir ÖNERİ hesaplar ve
// kullanıcının onayladığı miktarları kilerden düşer.
//
// Öneri yalnızca bir başlangıç değeri: tarif "200 g", "1 su bardağı" gibi
// serbest metin yazıyor, kiler ise kg/lt/adet tutuyor. Çevrilebilen ölçüler
// çevrilir (g -> kg, ml -> lt, bardak/kaşık yaklaşık hacimle); çevrilemeyen
// (ör. adet tutulan bir ürün için "100 g") null döner ve uygulama kullanıcıya
// miktarı kendisi seçtirir. Kullanıcı her satırı onaylamadan hiçbir şey düşülmez.

const config = require("../config");
const Product = require("../models/Product");
const { logConsumption } = require("./consumptionLog");
const { normalizeProductName } = require("./shelfLife");
const { ingredientMatchesProduct } = require("./recipeAi");

const DAY_MS = 24 * 60 * 60 * 1000;

const NUMBER_WORDS = {
  yarim: 0.5, ceyrek: 0.25, bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6,
};
const FRACTIONS = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3 };

// kind: "mass" (kg), "volume" (lt), "count" (adet). Bardak/kaşık ölçüleri
// hacim; kilerde kg tutulan bir ürün için yoğunluk ~1 kabul edilir.
const UNITS = [
  ["su bardagi", "volume", 0.2],
  ["cay bardagi", "volume", 0.1],
  ["yemek kasigi", "volume", 0.015],
  ["tatli kasigi", "volume", 0.01],
  ["cay kasigi", "volume", 0.005],
  ["kilogram", "mass", 1],
  ["kilo", "mass", 1],
  ["kg", "mass", 1],
  ["gram", "mass", 0.001],
  ["gr", "mass", 0.001],
  ["g", "mass", 0.001],
  ["litre", "volume", 1],
  ["lt", "volume", 1],
  ["ml", "volume", 0.001],
  ["adet", "count", 1],
  ["tane", "count", 1],
];

const NUMBER_PATTERN = "(\\d+(?:[.,]\\d+)?|[½¼¾⅓⅔]|yarim|ceyrek|bir|iki|uc|dort|bes|alti)";

function toNumber(token) {
  if (FRACTIONS[token] !== undefined) return FRACTIONS[token];
  if (NUMBER_WORDS[token] !== undefined) return NUMBER_WORDS[token];
  return Number(token.replace(",", "."));
}

// "200 g piliç", "Piliç (200 g, haşlanmış)", "1,5 su bardağı süt",
// "2 yumurta" -> { kind, amount } (kg / lt / adet cinsinden) ya da null.
function parseIngredientAmount(ingredientText) {
  const text = normalizeProductName(ingredientText).replace(/[()]/g, " ");

  for (const [unit, kind, factor] of UNITS) {
    const match = text.match(new RegExp(`(?:^|[^\\w])${NUMBER_PATTERN}\\s*${unit}(?![\\w])`));
    if (match) {
      const value = toNumber(match[1]);
      if (Number.isFinite(value) && value > 0) return { kind, amount: value * factor };
    }
  }

  // Birimsiz sayı satırın başındaysa adet sayılır: "2 yumurta", "bir soğan".
  const leading = text.match(new RegExp(`^${NUMBER_PATTERN}\\s+[a-z]`));
  if (leading) {
    const value = toNumber(leading[1]);
    if (Number.isFinite(value) && value > 0) return { kind: "count", amount: value };
  }
  return null;
}

function convertToProductUnit(parsed, productUnit) {
  if (!parsed) return null;
  if (productUnit === "adet") return parsed.kind === "count" ? parsed.amount : null;
  if (productUnit === "kg" || productUnit === "lt") {
    return parsed.kind === "mass" || parsed.kind === "volume" ? parsed.amount : null;
  }
  return null;
}

const round3 = (value) => Math.round(value * 1000) / 1000;

// products: getUsableForRecipeProducts() çıktısı (SKT'ye göre artan sırada).
// Bir malzeme birden fazla ürünle eşleşirse tarihi en yakın olan seçilir —
// "kurtarma" amacıyla tutarlı. Her ürün en fazla bir kez listelenir.
function matchRecipeToPantry(recipe, products) {
  const matches = [];
  const usedIds = new Set();

  for (const ingredient of recipe.ingredients) {
    const product = products.find(
      (candidate) =>
        !usedIds.has(String(candidate._id)) &&
        ingredientMatchesProduct(ingredient, normalizeProductName(candidate.name))
    );
    if (!product) continue;
    usedIds.add(String(product._id));

    const converted = convertToProductUnit(parseIngredientAmount(ingredient), product.unit);
    matches.push({
      productId: String(product._id),
      name: product.name,
      unit: product.unit,
      available: product.quantity,
      ingredient,
      suggestedQuantity: converted === null ? null : round3(Math.min(converted, product.quantity)),
      effectiveExpireDate: product.effectiveExpireDate || null,
    });
  }
  return matches;
}

function isRescue(product, now = Date.now()) {
  if (!product.effectiveExpireDate) return false;
  const daysLeft = (new Date(product.effectiveExpireDate).getTime() - now) / DAY_MS;
  return daysLeft >= 0 && daysLeft <= config.EXPIRING_SOON_DAYS;
}

class InvalidCookedRequestError extends Error {
  constructor(message) {
    super(message);
    this.name = "InvalidCookedRequestError";
  }
}

const MAX_COOKED_ITEMS = 30;

// items: [{ productId, quantity }] — kullanıcının onayladığı miktarlar.
// Ürünün tamamı kullanıldıysa ürün silinir ve "consumed" kaydı düşülür
// (tarihi yaklaşmışsa kurtarma sayılır, ürün silme akışıyla aynı kural);
// bir kısmı kullanıldıysa miktar azaltılır ve "quantity_reduced" kaydı düşülür.
async function applyCookedRecipe(userId, items, isValidObjectId) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new InvalidCookedRequestError("Kilerden düşülecek en az bir ürün seçmelisin.");
  }
  if (items.length > MAX_COOKED_ITEMS) {
    throw new InvalidCookedRequestError("Tek seferde en fazla 30 ürün düşülebilir.");
  }
  for (const item of items) {
    if (!item || !isValidObjectId(item.productId)) {
      throw new InvalidCookedRequestError("Geçersiz ürün ID formatı.");
    }
    if (typeof item.quantity !== "number" || !Number.isFinite(item.quantity) || item.quantity <= 0) {
      throw new InvalidCookedRequestError("Miktar pozitif bir sayı olmalı.");
    }
  }

  const result = { finished: [], reduced: [], rescued: [] };
  const seen = new Set();

  for (const item of items) {
    if (seen.has(item.productId)) continue;
    seen.add(item.productId);

    const product = await Product.findOne({ _id: item.productId, userId });
    if (!product) continue;

    const used = round3(Math.min(item.quantity, product.quantity));
    const remaining = round3(product.quantity - used);
    if (used <= 0) continue;

    if (remaining <= 0) {
      const wasRescue = isRescue(product);
      await Product.deleteOne({ _id: product._id, userId });
      await logConsumption({
        userId,
        productName: product.name,
        quantity: used,
        unit: product.unit,
        reason: "consumed",
        wasRescue,
      });
      result.finished.push(product.name);
      if (wasRescue) result.rescued.push(product.name);
    } else {
      await Product.updateOne({ _id: product._id, userId }, { quantity: remaining });
      await logConsumption({
        userId,
        productName: product.name,
        quantity: used,
        unit: product.unit,
        reason: "quantity_reduced",
      });
      result.reduced.push({ name: product.name, remaining, unit: product.unit });
    }
  }
  return result;
}

module.exports = {
  parseIngredientAmount,
  convertToProductUnit,
  matchRecipeToPantry,
  applyCookedRecipe,
  InvalidCookedRequestError,
  MAX_COOKED_ITEMS,
};
