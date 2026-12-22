// Sunucu genelinde (tüm kullanıcılar toplamı) günlük kullanım tavanı.
// Kullanıcı başına sınır (middleware/userRateLimit.js) tek bir hesabı
// durdurur; ama biri çok sayıda hesap açarsa her hesap kendi sınırını ayrı
// kullanır. Bu tavan, ücretli/kotalı dış servislere (Google Vision, Gemini)
// giden toplam çağrıyı hesap sayısından bağımsız olarak sınırlar.
//
// Sayaç bellekte tutulur: sunucu yeniden başlarsa (ör. ücretsiz Render'ın
// uykudan uyanması) sıfırlanır. Tam bir muhasebe değil; amaç kötüye kullanımın
// hızını kesmek ve en kötü durumdaki maliyeti küçük tutmak.

// Gün sınırı Türkiye saatine göre: kullanıcıya "yarın tekrar dene" dendiğinde
// gece yarısı sıfırlanması beklenir.
function dayKey(date) {
  return date.toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}

function createDailyQuota(max, now = () => new Date()) {
  let currentDay = null;
  let used = 0;

  function roll() {
    const today = dayKey(now());
    if (today !== currentDay) {
      currentDay = today;
      used = 0;
    }
  }

  return {
    // Hak varsa bir tane harcar ve true döner; tavan dolmuşsa false.
    tryConsume() {
      roll();
      if (used >= max) return false;
      used += 1;
      return true;
    },
    remaining() {
      roll();
      return Math.max(0, max - used);
    },
    max,
  };
}

// Yönetim panelinde "bugün ne kadarı kullanıldı" göstermek için adlandırılmış
// tavanlar. Sayaçlar bellekte olduğundan sunucu yeniden başlayınca sıfırlanır.
const registry = new Map();

function registerDailyQuota(name, quota) {
  registry.set(name, quota);
  return quota;
}

function getDailyQuotaStatus() {
  return [...registry.entries()].map(([name, quota]) => {
    const remaining = quota.remaining();
    return { name, max: quota.max, used: quota.max - remaining, remaining };
  });
}

module.exports = { createDailyQuota, dayKey, registerDailyQuota, getDailyQuotaStatus };
