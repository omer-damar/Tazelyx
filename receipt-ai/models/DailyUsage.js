const mongoose = require("mongoose");

// Sunucu genelindeki günlük tavanların sayacı (bkz. services/dailyQuota.js).
// Her tavan için her gün tek belge: { name: "receiptUpload", day: "2026-12-23",
// used: 17 }. Bellekte değil veritabanında tutulduğu için ücretsiz Render
// sunucusu uyuyup uyanınca ya da yeniden yayına alınınca sıfırlanmaz.
// Kullanıcıyla ilgili hiçbir bilgi içermez; 40 gün sonra kendiliğinden silinir.
const dailyUsageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    day: { type: String, required: true },
    used: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Aynı gün için ikinci bir belge açılamasın: eşzamanlı ilk istekler bu
// kısıta takılır ve var olan belgeyi artırmaya döner.
dailyUsageSchema.index({ name: 1, day: 1 }, { unique: true });
dailyUsageSchema.index({ createdAt: 1 }, { expireAfterSeconds: 40 * 24 * 60 * 60 });

module.exports = mongoose.model("DailyUsage", dailyUsageSchema);
