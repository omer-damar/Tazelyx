const User = require("../models/User");
const Product = require("../models/Product");
const ConsumptionLog = require("../models/ConsumptionLog");
const DemoRefresh = require("../models/DemoRefresh");
const { NEW_PRODUCTS, RUNNING_LOW_LOGS, POOL } = require("./demoData");

// Sunum/demo hesabını yönetim panelinden tek dokunuşla tazeler:
//   1) tarihi geçmiş ürünleri siler,
//   2) çeşitli son kullanma tarihli zengin bir kiler ekler (adı zaten
//      kilerde olan ürün atlanır),
//   3) son tüketim kaydından BU YANA geçen günler için (en fazla 60 gün)
//      iyileşen bir trendle tüketim/israf geçmişi üretir — art arda
//      yenilemeler aynı günleri iki kez saymaz,
//   4) "tükenmek üzere" örneği için birkaç ürüne son 3 günlük yoğun kullanım ekler.
// Yapılan her şey DemoRefresh'e yazılır; "geri al" son yenilemeyi tamamen
// geri çevirir. Hangi hesabın demo olduğu koda değil, DEMO_ACCOUNT_EMAIL
// ortam değişkenine bağlı; başka hiçbir hesaba dokunulmaz.

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_HISTORY_DAYS = 60;
const RUNNING_LOW_DAYS = 3;
// Saatler Türkiye saatine göre üretilir (UTC+3, yaz saati uygulaması yok).
const ISTANBUL_OFFSET_HOURS = 3;
const MEAL_HOURS = [8, 9, 13, 14, 19, 20, 21];

function demoError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function demoEmail() {
  return (process.env.DEMO_ACCOUNT_EMAIL || "").toLowerCase().trim();
}

async function findDemoUser() {
  const email = demoEmail();
  if (!email) throw demoError("Demo hesabı tanımlı değil (DEMO_ACCOUNT_EMAIL).", 400);
  const user = await User.findOne({ email });
  if (!user) throw demoError("DEMO_ACCOUNT_EMAIL ile kayıtlı bir hesap bulunamadı.", 404);
  return user;
}

const round2 = (x) => Math.round(x * 100) / 100;

function weightedPick(items, random) {
  const total = items.reduce((sum, item) => sum + item.w, 0);
  let roll = random() * total;
  for (const item of items) {
    roll -= item.w;
    if (roll <= 0) return item;
  }
  return items[items.length - 1];
}

// İsraf oranı zamanla düşüyor (alışkanlıklar iyileşiyor).
function expiredProbability(daysAgo) {
  if (daysAgo >= 40) return 0.22;
  if (daysAgo >= 20) return 0.13;
  return 0.06;
}

// since: bu andan SONRAKİ kayıtlar üretilir (son mevcut kayıt).
function buildHistory(now, since, random) {
  const logs = [];
  const daysSince = since ? Math.floor((now - since.getTime()) / DAY_MS) : MAX_HISTORY_DAYS + 1;
  const firstDay = Math.min(MAX_HISTORY_DAYS, daysSince);

  for (let daysAgo = firstDay; daysAgo >= 0; daysAgo -= 1) {
    const day = new Date(now - daysAgo * DAY_MS);
    const localDay = new Date(day.getTime() + ISTANBUL_OFFSET_HOURS * 3600 * 1000).getUTCDay();
    const weekend = localDay === 0 || localDay === 6;
    const events = random() < 0.05 ? 0 : weekend ? 3 + Math.floor(random() * 4) : 2 + Math.floor(random() * 3);

    for (let i = 0; i < events; i += 1) {
      const roll = random();
      let reason = "consumed";
      if (roll < expiredProbability(daysAgo)) reason = "expired";
      else if (roll > 0.93) reason = "quantity_reduced";

      const item = reason === "expired" ? weightedPick(POOL.filter((p) => p.perish), random) : weightedPick(POOL, random);
      const hour = reason === "expired" ? 9 + Math.floor(random() * 4) : MEAL_HOURS[Math.floor(random() * MEAL_HOURS.length)];
      const createdAt = new Date(day);
      createdAt.setUTCHours(hour - ISTANBUL_OFFSET_HOURS, Math.floor(random() * 60), Math.floor(random() * 60), 0);
      if (createdAt.getTime() > now - 30 * 60 * 1000) {
        createdAt.setTime(now - (30 + Math.floor(random() * 240)) * 60 * 1000);
      }
      if (since && createdAt <= since) continue;

      const base = item.q[0] + random() * (item.q[1] - item.q[0]);
      const quantity = item.u === "adet" ? Math.max(1, Math.round(base)) : round2(base);
      const wasRescue = reason === "consumed" && random() < (item.perish ? 0.16 : 0.03);
      logs.push({ productName: item.n, quantity, unit: item.u, reason, wasRescue, createdAt });
    }
  }
  return logs;
}

