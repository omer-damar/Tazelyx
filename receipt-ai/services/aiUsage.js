const mongoose = require("mongoose");
const AiUsageLog = require("../models/AiUsageLog");

// aiModelFallback.js'in çağrı özetini veritabanına yazar. Veritabanı bağlı
// değilse (ör. birim testleri) sessizce atlanır; bir kayıt hatası AI
// yanıtını asla bozmaz.
async function recordAiUsage(entry) {
  if (mongoose.connection.readyState !== 1) return;
  try {
    await AiUsageLog.create(entry);
  } catch (error) {
    console.warn("AI kullanım kaydı yazılamadı:", error.message);
  }
}

module.exports = { recordAiUsage };
