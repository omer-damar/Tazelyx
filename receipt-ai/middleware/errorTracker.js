const mongoose = require("mongoose");
const ServerErrorLog = require("../models/ServerErrorLog");

const OBJECT_ID = /\b[0-9a-f]{24}\b/gi;
const LONG_TOKEN = /\b[0-9a-z_-]{32,}\b/gi;

// Panelde gösterilecek yol: sorgu dizesi atılır, kimlik numaraları ve uzun
// belirteçler maskelenir ("/api/products/665f…" → "/api/products/:id").
function sanitizePath(originalUrl) {
  return String(originalUrl || "")
    .split("?")[0]
    .replace(OBJECT_ID, ":id")
    .replace(LONG_TOKEN, ":token")
    .slice(0, 200);
}

// 5xx ile biten her isteği, yanıt gönderildikten SONRA kaydeder (yanıtı
// geciktirmez). Hata işleyici res.locals.errorName'i doldurursa o da yazılır.
function trackServerErrors(req, res, next) {
  res.on("finish", () => {
    if (res.statusCode < 500 || mongoose.connection.readyState !== 1) return;
    ServerErrorLog.create({
      method: req.method,
      path: sanitizePath(req.originalUrl),
      status: res.statusCode,
      errorName: res.locals.errorName,
    }).catch(() => {});
  });
  next();
}

module.exports = { trackServerErrors, sanitizePath };