async function refreshDemoAccount({ now = Date.now(), random = Math.random } = {}) {
  const user = await findDemoUser();
  const userId = user._id;

  const products = await Product.find({ userId }).lean();
  const expired = products.filter((p) => p.effectiveExpireDate && new Date(p.effectiveExpireDate) < now);
  const expiredIds = new Set(expired.map((p) => String(p._id)));
  const keptNames = new Set(products.filter((p) => !expiredIds.has(String(p._id))).map((p) => p.name));

  const productDocs = NEW_PRODUCTS.filter((p) => !keptNames.has(p.name)).map((p, i) => {
    const expire = new Date(now + p.daysLeft * DAY_MS);
    const addedDaysAgo = 1 + (i % 9); // "Yeni eklenen" sıralaması çeşitli görünsün
    return {
      userId,
      name: p.name,
      quantity: p.quantity,
      unit: p.unit,
      source: p.manual ? "manual" : "receipt",
      estimatedShelfLifeDays: p.daysLeft + addedDaysAgo,
      estimatedExpireDate: expire,
      manualExpireDate: p.manual ? expire : null,
      effectiveExpireDate: expire,
      expireDateSource: p.manual ? "manual" : "estimated",
      createdAt: new Date(now - addedDaysAgo * DAY_MS - Math.floor(random() * 8) * 3600 * 1000),
    };
  });

  const lastLog = await ConsumptionLog.findOne({ userId }).sort({ createdAt: -1 }).select("createdAt").lean();
  const history = buildHistory(now, lastLog?.createdAt || null, random);

  const recentLowNames = new Set(
    await ConsumptionLog.distinct("productName", {
      userId,
      reason: "quantity_reduced",
      createdAt: { $gte: new Date(now - RUNNING_LOW_DAYS * DAY_MS) },
    })
  );
  const lowLogs = [];
  for (const [name, def] of Object.entries(RUNNING_LOW_LOGS)) {
    if (recentLowNames.has(name)) continue;
    def.amounts.forEach((quantity, index) => {
      const daysAgo = def.amounts.length - index; // 3, 2, 1
      lowLogs.push({
        productName: name,
        quantity,
        unit: def.unit,
        reason: "quantity_reduced",
        wasRescue: false,
        createdAt: new Date(now - daysAgo * DAY_MS - (index === 0 ? 3600 * 1000 : 0)),
      });
    });
  }

  const rescued = history.filter((log) => log.wasRescue).length;

  await Product.deleteMany({ _id: { $in: expired.map((p) => p._id) } });
  const insertedProducts = productDocs.length ? await Product.insertMany(productDocs) : [];
  const logDocs = [...lowLogs, ...history].map((log) => ({ userId, ...log }));
  const insertedLogs = logDocs.length ? await ConsumptionLog.insertMany(logDocs) : [];
  if (rescued > 0) await User.updateOne({ _id: userId }, { $inc: { rescueCount: rescued } });

  // Yalnızca son yenileme geri alınabilir.
  await DemoRefresh.deleteMany({ userId });
  const record = await DemoRefresh.create({
    userId,
    deletedProducts: expired,
    insertedProductIds: insertedProducts.map((p) => p._id),
    insertedLogIds: insertedLogs.map((l) => l._id),
    rescueCountBefore: user.rescueCount || 0,
    summary: {
      deletedProducts: expired.length,
      insertedProducts: insertedProducts.length,
      insertedLogs: insertedLogs.length,
    },
  });

  return { createdAt: record.createdAt, undoneAt: null, summary: record.summary };
}

async function undoLastDemoRefresh() {
  const user = await findDemoUser();
  const record = await DemoRefresh.findOne({ userId: user._id, undoneAt: null }).sort({ createdAt: -1 });
  if (!record) throw demoError("Geri alınacak bir demo yenilemesi yok.", 409);

  await Product.deleteMany({ _id: { $in: record.insertedProductIds } });
  await ConsumptionLog.deleteMany({ _id: { $in: record.insertedLogIds } });
  if (record.deletedProducts.length) await Product.insertMany(record.deletedProducts);
  await User.updateOne({ _id: user._id }, { $set: { rescueCount: record.rescueCountBefore } });

  record.undoneAt = new Date();
  await record.save();
  return { createdAt: record.createdAt, undoneAt: record.undoneAt, summary: record.summary };
}

// Panel için: demo hesabı tanımlı mı, bulundu mu, son yenileme ne zaman.
async function getDemoStatus() {
  const email = demoEmail();
  if (!email) return { configured: false, accountFound: false, lastRefresh: null };
  const user = await User.findOne({ email }).select("_id").lean();
  if (!user) return { configured: true, accountFound: false, lastRefresh: null };
  const record = await DemoRefresh.findOne({ userId: user._id }).sort({ createdAt: -1 }).lean();
  return {
    configured: true,
    accountFound: true,
    lastRefresh: record ? { createdAt: record.createdAt, undoneAt: record.undoneAt, summary: record.summary } : null,
  };
}

module.exports = { refreshDemoAccount, undoLastDemoRefresh, getDemoStatus, buildHistory };
