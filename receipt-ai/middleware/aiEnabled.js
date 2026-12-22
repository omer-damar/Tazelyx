const { isAiEnabled } = require("../services/appSettings");

// AI'ya dayanan uç noktaları (tarif önerisi) acil durum anahtarına bağlar.
// Kullanıcı ve günlük sınırlardan ÖNCE çalışır: AI kapalıyken boşuna hak
// harcanmasın.
function requireAiEnabled(message) {
  return async (req, res, next) => {
    try {
      if (await isAiEnabled()) return next();
      // Bilerek verilen bir yanıt: panelde sunucu hatası olarak görünmesin.
      res.locals.expectedStatus = 503;
      return res.status(503).json({ message, code: "AI_DISABLED" });
    } catch {
      // Ayar okunamıyorsa özelliği kapatmak yerine açık bırak.
      return next();
    }
  };
}

module.exports = { requireAiEnabled };
