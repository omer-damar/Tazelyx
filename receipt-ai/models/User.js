const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    name: {
      type: String,
      trim: true,
      default: "",
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerificationToken: {
      type: String,
      default: null,
    },
    emailVerificationExpires: {
      type: Date,
      default: null,
    },
    passwordResetToken: {
      type: String,
      default: null,
    },
    passwordResetExpires: {
      type: Date,
      default: null,
    },
    // İsraf Skoru'ndaki skordan bağımsız "Kurtarma" rozet/sayacı — bir ürün
    // bozulmadan hemen önce (EXPIRING_SOON_DAYS gün veya daha az kala)
    // "consumed" olarak işaretlendiğinde artıyor. bkz. services/wasteScore.js
    rescueCount: {
      type: Number,
      default: 0,
    },
    // Yönetim paneline erişim. API üzerinden DEĞİŞTİRİLEMEZ; yalnızca sunucuda
    // komut satırından verilir (bkz. tools/setRole.js), böylece kimse
    // uygulama içinden kendini yönetici yapamaz.
    role: {
      type: String,
      enum: ["user", "admin"],
      default: "user",
    },
    // Yönetim panelinden askıya alınan hesap giriş yapamaz, açık oturumları
    // da kapanır (bkz. middleware/auth.js). Veriler silinmez.
    suspended: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("User", userSchema);
