// Yönetim paneli: rol kontrolü, /auth/me ve özet verisi (gerçek Express app +
// bellek içi MongoDB; kurulum ownership.test.js ile aynı).
process.env.JWT_SECRET = "integration-test-only-secret-value-not-real-1234567890";
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || "integration-test-dummy-key";

jest.mock("../../services/email", () => ({
  sendVerificationEmail: jest.fn().mockResolvedValue(undefined),
  sendPasswordResetEmail: jest.fn().mockResolvedValue(undefined),
}));

// Entegrasyon dosyaları paralel çalışırken (her biri kendi bellek içi
// veritabanı + bcrypt) tek bir test 5 sn'lik varsayılan süreyi aşabiliyor.
jest.setTimeout(20000);

const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const app = require("../../app");
const User = require("../../models/User");
const Product = require("../../models/Product");
const ConsumptionLog = require("../../models/ConsumptionLog");
const AiUsageLog = require("../../models/AiUsageLog");
const ServerErrorLog = require("../../models/ServerErrorLog");
const express = require("express");
const { sanitizePath, trackServerErrors } = require("../../middleware/errorTracker");
const AdminActionLog = require("../../models/AdminActionLog");
const { maskEmail } = require("../../services/adminActions");
const { resetAppSettingsCache } = require("../../services/appSettings");
const { sendVerificationEmail } = require("../../services/email");

const DAY_MS = 24 * 60 * 60 * 1000;
let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
}, 60000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

afterEach(async () => {
  resetAppSettingsCache();
  delete process.env.DEMO_ACCOUNT_EMAIL;
  const collections = mongoose.connection.collections;
  await Promise.all(Object.values(collections).map((collection) => collection.deleteMany({})));
});

async function login(email, { verified = true } = {}) {
  await request(app).post("/api/auth/register").send({ email, password: "password123", name: "Test" }).expect(201);
  if (!verified) return null;
  await User.updateOne({ email }, { emailVerified: true });
  const res = await request(app).post("/api/auth/login").send({ email, password: "password123" }).expect(200);
  return { token: res.body.token, userId: res.body.user.id, user: res.body.user };
}

async function loginAsAdmin(email = "admin@example.com") {
  const session = await login(email);
  await User.updateOne({ email }, { role: "admin" });
  return session;
}

