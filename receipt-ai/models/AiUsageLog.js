const mongoose = require("mongoose");

// Her AI çağrısının (fiş okuma, tarif, raf ömrü) özeti — yönetim panelindeki
// AI kartları bunu okur. Gizlilik gereği kullanıcı kimliği, istem ya da yanıt
// içeriği TUTULMAZ; yalnızca hangi servis, hangi model, ne kadar sürdü,
// başarılı mı. Kayıtlar 90 gün sonra MongoDB tarafından kendiliğinden silinir.
const attemptSchema = new mongoose.Schema(
  {
    provider: String,
    model: String,
    // ok: yanıt verdi · failed: hata verdi · skipped: kota beklemesinde atlandı
    outcome: { type: String, enum: ["ok", "failed", "skipped"] },
    status: String,
  },
  { _id: false }
);

const aiUsageLogSchema = new mongoose.Schema(
  {
    service: { type: String, enum: ["receipt", "recipes", "shelfLife", "other"], required: true },
    ok: { type: Boolean, required: true },
    provider: String,
    model: String,
    durationMs: Number,
    attempts: [attemptSchema],
    errorKind: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

aiUsageLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

module.exports = mongoose.model("AiUsageLog", aiUsageLogSchema);
