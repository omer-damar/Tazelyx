const express = require("express");
const OpenAI = require("openai");
const {
  generateRecipeSuggestions,
  filterRecipesToAvailableIngredients,
  InvalidAiResponseError,
} = require("../services/recipeAi");
const { getUsableForRecipeProducts } = require("../services/productQueries");
const {
  MODES,
  MAX_MISSING_INGREDIENTS,
  InvalidRecipeOptionsError,
  parseRecipeOptions,
  buildRecipePrompt,
} = require("../services/recipePrompt");
const { findRelatedRealRecipe } = require("../services/recipeSearch");
const {
  matchRecipeToPantry,
  applyCookedRecipe,
  InvalidCookedRequestError,
} = require("../services/recipeCooking");
const SavedRecipe = require("../models/SavedRecipe");
const mongoose = require("mongoose");
const { safeErrorDetail } = require("../utils/errorResponse");
const { userRateLimit } = require("../middleware/userRateLimit");
const { dailyLimit } = require("../middleware/dailyLimit");
const { registerDailyQuota } = require("../services/dailyQuota");
const { requireAiEnabled } = require("../middleware/aiEnabled");
const { AiDisabledError } = require("../services/aiModelFallback");
const config = require("../config");

const router = express.Router();

const recipeSuggestLimiter = userRateLimit({
  ...config.USER_RATE_LIMITS.recipeSuggest,
  message: "Kısa sürede çok fazla tarif önerisi istedin. Lütfen biraz sonra tekrar dene.",
});

const recipeDailyLimit = dailyLimit(
  registerDailyQuota("recipeSuggest", config.GLOBAL_DAILY_LIMITS.recipeSuggest),
  "Bugünlük tarif önerisi sınırına ulaşıldı. Lütfen yarın tekrar dene."
);

// Uygulamadaki tarif sihirbazının seçimleri (öğün, malzeme modu, süre, kişi
// sayısı). Parametresiz istek eski davranışı korur. Sınırlayıcılardan ÖNCE
// doğrulanır: geçersiz bir istek kullanıcının ya da sunucunun kotasını yemesin.
function validateRecipeOptions(req, res, next) {
  try {
    req.recipeOptions = parseRecipeOptions(req.query);
    next();
  } catch (error) {
    if (error instanceof InvalidRecipeOptionsError) {
      return res.status(400).json({ message: error.message });
    }
    next(error);
  }
}

const recipeAiEnabled = requireAiEnabled(
  "Tarif önerisi şu an bakım nedeniyle geçici olarak kapalı. Lütfen daha sonra tekrar dene."
);