describe("rol bilgisi", () => {
  it("yeni hesap 'user' rolüyle başlar ve giriş yanıtında rol döner", async () => {
    const { user } = await login("a@example.com");
    expect(user.role).toBe("user");
  });

  it("GET /api/auth/me sonradan verilen rolü de döndürür", async () => {
    const { token } = await login("a@example.com");
    await User.updateOne({ email: "a@example.com" }, { role: "admin" });
    const res = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${token}`).expect(200);
    expect(res.body.user).toMatchObject({ email: "a@example.com", role: "admin" });
    expect(res.body.user.passwordHash).toBeUndefined();
  });

  it("kayıt isteğinde gönderilen role alanı yok sayılır", async () => {
    await request(app)
      .post("/api/auth/register")
      .send({ email: "x@example.com", password: "password123", name: "X", role: "admin" })
      .expect(201);
    const user = await User.findOne({ email: "x@example.com" }).lean();
    expect(user.role).toBe("user");
  });
});

describe("GET /api/admin/overview yetkisi", () => {
  it("giriş yapılmadan 401", async () => {
    await request(app).get("/api/admin/overview").expect(401);
  });

  it("normal kullanıcıya 403", async () => {
    const { token } = await login("a@example.com");
    await request(app).get("/api/admin/overview").set("Authorization", `Bearer ${token}`).expect(403);
  });

  it("rolü geri alınan yönetici, aynı belirteçle erişimini hemen kaybeder", async () => {
    const { token } = await loginAsAdmin();
    await request(app).get("/api/admin/overview").set("Authorization", `Bearer ${token}`).expect(200);
    await User.updateOne({ email: "admin@example.com" }, { role: "user" });
    await request(app).get("/api/admin/overview").set("Authorization", `Bearer ${token}`).expect(403);
  });
});

describe("GET /api/admin/overview verisi", () => {
  it("kullanıcı ve israf etkisi toplamlarını hesaplar, kişisel veri döndürmez", async () => {
    const { token } = await loginAsAdmin();
    const { userId } = await login("b@example.com");
    await login("c@example.com", { verified: false });
    // 40 gün önce kaydolmuş eski bir kullanıcı
    await User.create({
      email: "old@example.com",
      passwordHash: "x",
      emailVerified: true,
      createdAt: new Date(Date.now() - 40 * DAY_MS),
    });

    const soon = new Date(Date.now() + 2 * DAY_MS);
    await Product.create({
      userId,
      name: "süt",
      quantity: 1,
      unit: "lt",
      estimatedShelfLifeDays: 2,
      estimatedExpireDate: soon,
      effectiveExpireDate: soon,
    });
    await ConsumptionLog.create([
      { userId, productName: "muz", quantity: 1, unit: "kg", reason: "consumed", wasRescue: true },
      { userId, productName: "ekmek", quantity: 1, unit: "adet", reason: "consumed" },
      { userId, productName: "marul", quantity: 1, unit: "adet", reason: "expired" },
      { userId, productName: "peynir", quantity: 0.1, unit: "kg", reason: "quantity_reduced" },
    ]);

    const res = await request(app).get("/api/admin/overview").set("Authorization", `Bearer ${token}`).expect(200);

    expect(res.body.users).toMatchObject({
      total: 4,
      verified: 3,
      unverified: 1,
      newLast7Days: 3,
      newLast30Days: 3,
      activeLast7Days: 1,
    });
    expect(res.body.users.signupsByDay).toHaveLength(14);
    expect(res.body.users.signupsByDay.reduce((sum, day) => sum + day.count, 0)).toBe(3);

    expect(res.body.impact).toMatchObject({
      consumed: 2,
      expired: 1,
      rescued: 1,
      quantityReduced: 1,
      consumedRatio: 66.7,
      usersWithScore: 1,
      productsInPantries: 1,
      expiringSoon: 1,
    });
    expect(typeof res.body.impact.averageWasteScore).toBe("number");

    const body = JSON.stringify(res.body);
    expect(body).not.toContain("@example.com");
    expect(body).not.toContain("muz");
  });

  it("hiç kayıt yokken oranlar null döner", async () => {
    const { token } = await loginAsAdmin();
    const res = await request(app).get("/api/admin/overview").set("Authorization", `Bearer ${token}`).expect(200);
    expect(res.body.impact.consumedRatio).toBeNull();
    expect(res.body.impact.averageWasteScore).toBeNull();
  });
});

describe("AI kullanımı ve sunucu hataları", () => {
  it("normal kullanıcı AI ve hata uç noktalarına erişemez", async () => {
    const { token } = await login("u@example.com");
    await request(app).get("/api/admin/ai-usage").set("Authorization", `Bearer ${token}`).expect(403);
    await request(app).get("/api/admin/errors").set("Authorization", `Bearer ${token}`).expect(403);
  });

  it("son 7 günün çağrılarını servis ve modele göre özetler", async () => {
    const { token } = await loginAsAdmin();
    const old = new Date(Date.now() - 10 * DAY_MS);
    await AiUsageLog.create([
      { service: "recipes", ok: true, provider: "groq", model: "openai/gpt-oss-120b", durationMs: 4000,
        attempts: [{ provider: "gemini", model: "g1", outcome: "failed", status: "503" },
          { provider: "groq", model: "openai/gpt-oss-120b", outcome: "ok" }] },
      { service: "recipes", ok: true, provider: "gemini", model: "g1", durationMs: 2000,
        attempts: [{ provider: "gemini", model: "g1", outcome: "ok" }] },
      { service: "receipt", ok: false, durationMs: 9000, errorKind: "429", attempts: [] },
    ]);
    await AiUsageLog.collection.insertOne({ service: "shelfLife", ok: true, durationMs: 1, attempts: [], createdAt: old });

    const res = await request(app).get("/api/admin/ai-usage").set("Authorization", `Bearer ${token}`).expect(200);
    expect(res.body).toMatchObject({ windowDays: 7, calls: 3, failed: 1, failureRate: 33.3, backupRate: 50, avgMs: 3000 });
    expect(res.body.byService).toEqual(
      expect.arrayContaining([
        { service: "recipes", calls: 2, failed: 0, avgMs: 3000 },
        { service: "receipt", calls: 1, failed: 1, avgMs: null },
        { service: "shelfLife", calls: 0, failed: 0, avgMs: null },
      ])
    );
    expect(res.body.byModel).toEqual(
      expect.arrayContaining([
        { label: "gpt-oss-120b · Groq", count: 1 },
        { label: "g1 · Google Gemini", count: 1 },
      ])
    );
    expect(res.body.daily).toHaveLength(7);
    expect(Array.isArray(res.body.cooldowns)).toBe(true);
    expect(Array.isArray(res.body.dailyQuotas)).toBe(true);
  });

  it("son sunucu hatalarını yeniden eskiye listeler", async () => {
    const { token } = await loginAsAdmin();
    await ServerErrorLog.create({ method: "GET", path: "/api/eski", status: 500 });
    await ServerErrorLog.create({ method: "POST", path: "/api/yeni", status: 503 });

    const res = await request(app).get("/api/admin/errors").set("Authorization", `Bearer ${token}`).expect(200);
    expect(res.body.errors.map((e) => e.path)).toEqual(["/api/yeni", "/api/eski"]);
    expect(res.body.errors[0]).not.toHaveProperty("_id");
  });

  it("kaydedilen yolda sorgu dizesi ve kimlik numaraları yer almaz", () => {
    expect(sanitizePath("/api/products/665f1a2b3c4d5e6f7a8b9c0d?token=abc")).toBe("/api/products/:id");
    expect(sanitizePath("/api/auth/verify/" + "a".repeat(40))).toBe("/api/auth/verify/:token");
  });
});

const auth = (token) => ({ Authorization: `Bearer ${token}` });

describe("acil durum anahtarları ve duyuru", () => {
  it("normal kullanıcı ayarları göremez ve değiştiremez", async () => {
    const { token } = await login("u@example.com");
    await request(app).get("/api/admin/settings").set(auth(token)).expect(403);
    await request(app).put("/api/admin/settings").set(auth(token)).send({ aiEnabled: false }).expect(403);
  });

  it("AI kapatılınca tarif önerisi 503 döner, açılınca engel kalkar", async () => {
    const admin = await loginAsAdmin();
    const user = await login("u@example.com");

    const initial = await request(app).get("/api/admin/settings").set(auth(admin.token)).expect(200);
    expect(initial.body.aiEnabled).toBe(true);

    await request(app).put("/api/admin/settings").set(auth(admin.token)).send({ aiEnabled: false }).expect(200);
    const blocked = await request(app).get("/api/recipes/suggest").set(auth(user.token)).expect(503);
    expect(blocked.body.code).toBe("AI_DISABLED");
    // Bilerek verilen 503, panelin sunucu hataları listesine düşmez.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await ServerErrorLog.countDocuments()).toBe(0);

    await request(app).put("/api/admin/settings").set(auth(admin.token)).send({ aiEnabled: true }).expect(200);
    const res = await request(app).get("/api/recipes/suggest").set(auth(user.token));
    expect(res.body.code).not.toBe("AI_DISABLED");
  });

  it("yayındaki duyuru giriş yapmış kullanıcılara döner, kapatılınca null olur", async () => {
    const admin = await loginAsAdmin();
    const user = await login("u@example.com");

    let res = await request(app).get("/api/announcement").set(auth(user.token)).expect(200);
    expect(res.body.announcement).toBeNull();

    await request(app)
      .put("/api/admin/settings")
      .set(auth(admin.token))
      .send({ announcement: { text: "  Bu akşam bakım var.  ", tone: "warning", active: true } })
      .expect(200);
    res = await request(app).get("/api/announcement").set(auth(user.token)).expect(200);
    expect(res.body.announcement).toMatchObject({ text: "Bu akşam bakım var.", tone: "warning" });

    await request(app)
      .put("/api/admin/settings")
      .set(auth(admin.token))
      .send({ announcement: { text: "Bu akşam bakım var.", tone: "warning", active: false } })
      .expect(200);
    res = await request(app).get("/api/announcement").set(auth(user.token)).expect(200);
    expect(res.body.announcement).toBeNull();
  });

  it("geçersiz duyuruları reddeder", async () => {
    const admin = await loginAsAdmin();
    await request(app)
      .put("/api/admin/settings")
      .set(auth(admin.token))
      .send({ announcement: { text: "", active: true } })
      .expect(400);
    await request(app)
      .put("/api/admin/settings")
      .set(auth(admin.token))
      .send({ announcement: { text: "a".repeat(281), active: true } })
      .expect(400);
    await request(app).put("/api/admin/settings").set(auth(admin.token)).send({ aiEnabled: "hayır" }).expect(400);
  });
});

describe("hesap işlemleri", () => {
  it("hesapları e-posta, ürün sayısı ve durumla listeler; aramayla süzer", async () => {
    const admin = await loginAsAdmin();
    const user = await login("ayse@example.com");
    await login("mehmet@example.com", { verified: false });
    await Product.create({ userId: user.userId, name: "süt", quantity: 1, unit: "lt" });

    const res = await request(app).get("/api/admin/users").set(auth(admin.token)).expect(200);
    expect(res.body.total).toBe(3);
    const ayse = res.body.users.find((u) => u.email === "ayse@example.com");
    expect(ayse).toMatchObject({ productCount: 1, emailVerified: true, suspended: false, isSelf: false });
    expect(res.body.users.find((u) => u.email === "admin@example.com").isSelf).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");

    const filtered = await request(app).get("/api/admin/users?q=MEH").set(auth(admin.token)).expect(200);
    expect(filtered.body.users.map((u) => u.email)).toEqual(["mehmet@example.com"]);
  });

  it("askıya alınan hesabın açık oturumu kapanır ve giriş yapamaz; askı kalkınca döner", async () => {
    const admin = await loginAsAdmin();
    const user = await login("u@example.com");

    await request(app)
      .post(`/api/admin/users/${user.userId}/suspend`)
      .set(auth(admin.token))
      .send({ suspended: true })
      .expect(200);

    const me = await request(app).get("/api/auth/me").set(auth(user.token)).expect(401);
    expect(me.body.code).toBe("ACCOUNT_SUSPENDED");
    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "u@example.com", password: "password123" })
      .expect(403);
    expect(loginRes.body.code).toBe("ACCOUNT_SUSPENDED");

    await request(app)
      .post(`/api/admin/users/${user.userId}/suspend`)
      .set(auth(admin.token))
      .send({ suspended: false })
      .expect(200);
    await request(app).get("/api/auth/me").set(auth(user.token)).expect(200);
  });

  it("yönetici kendini ya da başka bir yöneticiyi askıya alamaz ve silemez", async () => {
    const admin = await loginAsAdmin();
    const other = await loginAsAdmin("admin2@example.com");

    await request(app)
      .post(`/api/admin/users/${admin.userId}/suspend`)
      .set(auth(admin.token))
      .send({ suspended: true })
      .expect(400);
    await request(app)
      .delete(`/api/admin/users/${other.userId}`)
      .set(auth(admin.token))
      .send({ confirmEmail: "admin2@example.com" })
      .expect(400);
  });

  it("doğrulanmamış hesaba doğrulama e-postasını yeniden gönderir", async () => {
    const admin = await loginAsAdmin();
    await login("yeni@example.com", { verified: false });
    const target = await User.findOne({ email: "yeni@example.com" });
    sendVerificationEmail.mockClear();

    await request(app)
      .post(`/api/admin/users/${target._id}/resend-verification`)
      .set(auth(admin.token))
      .expect(200);
    expect(sendVerificationEmail).toHaveBeenCalledWith("yeni@example.com", expect.any(String));

    await request(app)
      .post(`/api/admin/users/${admin.userId}/resend-verification`)
      .set(auth(admin.token))
      .expect(409);
  });

  it("silme, e-posta onayı eşleşince hesabı ve verilerini kaldırır", async () => {
    const admin = await loginAsAdmin();
    const user = await login("sil@example.com");
    await Product.create({ userId: user.userId, name: "süt", quantity: 1, unit: "lt" });

    await request(app)
      .delete(`/api/admin/users/${user.userId}`)
      .set(auth(admin.token))
      .send({ confirmEmail: "baska@example.com" })
      .expect(400);
    expect(await User.exists({ _id: user.userId })).toBeTruthy();

    await request(app)
      .delete(`/api/admin/users/${user.userId}`)
      .set(auth(admin.token))
      .send({ confirmEmail: "SIL@example.com" })
      .expect(200);
    expect(await User.exists({ _id: user.userId })).toBeNull();
    expect(await Product.countDocuments({ userId: user.userId })).toBe(0);
  });

  it("geçersiz kimlik 404 döner", async () => {
    const admin = await loginAsAdmin();
    await request(app)
      .post("/api/admin/users/bozuk-id/suspend")
      .set(auth(admin.token))
      .send({ suspended: true })
      .expect(404);
  });
});

describe("demo hesabı yenileme", () => {
  it("DEMO_ACCOUNT_EMAIL tanımlı değilse yenileme reddedilir", async () => {
    const admin = await loginAsAdmin();
    const res = await request(app).post("/api/admin/demo/refresh").set(auth(admin.token)).expect(400);
    expect(res.body.message).toContain("DEMO_ACCOUNT_EMAIL");
    const settings = await request(app).get("/api/admin/settings").set(auth(admin.token)).expect(200);
    expect(settings.body.demo.configured).toBe(false);
  });

  it("yalnızca demo hesabını yeniler, aynı günleri iki kez eklemez ve geri alınabilir", async () => {
    const admin = await loginAsAdmin();
    const demo = await login("demo@example.com");
    const bystander = await login("baskasi@example.com");
    process.env.DEMO_ACCOUNT_EMAIL = "Demo@Example.com";

    const expiredProduct = await Product.create({
      userId: demo.userId,
      name: "eski yoğurt",
      quantity: 1,
      unit: "kg",
      effectiveExpireDate: new Date(Date.now() - 2 * DAY_MS),
    });
    await Product.create({ userId: bystander.userId, name: "bayat ekmek", quantity: 1, unit: "adet",
      effectiveExpireDate: new Date(Date.now() - 2 * DAY_MS) });

    const first = await request(app).post("/api/admin/demo/refresh").set(auth(admin.token)).expect(200);
    expect(first.body.lastRefresh.summary.deletedProducts).toBe(1);
    expect(first.body.lastRefresh.summary.insertedProducts).toBeGreaterThan(30);
    expect(first.body.lastRefresh.summary.insertedLogs).toBeGreaterThan(60);
    expect(await Product.exists({ _id: expiredProduct._id })).toBeNull();
    expect(await Product.countDocuments({ userId: bystander.userId })).toBe(1);
    // Geçmiş gerçekten geçmişe yayılmış olmalı (veritabanı createdAt'i ezmemeli).
    const oldestLog = await ConsumptionLog.findOne({ userId: demo.userId }).sort({ createdAt: 1 });
    expect(Date.now() - oldestLog.createdAt.getTime()).toBeGreaterThan(50 * DAY_MS);
    const newProduct = await Product.findOne({ userId: demo.userId, name: "süt" });
    expect(Date.now() - newProduct.createdAt.getTime()).toBeGreaterThan(DAY_MS / 2);

    const logsAfterFirst = await ConsumptionLog.countDocuments({ userId: demo.userId });
    const productsAfterFirst = await Product.countDocuments({ userId: demo.userId });
    const second = await request(app).post("/api/admin/demo/refresh").set(auth(admin.token)).expect(200);
    expect(second.body.lastRefresh.summary.insertedProducts).toBe(0);
    expect(await ConsumptionLog.countDocuments({ userId: demo.userId })).toBeLessThan(logsAfterFirst + 10);

    await request(app).post("/api/admin/demo/undo").set(auth(admin.token)).expect(200);
    expect(await ConsumptionLog.countDocuments({ userId: demo.userId })).toBe(logsAfterFirst);
    expect(await Product.countDocuments({ userId: demo.userId })).toBe(productsAfterFirst);
    await request(app).post("/api/admin/demo/undo").set(auth(admin.token)).expect(409);

    const settings = await request(app).get("/api/admin/settings").set(auth(admin.token)).expect(200);
    expect(settings.body.demo).toMatchObject({ configured: true, accountFound: true });
    expect(settings.body.demo.lastRefresh.undoneAt).not.toBeNull();
  });

  it("geri alma, silinen tarihi geçmiş ürünleri geri getirir", async () => {
    const admin = await loginAsAdmin();
    const demo = await login("demo@example.com");
    process.env.DEMO_ACCOUNT_EMAIL = "demo@example.com";
    const expiredProduct = await Product.create({
      userId: demo.userId,
      name: "eski yoğurt",
      quantity: 1,
      unit: "kg",
      effectiveExpireDate: new Date(Date.now() - 2 * DAY_MS),
    });

    await request(app).post("/api/admin/demo/refresh").set(auth(admin.token)).expect(200);
    await request(app).post("/api/admin/demo/undo").set(auth(admin.token)).expect(200);

    expect(await Product.countDocuments({ userId: demo.userId })).toBe(1);
    expect(await Product.exists({ _id: expiredProduct._id })).toBeTruthy();
    expect(await ConsumptionLog.countDocuments({ userId: demo.userId })).toBe(0);
  });
});

describe("yönetici işlem geçmişi", () => {
  const auth = (token) => ({ Authorization: `Bearer ${token}` });

  async function listActions(token) {
    const res = await request(app).get("/api/admin/actions").set(auth(token)).expect(200);
    return res.body.actions;
  }

  it("normal kullanıcı işlem geçmişini göremez", async () => {
    const { token } = await login("a@example.com");
    await request(app).get("/api/admin/actions").set(auth(token)).expect(403);
  });

  it("AI anahtarı ve duyuru değişikliklerini kimin yaptığıyla kaydeder", async () => {
    const { token } = await loginAsAdmin();
    await request(app).put("/api/admin/settings").set(auth(token)).send({ aiEnabled: false }).expect(200);
    // Aynı değeri tekrar göndermek yeni kayıt açmaz.
    await request(app).put("/api/admin/settings").set(auth(token)).send({ aiEnabled: false }).expect(200);
    await request(app).put("/api/admin/settings").set(auth(token)).send({ aiEnabled: true }).expect(200);
    await request(app)
      .put("/api/admin/settings")
      .set(auth(token))
      .send({ announcement: { text: "Bakım var.", tone: "warning", active: true } })
      .expect(200);
    await request(app)
      .put("/api/admin/settings")
      .set(auth(token))
      .send({ announcement: { text: "Bakım var.", tone: "warning", active: false } })
      .expect(200);

    const actions = await listActions(token);
    expect(actions.map((a) => a.action)).toEqual([
      "announcement_unpublish",
      "announcement_publish",
      "ai_on",
      "ai_off",
    ]);
    expect(actions.every((a) => a.adminEmail === "admin@example.com")).toBe(true);
    expect(actions[1].details).toEqual({ text: "Bakım var.", tone: "warning" });
  });

  it("hesap işlemlerinde hedefin e-postasını maskeli kaydeder", async () => {
    const { token } = await loginAsAdmin();
    const { userId } = await login("kullanici@example.com");
    await login("dogrulanmamis@example.com", { verified: false });
    const pending = await User.findOne({ email: "dogrulanmamis@example.com" }).lean();

    await request(app).post(`/api/admin/users/${userId}/suspend`).set(auth(token)).send({ suspended: true }).expect(200);
    await request(app).post(`/api/admin/users/${userId}/suspend`).set(auth(token)).send({ suspended: false }).expect(200);
    await request(app).post(`/api/admin/users/${pending._id}/resend-verification`).set(auth(token)).expect(200);
    await request(app)
      .delete(`/api/admin/users/${userId}`)
      .set(auth(token))
      .send({ confirmEmail: "kullanici@example.com" })
      .expect(200);

    const actions = await listActions(token);
    expect(actions.map((a) => [a.action, a.targetEmail])).toEqual([
      ["user_delete", "ku***@example.com"],
      ["user_resend_verification", "do***@example.com"],
      ["user_unsuspend", "ku***@example.com"],
      ["user_suspend", "ku***@example.com"],
    ]);
    // Silinen hesabın tam adresi geçmişte kalmaz.
    expect(JSON.stringify(actions)).not.toContain("kullanici@example.com");
  });

  it("reddedilen işlemler kaydedilmez", async () => {
    const { token, userId } = await loginAsAdmin();
    await request(app).post(`/api/admin/users/${userId}/suspend`).set(auth(token)).send({ suspended: true }).expect(400);
    await request(app)
      .put("/api/admin/settings")
      .set(auth(token))
      .send({ announcement: { text: "", tone: "info", active: true } })
      .expect(400);
    expect(await AdminActionLog.countDocuments()).toBe(0);
  });

  it("demo yenileme ve geri almayı özetiyle kaydeder", async () => {
    const { token } = await loginAsAdmin();
    await login("demo@example.com");
    process.env.DEMO_ACCOUNT_EMAIL = "demo@example.com";

    await request(app).post("/api/admin/demo/refresh").set(auth(token)).expect(200);
    await request(app).post("/api/admin/demo/undo").set(auth(token)).expect(200);

    const actions = await listActions(token);
    expect(actions.map((a) => a.action)).toEqual(["demo_undo", "demo_refresh"]);
    expect(actions[1].details).toMatchObject({ deletedProducts: 0 });
    expect(actions[1].details.insertedProducts).toBeGreaterThan(0);
  });

  it("e-postaları maskeler", () => {
    expect(maskEmail("test@ornek.com")).toBe("te***@ornek.com");
    expect(maskEmail("ab@ornek.com")).toBe("a***@ornek.com");
    expect(maskEmail("bozuk")).toBe("");
  });
});

describe("sunucu hatası kaydı", () => {
  function makeApp() {
    const mini = express();
    mini.use(trackServerErrors);
    mini.get("/beklenen", (req, res) => {
      res.locals.expectedStatus = 503;
      res.status(503).json({ message: "Bakımda." });
    });
    mini.get("/bozuk", (req, res) => res.status(500).json({ message: "Hata." }));
    return mini;
  }

  it("bilerek verilen 5xx yanıtını kaydetmez, beklenmeyeni kaydeder", async () => {
    const mini = makeApp();
    await request(mini).get("/beklenen").expect(503);
    await request(mini).get("/bozuk").expect(500);
    await new Promise((resolve) => setTimeout(resolve, 100));

    const logs = await ServerErrorLog.find().lean();
    expect(logs.map((log) => [log.path, log.status])).toEqual([["/bozuk", 500]]);
  });
});
