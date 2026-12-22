const { verifyToken } = require("../services/auth");
const User = require("../models/User");

const SUSPENDED_MESSAGE = "Hesabın askıya alındı. Bir yanlışlık olduğunu düşünüyorsan bizimle iletişime geç.";

// Authorization: Bearer <token> başlığını doğrular ve req.userId'yi set eder.
// Bundan sonraki route'lar (products/recipes/dashboard/consumption-log/
// upload) hep bu değeri kullanarak veriyi kullanıcıya göre filtreler.
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const [scheme, token] = authHeader.split(" ");

  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({
      message: "Yetkilendirme gerekli. Authorization: Bearer <token> başlığı eksik.",
    });
  }

  let payload;
  try {
    payload = verifyToken(token);
  } catch {
    return res.status(401).json({ message: "Geçersiz veya süresi dolmuş token." });
  }

  // JWT durumsuz olduğu için hesap silindikten sonra da (7 gün boyunca)
  // imzası geçerli kalır. Kullanıcının hâlâ var olduğunu doğrulamazsak, silinmiş
  // bir hesabın belirteciyle gelen istek (ör. ürün ekleme) sahipsiz kayıt
  // oluşturabilirdi.
  let user;
  try {
    user = await User.findById(payload.userId).select("suspended").lean();
  } catch (error) {
    // Geçersiz bir userId (ör. ObjectId olmayan) belirteç sahtesi/bozuk
    // demektir; veritabanı erişim hatası ise bizim hatamızdır.
    if (error.name === "CastError") {
      return res.status(401).json({ message: "Geçersiz veya süresi dolmuş token." });
    }
    return res.status(500).json({ message: "Kimlik doğrulanırken bir hata oluştu." });
  }

  if (!user) {
    return res.status(401).json({ message: "Bu belirtece ait hesap bulunamadı." });
  }

  // Yönetici bir hesabı askıya aldığında açık oturumlar da hemen kapanır:
  // 401, uygulamada oturumu kapatıp giriş ekranına döndürür.
  if (user.suspended) {
    return res.status(401).json({ message: SUSPENDED_MESSAGE, code: "ACCOUNT_SUSPENDED" });
  }

  req.userId = payload.userId;
  next();
}

module.exports = { requireAuth, SUSPENDED_MESSAGE };
