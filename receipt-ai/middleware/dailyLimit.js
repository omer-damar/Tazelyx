// Bir uç noktayı sunucu genelindeki günlük tavana bağlar (bkz.
// services/dailyQuota.js). Kullanıcı başına sınırlayıcıdan SONRA kullanılmalı:
// kendi sınırına takılan bir kullanıcının istekleri ortak tavandan yemesin.
function dailyLimit(quota, message) {
  return (req, res, next) => {
    // Integration testleri aynı uç noktalara art arda istek atıyor.
    if (process.env.NODE_ENV === "test") return next();
    if (quota.tryConsume()) return next();
    return res.status(429).json({ message });
  };
}

module.exports = { dailyLimit };
