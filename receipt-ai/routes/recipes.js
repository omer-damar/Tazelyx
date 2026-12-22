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
const { safeErrorDetail } = require("../utils/errorResponse");
const { userRateLimit } = require("../middleware/userRateLimit");
const { dailyLimit } = require("../middleware/dailyLimit");
const { createDailyQuota } = require("../services/dailyQuota");
const config = require("../config");

const router = express.Router();

const recipeSuggestLimiter = userRateLimit({
  ...config.USER_RATE_LIMITS.recipeSuggest,
  message: "Kısa sürede çok fazla tarif önerisi istedin. Lütfen biraz sonra tekrar dene.",
});

const recipeDailyLimit = dailyLimit(
  createDailyQuota(config.GLOBAL_DAILY_LIMITS.recipeSuggest),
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

router.get("/suggest", validateRecipeOptions, recipeSuggestLimiter, recipeDailyLimit, async (req, res) => {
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

module.exports = router;
