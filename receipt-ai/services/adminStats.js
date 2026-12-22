const User = require("../models/User");
const Product = require("../models/Product");
const ConsumptionLog = require("../models/ConsumptionLog");
const SavedRecipe = require("../models/SavedRecipe");
const config = require("../config");
const { computeWasteScore } = require("./wasteScore");

const DAY_MS = 24 * 60 * 60 * 1000;
const SIGNUP_CHART_DAYS = 14;
const TIME_ZONE = "Europe/Istanbul";

// Yönetim panelinin özet verisi. Gizlilik gereği yalnızca TOPLAM sayılar
// döner: hiçbir kullanıcının e-postası, kiler içeriği ya da tarifleri yok.

function dayKey(date) {
  // "YYYY-MM-DD", Türkiye saatine göre (sunucu UTC'de çalışıyor).
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(date);
}

async function userStats(now) {
  const since7 = new Date(now - 7 * DAY_MS);
  const since30 = new Date(now - 30 * DAY_MS);
  const chartStart = new Date(now - (SIGNUP_CHART_DAYS - 1) * DAY_MS);
  chartStart.setUTCHours(0, 0, 0, 0);

  const [total, verified, newLast7Days, newLast30Days, recentSignups, activeIds] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ emailVerified: true }),
    User.countDocuments({ createdAt: { $gte: since7 } }),
    User.countDocuments({ createdAt: { $gte: since30 } }),
    User.find({ createdAt: { $gte: chartStart } }).select("createdAt").lean(),
    // "Etkin" için ayrı bir oturum kaydı tutulmuyor; mevcut veriden
    // türetiliyor: son 7 günde ürün ekleyen, tüketim/israf kaydı oluşturan
    // ya da tarif kaydeden kullanıcılar.
    Promise.all([
      Product.distinct("userId", { createdAt: { $gte: since7 } }),
      ConsumptionLog.distinct("userId", { createdAt: { $gte: since7 } }),
      SavedRecipe.distinct("userId", { createdAt: { $gte: since7 } }),
    ]),
  ]);

  const activeLast7Days = new Set(activeIds.flat().map(String)).size;

  const counts = new Map();
  for (const user of recentSignups) {
    const key = dayKey(user.createdAt);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const signupsByDay = [];
  for (let i = SIGNUP_CHART_DAYS - 1; i >= 0; i -= 1) {
    const key = dayKey(new Date(now - i * DAY_MS));
    signupsByDay.push({ date: key, count: counts.get(key) || 0 });
  }

  return {
    total,
    verified,
    unverified: total - verified,
    newLast7Days,
    newLast30Days,
    activeLast7Days,
    signupsByDay,
  };
}

async function impactStats(now) {
  const soon = new Date(now + config.EXPIRING_SOON_DAYS * DAY_MS);

  const [reasonCounts, rescued, productsInPantries, expiringSoon, scoredUserIds] = await Promise.all([
    ConsumptionLog.aggregate([{ $group: { _id: "$reason", count: { $sum: 1 } } }]),
    ConsumptionLog.countDocuments({ wasRescue: true }),
    Product.countDocuments(),
    Product.countDocuments({ effectiveExpireDate: { $gte: new Date(now), $lte: soon } }),
    ConsumptionLog.distinct("userId", { reason: { $in: ["consumed", "expired"] } }),
  ]);

  const byReason = Object.fromEntries(reasonCounts.map((row) => [row._id, row.count]));
  const consumed = byReason.consumed || 0;
  const expired = byReason.expired || 0;
  const decided = consumed + expired;

  // Kullanıcıların kendi ekranında gördüğü İsraf Skoru'nun (tüm zamanlar)
  // ortalaması. Proje ölçeğinde kullanıcı sayısı küçük olduğu için her biri
  // ayrı hesaplanıyor; çok büyürse bu, önceden hesaplanmış bir alana taşınmalı.
  const scores = (
    await Promise.all(scoredUserIds.map((userId) => computeWasteScore(userId, "all")))
  )
    .map((result) => result.score)
    .filter((score) => typeof score === "number");
  const averageWasteScore = scores.length
    ? Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 10) / 10
    : null;

  return {
    consumed,
    expired,
    rescued,
    quantityReduced: byReason.quantity_reduced || 0,
    consumedRatio: decided ? Math.round((consumed / decided) * 1000) / 10 : null,
    averageWasteScore,
    usersWithScore: scores.length,
    productsInPantries,
    expiringSoon,
  };
}

async function computeAdminOverview(now = Date.now()) {
  const [users, impact] = await Promise.all([userStats(now), impactStats(now)]);
  return { users, impact, generatedAt: new Date(now).toISOString() };
}

module.exports = { computeAdminOverview, SIGNUP_CHART_DAYS };
