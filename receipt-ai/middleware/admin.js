const User = require("../models/User");

// requireAuth'tan SONRA kullanılır. Rol, istemcinin gönderdiğine ya da
// belirtecin içine değil, her istekte veritabanındaki güncel değere bakılarak
// kontrol edilir: rolü geri alınan bir hesap anında erişimini kaybeder.
async function requireAdmin(req, res, next) {
  try {
    const user = await User.findById(req.userId).select("role").lean();
    if (user?.role !== "admin") {
      return res.status(403).json({ message: "Bu işlem için yönetici yetkisi gerekiyor." });
    }
    next();
  } catch {
    res.status(500).json({ message: "Yetki doğrulanırken bir hata oluştu." });
  }
}

module.exports = { requireAdmin };
