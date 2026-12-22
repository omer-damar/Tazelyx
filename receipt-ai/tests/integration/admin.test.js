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
