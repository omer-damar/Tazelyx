const mongoose = require("mongoose");

// Uygulama geneli ayarlar — tek bir belge (key: "global"). Yönetim panelinden
// değiştirilir; sunucu yeniden başlasa da korunur.
const appSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: "global", unique: true },
    // Acil durum anahtarı: false iken hiçbir AI sağlayıcısına istek gitmez
    // (tarif önerisi kapanır, fiş okuma kural tabanlı okuyucuya, raf ömrü
    // varsayılan süreye düşer).
    aiEnabled: { type: Boolean, default: true },
    announcement: {
      text: { type: String, default: "" },
      tone: { type: String, enum: ["info", "warning"], default: "info" },
      active: { type: Boolean, default: false },
      updatedAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("AppSettings", appSettingsSchema);
