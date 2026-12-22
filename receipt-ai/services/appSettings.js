const AppSettings = require("../models/AppSettings");

// Ayarlar her istekte veritabanından okunmasın diye kısa süre bellekte
// tutulur; panelden yapılan değişiklik aynı süreçte hemen geçerli olur
// (Render'da tek sunucu çalışıyor).
const CACHE_MS = 30 * 1000;
let cached = null;
let cachedAt = 0;

const ANNOUNCEMENT_MAX_LENGTH = 280;

function toPlain(doc) {
  return {
    aiEnabled: doc?.aiEnabled !== false,
    announcement: {
      text: doc?.announcement?.text || "",
      tone: doc?.announcement?.tone || "info",
      active: Boolean(doc?.announcement?.active),
      updatedAt: doc?.announcement?.updatedAt || null,
    },
  };
}

async function getAppSettings() {
  if (cached && Date.now() - cachedAt < CACHE_MS) return cached;
  const doc = await AppSettings.findOne({ key: "global" }).lean();
  cached = toPlain(doc);
  cachedAt = Date.now();
  return cached;
}

// patch: { aiEnabled?, announcement?: { text, tone, active } }. Geçersiz
// alanlar için Error (status 400) fırlatır.
async function updateAppSettings(patch = {}) {
  const set = {};
  if (patch.aiEnabled !== undefined) {
    if (typeof patch.aiEnabled !== "boolean") throw badRequest("aiEnabled true ya da false olmalı.");
    set.aiEnabled = patch.aiEnabled;
  }
  if (patch.announcement !== undefined) {
    const { text = "", tone = "info", active = false } = patch.announcement || {};
    const trimmed = String(text).trim();
    if (trimmed.length > ANNOUNCEMENT_MAX_LENGTH) {
      throw badRequest(`Duyuru en fazla ${ANNOUNCEMENT_MAX_LENGTH} karakter olabilir.`);
    }
    if (!["info", "warning"].includes(tone)) throw badRequest("Duyuru türü geçersiz.");
    if (active && !trimmed) throw badRequest("Boş bir duyuru yayınlanamaz.");
    set.announcement = { text: trimmed, tone, active: Boolean(active), updatedAt: new Date() };
  }
  const doc = await AppSettings.findOneAndUpdate(
    { key: "global" },
    { $set: set },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  ).lean();
  cached = toPlain(doc);
  cachedAt = Date.now();
  return cached;
}

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

// Testler için önbelleği boşaltır.
function resetAppSettingsCache() {
  cached = null;
  cachedAt = 0;
}

async function isAiEnabled() {
  return (await getAppSettings()).aiEnabled;
}

module.exports = {
  getAppSettings,
  updateAppSettings,
  resetAppSettingsCache,
  isAiEnabled,
  ANNOUNCEMENT_MAX_LENGTH,
};
