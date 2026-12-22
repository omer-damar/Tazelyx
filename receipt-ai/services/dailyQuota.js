// Sunucu genelinde (tüm kullanıcılar toplamı) günlük kullanım tavanı.
// Kullanıcı başına sınır (middleware/userRateLimit.js) tek bir hesabı
// durdurur; ama biri çok sayıda hesap açarsa her hesap kendi sınırını ayrı
// kullanır. Bu tavan, ücretli/kotalı dış servislere (Google Vision, Gemini)
// giden toplam çağrıyı hesap sayısından bağımsız olarak sınırlar.
//
// Sayaç veritabanında tutulur (models/DailyUsage.js): ücretsiz Render
// sunucusu 15 dakika boşta kalınca uyuyor ve uyanınca bellek sıfırlanıyor;
// sayaç bellekte olsaydı tavan her uyanışta baştan başlardı. Artırma tek bir
// atomik işlemle yapılır, aynı anda gelen istekler tavanı aşamaz.
//
// Veritabanına o an ulaşılamıyorsa bellekteki sayaca düşülür: koruma
// tamamen kalkmasın, ama sunucu da yalnızca sayaç yüzünden hata vermesin.
const mongoose = require("mongoose");
const DailyUsage = require("../models/DailyUsage");

const DUPLICATE_KEY = 11000;

// Gün sınırı Türkiye saatine göre: kullanıcıya "yarın tekrar dene" dendiğinde
// gece yarısı sıfırlanması beklenir.
function dayKey(date) {
  return date.toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}

function databaseReady() {
  return mongoose.connection.readyState === 1;
}

// Bellekteki sayaç: veritabanı yokken (birim testleri, bağlantı kopması).
function createMemoryCounter(max) {
  let currentDay = null;
  let used = 0;

  function roll(today) {
    if (today !== currentDay) {
      currentDay = today;
      used = 0;
    }
  }

  return {
    tryConsume(today) {
      roll(today);
      if (used >= max) return false;
      used += 1;
      return true;
    },
    used(today) {
      roll(today);
      return used;
    },
  };
}

// Günün belgesi yoksa açar, varsa tavanın altındaysa bir artırır. Tavan
// doluysa filtre eşleşmez ve upsert aynı (name, day) ile yeni belge açmaya
// çalışır; benzersiz indeks bunu reddeder (E11000) = hak kalmadı. Aynı anda
// gelen ilk iki istekte de biri E11000 alır; o yüzden bir kez yeniden denenir.
async function consumeInDatabase(name, day, max) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const doc = await DailyUsage.findOneAndUpdate(
        { name, day, used: { $lt: max } },
        { $inc: { used: 1 } },
        { upsert: true, returnDocument: "after", setDefaultsOnInsert: false }
      ).lean();
      return Boolean(doc);
    } catch (error) {
      if (error.code !== DUPLICATE_KEY) throw error;
    }
  }
  return false;
}

async function usedInDatabase(name, day) {
  const doc = await DailyUsage.findOne({ name, day }).select("used").lean();
  return doc ? doc.used : 0;
}

// name verilmezse yalnızca bellekte sayar (birim testleri için).
function createDailyQuota(max, { name = null, now = () => new Date() } = {}) {
  const memory = createMemoryCounter(max);
  const useDatabase = () => Boolean(name) && databaseReady();

  async function used() {
    const today = dayKey(now());
    if (useDatabase()) {
      try {
        return await usedInDatabase(name, today);
      } catch (error) {
        console.warn(`Günlük tavan (${name}) okunamadı, bellekteki sayaç gösteriliyor:`, error.message);
      }
    }
    return memory.used(today);
  }

  return {
    name,
    max,
    // Hak varsa bir tane harcar ve true döner; tavan dolmuşsa false.
    async tryConsume() {
      const today = dayKey(now());
      if (useDatabase()) {
        try {
          return await consumeInDatabase(name, today, max);
        } catch (error) {
          console.warn(`Günlük tavan (${name}) veritabanına yazılamadı, bellekteki sayaç kullanılıyor:`, error.message);
        }
      }
      return memory.tryConsume(today);
    },
    async remaining() {
      return Math.max(0, max - (await used()));
    },
  };
}

// Yönetim panelinde "bugün ne kadarı kullanıldı" göstermek için adlandırılmış
// tavanlar.
const registry = new Map();

function registerDailyQuota(name, max) {
  const quota = createDailyQuota(max, { name });
  registry.set(name, quota);
  return quota;
}

async function getDailyQuotaStatus() {
  return Promise.all(
    [...registry.entries()].map(async ([name, quota]) => {
      const remaining = await quota.remaining();
      return { name, max: quota.max, used: quota.max - remaining, remaining };
    })
  );
}

module.exports = { createDailyQuota, dayKey, registerDailyQuota, getDailyQuotaStatus };
