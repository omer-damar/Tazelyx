const OpenAI = require("openai");
const config = require("../config");

// config.AI_PROVIDER_STAGES'teki her sağlayıcı (birincil + anahtarı tanımlı
// yedekler) için bir OpenAI-uyumlu istemci kurar. Her servis kendi zaman
// aşımıyla çağırır (tarif/fiş 45 sn, raf ömrü 20 sn).
//
// maxRetries: 0 — openai SDK'sı başarısız istekleri kendi içinde 2 kez daha
// dener; aiModelFallback.js zaten sıradaki modele/sağlayıcıya geçtiği için
// ikisi üst üste binince toplam süre istemcinin bekleme süresini aşıyordu
// (bkz. recipeAi.js'teki gerekçe).
function createAiStages({ timeout }) {
  return config.AI_PROVIDER_STAGES.map((stage) => ({
    name: stage.name,
    modelChain: stage.modelChain,
    extraParams: stage.extraParams || {},
    client: new OpenAI({
      apiKey: stage.apiKey,
      baseURL: stage.baseURL,
      timeout,
      maxRetries: 0,
    }),
  }));
}

module.exports = { createAiStages };
