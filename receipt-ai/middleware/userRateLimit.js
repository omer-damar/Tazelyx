const rateLimit = require("express-rate-limit");

// Oturum açmış kullanıcı başına (IP'ye göre değil, req.userId'ye göre) istek
// sınırı. requireAuth'tan SONRA kullanılmalı. IP'ye göre sınır burada işe
// yaramaz: aynı hotspot/okul ağındaki herkes tek IP'den çıkar, tek bir
// kullanıcı da farklı ağlardan gelebilir.
function userRateLimit({ windowMs, max, message }) {
  return rateLimit({
    windowMs,
    max,
    keyGenerator: (req) => `user:${req.userId}`,
    // Integration testleri aynı kullanıcıyla art arda istek atıyor.
    skip: () => process.env.NODE_ENV === "test",
    standardHeaders: true,
    legacyHeaders: false,
    message: { message },
  });
}

module.exports = { userRateLimit };
