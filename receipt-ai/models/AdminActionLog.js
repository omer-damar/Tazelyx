const mongoose = require("mongoose");

// Yönetim panelinden yapılan her değişikliğin kaydı: kim, ne zaman, ne yaptı.
// Panel yalnızca okumaya izin verir; kayıtlar düzenlenemez ve silinemez,
// 365 gün sonra MongoDB tarafından kendiliğinden silinir.
//
// Hedef hesabın e-postası maskelenmiş saklanır (ör. "te***@ornek.com"):
// silinen bir hesabın tam adresi bu kayıtta yaşamaya devam etmesin.
const ACTIONS = [
  "ai_off",
  "ai_on",
  "announcement_publish",
  "announcement_unpublish",
  "user_suspend",
  "user_unsuspend",
  "user_resend_verification",
  "user_delete",
  "demo_refresh",
  "demo_undo",
];

const adminActionLogSchema = new mongoose.Schema(
  {
    action: { type: String, enum: ACTIONS, required: true },
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    adminEmail: { type: String, required: true },
    targetEmail: String,
    // İşleme özgü kısa ayrıntı: duyuru metni ve türü, demo yenileme özeti.
    details: { type: mongoose.Schema.Types.Mixed, default: undefined },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

adminActionLogSchema.index({ createdAt: -1 });
adminActionLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });

module.exports = mongoose.model("AdminActionLog", adminActionLogSchema);
module.exports.ADMIN_ACTIONS = ACTIONS;
