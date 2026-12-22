// Sunucu genelindeki günlük tavan: çok sayıda hesap açılarak dış servis
// kotalarının (Google Vision, Gemini) tüketilmesine karşı koruma.
const express = require("express");
const request = require("supertest");
const { createDailyQuota, dayKey } = require("../services/dailyQuota");
const { dailyLimit } = require("../middleware/dailyLimit");

describe("createDailyQuota (bellekteki sayaç)", () => {
  // İsim verilmeyen tavan veritabanına hiç gitmez; veritabanlı davranış
  // tests/integration/dailyQuota.test.js'te.
  it("tavana kadar izin verir, sonra reddeder", async () => {
    const quota = createDailyQuota(2);
    expect(await quota.tryConsume()).toBe(true);
    expect(await quota.tryConsume()).toBe(true);
    expect(await quota.tryConsume()).toBe(false);
    expect(await quota.remaining()).toBe(0);
  });

  it("Türkiye saatiyle gün değişince sıfırlanır", async () => {
    // 20:59 UTC = 23:59 TSİ; 21:00 UTC = ertesi gün 00:00 TSİ
    let now = new Date("2026-12-22T20:59:00Z");
    const quota = createDailyQuota(1, { now: () => now });
    expect(await quota.tryConsume()).toBe(true);
    expect(await quota.tryConsume()).toBe(false);

    now = new Date("2026-12-22T21:00:00Z");
    expect(await quota.remaining()).toBe(1);
    expect(await quota.tryConsume()).toBe(true);
  });

  it("veritabanı bağlı değilken isimli tavan da bellekte sayar", async () => {
    const quota = createDailyQuota(1, { name: "baglantisiz" });
    expect(await quota.tryConsume()).toBe(true);
    expect(await quota.tryConsume()).toBe(false);
  });

  it("gün anahtarı Türkiye saatine göre", () => {
    expect(dayKey(new Date("2026-12-22T20:59:00Z"))).toBe("2026-12-22");
    expect(dayKey(new Date("2026-12-22T21:00:00Z"))).toBe("2026-12-23");
  });
});

describe("dailyLimit middleware", () => {
  let savedNodeEnv;

  beforeEach(() => {
    // Middleware test ortamında kapalı; davranışını sınamak için açıyoruz.
    savedNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
  });

  afterEach(() => {
    process.env.NODE_ENV = savedNodeEnv;
  });

  function makeApp(max) {
    const app = express();
    app.get("/ai", dailyLimit(createDailyQuota(max), "Bugünlük sınır doldu."), (req, res) =>
      res.json({ ok: true })
    );
    return app;
  }

  it("tavan dolunca 429 ve Türkçe mesaj döner", async () => {
    const app = makeApp(1);
    await request(app).get("/ai").expect(200);
    const res = await request(app).get("/ai");
    expect(res.status).toBe(429);
    expect(res.body.message).toBe("Bugünlük sınır doldu.");
  });

  it("tavan tüm kullanıcılar için ortaktır", async () => {
    const app = makeApp(2);
    await request(app).get("/ai").set("x-test-user", "u1").expect(200);
    await request(app).get("/ai").set("x-test-user", "u2").expect(200);
    await request(app).get("/ai").set("x-test-user", "u3").expect(429);
  });
});

describe("GLOBAL_DAILY_LIMITS ortam değişkenleri", () => {
  const KEYS = ["DAILY_RECEIPT_LIMIT", "DAILY_RECIPE_LIMIT", "DAILY_SHELF_LIFE_AI_LIMIT"];
  let saved;

  beforeEach(() => {
    saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  function loadLimits() {
    let limits;
    jest.isolateModules(() => {
      limits = require("../config").GLOBAL_DAILY_LIMITS;
    });
    return limits;
  }

  it("tanımlı değilse varsayılanları kullanır", () => {
    KEYS.forEach((k) => delete process.env[k]);
    expect(loadLimits()).toEqual({ receiptUpload: 100, recipeSuggest: 300, shelfLifeAi: 300 });
  });

  it("geçerli değerleri alır, geçersizleri yok sayar", () => {
    process.env.DAILY_RECEIPT_LIMIT = "40";
    process.env.DAILY_RECIPE_LIMIT = "abc";
    process.env.DAILY_SHELF_LIFE_AI_LIMIT = "0";
    expect(loadLimits()).toEqual({ receiptUpload: 40, recipeSuggest: 300, shelfLifeAi: 300 });
  });
});