router.get("/suggest", validateRecipeOptions, recipeAiEnabled, recipeSuggestLimiter, recipeDailyLimit, async (req, res) => {
  try {
    const options = req.recipeOptions;
    const products = await getUsableForRecipeProducts(req.userId);

    if (!products.length) {
      return res.status(404).json({
        message: "Tarif önerisi için uygun ürün bulunamadı.",
      });
    }

    const prompt = buildRecipePrompt(products, options);
    // generateRecipeSuggestions artık AI yanıtını kendi içinde parse edip
    // şemasını doğruluyor; burada elimize geçen değer zaten güvenilir bir
    // { recipes: [...] } nesnesi.
    const aiRecipes = await generateRecipeSuggestions(prompt);

    // Prompt "sadece kilerdekileri kullan" dese de model bazen kilerde
    // olmayan bir malzeme ekleyebiliyor; son güvenlik olarak burada eleniyor.
    const recipes = filterRecipesToAvailableIngredients(
      aiRecipes,
      products.map((p) => p.name),
      { allowMissing: MODES[options.mode].allowsMissing, maxMissing: MAX_MISSING_INGREDIENTS }
    );

    if (!recipes.recipes.length) {
      return res.status(422).json({
        message:
          "AI, elimizdeki malzemelerle uyumlu bir tarif üretemedi. Daha fazla malzeme eklemeyi deneyin.",
      });
    }

    // Her tarif için nefisyemektarifleri.com'da GERÇEKTEN var olan, ilgili
    // bir tarif aranıyor (bkz. services/recipeSearch.js) — TAVILY_API_KEY
    // tanımlı değilse bu sessizce null döner, tarifler linksiz gösterilir.
    await Promise.all(
      recipes.recipes.map(async (recipe) => {
        recipe.sourceLink = await findRelatedRealRecipe(`${recipe.title} tarifi`);
      })
    );

    res.json({
      message: "AI tarif önerisi hazırlandı.",
      ingredientsCount: products.length,
      prioritizedProducts: products.map((p) => ({
        name: p.name,
        quantity: p.quantity,
        unit: p.unit,
        effectiveExpireDate: p.effectiveExpireDate,
        expireDateSource: p.expireDateSource,
      })),
      recipes,
      options,
      // Tarifleri üreten model (ör. "gpt-oss-120b · Groq"); uygulamada
      // listenin altında küçük bir not olarak gösteriliyor.
      aiModel: aiRecipes.aiModel || null,
    });
  } catch (error) {
    // OpenAI'den gelen timeout/rate-limit/kimlik doğrulama hataları, genel
    // bir 500 yerine kendi anlamına uygun HTTP koduyla ayrı ayrı ele alınır.
    if (error instanceof InvalidAiResponseError) {
      return res.status(502).json({ message: error.message });
    }

    if (error instanceof AiDisabledError) {
      res.locals.expectedStatus = 503;
      return res.status(503).json({
        message: "Tarif önerisi şu an bakım nedeniyle geçici olarak kapalı. Lütfen daha sonra tekrar dene.",
        code: "AI_DISABLED",
      });
    }

    if (error instanceof OpenAI.APIConnectionTimeoutError) {
      return res.status(504).json({
        message: "AI servisi zaman aşımına uğradı, lütfen tekrar deneyin.",
      });
    }

    if (error instanceof OpenAI.RateLimitError) {
      return res.status(429).json({
        message: "AI servisi şu anda çok fazla istek alıyor, birazdan tekrar deneyin.",
      });
    }

    if (error instanceof OpenAI.AuthenticationError) {
      return res.status(502).json({
        message: "AI servisiyle kimlik doğrulama hatası oluştu.",
      });
    }

    // AI sağlayıcısının kendi tarafında geçici bir aşırı yüklenme/kesinti
    // (5xx) olduğunda (ör. "InternalServerError: 503 status code") kullanıcı
    // bunun kendi bağlantısıyla ilgisi olmadığını anlamalı — genel "hata
    // oluştu" yerine ayrıca ele alınır.
    if (error instanceof OpenAI.InternalServerError) {
      return res.status(502).json({
        message: "AI servisi şu anda geçici olarak erişilemez durumda, lütfen birazdan tekrar deneyin.",
      });
    }

    res.status(500).json({
      message: "AI tarif önerisi oluşturulurken hata oluştu.",
      error: safeErrorDetail(error),
    });
  }
});

const isValidObjectId = (id) => typeof id === "string" && mongoose.Types.ObjectId.isValid(id);

const MAX_INGREDIENTS = 40;
const MAX_TEXT_LENGTH = 300;

function isShortStringArray(value, maxItems) {
  return (
    Array.isArray(value) &&
    value.length <= maxItems &&
    value.every((item) => typeof item === "string" && item.length <= MAX_TEXT_LENGTH)
  );
}

// "Bu tarifi yaptım" 1. adım: tarifin malzemelerinden hangilerinin kilerde
// olduğunu ve ne kadar düşülmesinin önerildiğini döner. Hiçbir şey değiştirmez.
router.post("/cooked/preview", async (req, res) => {
  try {
    const { ingredients } = req.body || {};
    if (!isShortStringArray(ingredients, MAX_INGREDIENTS) || ingredients.length === 0) {
      return res.status(400).json({ message: "ingredients metin listesi olmalı." });
    }

    const products = await getUsableForRecipeProducts(req.userId);
    res.json({ matches: matchRecipeToPantry({ ingredients }, products) });
  } catch (error) {
    res.status(500).json({
      message: "Kiler eşleştirmesi yapılırken hata oluştu.",
      error: safeErrorDetail(error),
    });
  }
});

