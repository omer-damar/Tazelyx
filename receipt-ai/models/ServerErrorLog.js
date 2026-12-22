const mongoose = require("mongoose");

// 5xx ile biten istekler — yönetim panelindeki "son sunucu hataları" listesi.
// Yalnızca yöntem, kimlik numaraları maskelenmiş yol ve durum kodu tutulur;
// sorgu dizesi, gövde ve kullanıcı kimliği TUTULMAZ. 30 gün sonra silinir.
const serverErrorLogSchema = new mongoose.Schema(
  {
    method: String,
    path: String,
    status: Number,
    errorName: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

serverErrorLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

module.exports = mongoose.model("ServerErrorLog", serverErrorLogSchema);
