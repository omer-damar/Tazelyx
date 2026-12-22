// Günlük tavanın veritabanındaki sayacı: sunucu yeniden başlasa da (Render'ın
// uykudan uyanması) kaldığı yerden sayması ve aynı anda gelen isteklerde
// tavanın aşılmaması.
jest.setTimeout(20000);

const express = require("express");
const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const DailyUsage = require("../../models/DailyUsage");
const { createDailyQuota } = require("../../services/dailyQuota");
const { dailyLimit } = require("../../middleware/dailyLimit");

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  // Benzersiz (name, day) indeksi eşzamanlılık testinden önce hazır olmalı.
  await DailyUsage.init();
}, 60000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

afterEach(async () => {
  await DailyUsage.deleteMany({});
});

const fixedNow = (iso) => () => new Date(iso);

describe("veritabanındaki günlük tavan", () => {
  it("sayacı veritabanına yazar", async () => {
    const quota = createDailyQuota(3, { name: "receiptUpload", now: fixedNow("2026-12-23T10:00:00Z") });
    expect(await quota.tryConsume()).toBe(true);
    expect(await quota.tryConsume()).toBe(true);

    const doc = await DailyUsage.findOne({ name: "receiptUpload", day: "2026-12-23" }).lean();
    expect(doc.used).toBe(2);
    expect(await quota.remaining()).toBe(1);
  });

  it("sunucu yeniden başlasa da kaldığı yerden sayar", async () => {
    const now = fixedNow("2026-12-23T10:00:00Z");
    const before = createDailyQuota(2, { name: "recipeSuggest", now });
    expect(await before.tryConsume()).toBe(true);
    expect(await before.tryConsume()).toBe(true);

    // Yeniden başlayan sunucu: bellekte hiçbir şey yok, yeni bir nesne.
    const afterRestart = createDailyQuota(2, { name: "recipeSuggest", now });
    expect(await afterRestart.remaining()).toBe(0);
    expect(await afterRestart.tryConsume()).toBe(false);
  });

  it("aynı anda gelen isteklerde tavanı aşmaz", async () => {
    const quota = createDailyQuota(5, { name: "shelfLifeAi", now: fixedNow("2026-12-23T10:00:00Z") });
    const results = await Promise.all(Array.from({ length: 25 }, () => quota.tryConsume()));

    expect(results.filter(Boolean)).toHaveLength(5);
    const docs = await DailyUsage.find({ name: "shelfLifeAi" }).lean();
    expect(docs).toHaveLength(1);
    expect(docs[0].used).toBe(5);
  });

  it("Türkiye saatiyle gün değişince yeni günden başlar", async () => {
    let iso = "2026-12-23T20:59:00Z"; // 23:59 TSİ
    const quota = createDailyQuota(1, { name: "receiptUpload", now: () => new Date(iso) });
    expect(await quota.tryConsume()).toBe(true);
    expect(await quota.tryConsume()).toBe(false);

    iso = "2026-12-23T21:00:00Z"; // ertesi gün 00:00 TSİ
    expect(await quota.tryConsume()).toBe(true);
    expect(await DailyUsage.countDocuments({ name: "receiptUpload" })).toBe(2);
  });

  it("tavanlar birbirinden bağımsızdır", async () => {
    const now = fixedNow("2026-12-23T10:00:00Z");
    const receipts = createDailyQuota(1, { name: "receiptUpload", now });
    const recipes = createDailyQuota(1, { name: "recipeSuggest", now });
    expect(await receipts.tryConsume()).toBe(true);
    expect(await receipts.tryConsume()).toBe(false);
    expect(await recipes.tryConsume()).toBe(true);
  });

  it("middleware yeniden başlamadan sonra da 429 döner", async () => {
    const savedNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
    try {
      const now = fixedNow("2026-12-23T10:00:00Z");
      const makeApp = () => {
        const app = express();
        const quota = createDailyQuota(1, { name: "receiptUpload", now });
        app.post("/upload", dailyLimit(quota, "Bugünlük fiş okuma sınırına ulaşıldı."), (req, res) =>
          res.json({ ok: true })
        );
        return app;
      };

      await request(makeApp()).post("/upload").expect(200);
      const res = await request(makeApp()).post("/upload");
      expect(res.status).toBe(429);
      expect(res.body.message).toBe("Bugünlük fiş okuma sınırına ulaşıldı.");
    } finally {
      process.env.NODE_ENV = savedNodeEnv;
    }
  });
});