// "Bu tarifi yaptım" 2. adım: kullanıcının onayladığı miktarları kilerden düşer.
router.post("/cooked", async (req, res) => {
  try {
    const result = await applyCookedRecipe(req.userId, (req.body || {}).items, isValidObjectId);
    res.json({ message: "Kiler güncellendi.", ...result });
  } catch (error) {
    if (error instanceof InvalidCookedRequestError) {
      return res.status(400).json({ message: error.message });
    }
    res.status(500).json({
      message: "Kiler güncellenirken hata oluştu.",
      error: safeErrorDetail(error),
    });
  }
});

const MAX_SAVED_RECIPES = 50;
const SAVED_RECIPE_FIELDS = [
  "title", "description", "category", "servings", "estimatedTime", "ingredients",
  "missingIngredients", "steps", "tip", "nutrition", "sourceLink",
];

// Uygulamadan gelen tarifi yalnızca bilinen alanlarla ve makul boyutlarla
// saklar — istemci keyfi büyüklükte/şekilde veri yazamasın.
function pickSavedRecipe(recipe) {
  if (!recipe || typeof recipe !== "object") return null;
  if (typeof recipe.title !== "string" || !recipe.title.trim() || recipe.title.length > 200) return null;
  if (!isShortStringArray(recipe.ingredients, MAX_INGREDIENTS)) return null;
  if (!isShortStringArray(recipe.steps, MAX_INGREDIENTS)) return null;
  if (recipe.missingIngredients !== undefined && !isShortStringArray(recipe.missingIngredients, 10)) {
    return null;
  }

  const picked = {};
  for (const field of SAVED_RECIPE_FIELDS) {
    if (recipe[field] !== undefined) picked[field] = recipe[field];
  }
  if (JSON.stringify(picked).length > 20000) return null;
  return picked;
}

router.get("/saved", async (req, res) => {
  try {
    const items = await SavedRecipe.find({ userId: req.userId }).sort({ createdAt: -1 });
    res.json({ count: items.length, items });
  } catch (error) {
    res.status(500).json({
      message: "Kayıtlı tarifler getirilirken hata oluştu.",
      error: safeErrorDetail(error),
    });
  }
});

router.post("/saved", async (req, res) => {
  try {
    const recipe = pickSavedRecipe((req.body || {}).recipe);
    if (!recipe) {
      return res.status(400).json({ message: "Geçersiz tarif." });
    }

    // Aynı tarif iki kez kaydedilmesin (kalbe art arda basılması gibi).
    const existing = await SavedRecipe.findOne({ userId: req.userId, title: recipe.title.trim() });
    if (existing) {
      return res.status(200).json({ message: "Bu tarif zaten kayıtlı.", item: existing });
    }

    const count = await SavedRecipe.countDocuments({ userId: req.userId });
    if (count >= MAX_SAVED_RECIPES) {
      return res.status(400).json({
        message: `En fazla ${MAX_SAVED_RECIPES} tarif kaydedebilirsin. Yer açmak için birini sil.`,
      });
    }

    const item = await SavedRecipe.create({
      userId: req.userId,
      title: recipe.title.trim(),
      recipe,
    });
    res.status(201).json({ message: "Tarif kaydedildi.", item });
  } catch (error) {
    res.status(500).json({
      message: "Tarif kaydedilirken hata oluştu.",
      error: safeErrorDetail(error),
    });
  }
});

router.delete("/saved/:id", async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Geçersiz tarif ID formatı." });
    }
    const item = await SavedRecipe.findOneAndDelete({ _id: req.params.id, userId: req.userId });
    if (!item) {
      return res.status(404).json({ message: "Tarif bulunamadı." });
    }
    res.json({ message: "Tarif silindi.", item });
  } catch (error) {
    res.status(500).json({
      message: "Tarif silinirken hata oluştu.",
      error: safeErrorDetail(error),
    });
  }
});

module.exports = router;
