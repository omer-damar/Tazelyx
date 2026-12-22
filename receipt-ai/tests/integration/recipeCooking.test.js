// "Bu tarifi yaptım" ve kayıtlı tarif uç noktalarını gerçek bir Express app +
// bellek içi MongoDB üzerinden doğrular (bkz. ownership.test.js kurulumu).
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
const SavedRecipe = require("../../models/SavedRecipe");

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

async function login(email) {
  await request(app).post("/api/auth/register").send({ email, password: "password123", name: "Test" }).expect(201);
  await User.updateOne({ email }, { emailVerified: true });
  const res = await request(app).post("/api/auth/login").send({ email, password: "password123" }).expect(200);
  return { token: res.body.token, userId: res.body.user.id };
}

function addProduct(userId, name, quantity, unit, daysLeft) {
  const expire = new Date(Date.now() + daysLeft * DAY_MS);
  return Product.create({
    userId,
    name,
    quantity,
    unit,
    estimatedShelfLifeDays: daysLeft,
    estimatedExpireDate: expire,
    effectiveExpireDate: expire,
  });
}

describe("POST /api/recipes/cooked/preview", () => {
  it("tarif malzemelerini kullanıcının kileriyle eşleştirir, hiçbir şeyi değiştirmez", async () => {
    const { token, userId } = await login("cook@test.com");
    await addProduct(userId, "Yumurta", 10, "adet", 5);
    await addProduct(userId, "Süt", 1, "lt", 2);

    const res = await request(app)
      .post("/api/recipes/cooked/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({ ingredients: ["2 adet yumurta", "1 su bardağı süt", "Tuz"] })
      .expect(200);

    expect(res.body.matches).toHaveLength(2);
    expect(res.body.matches.find((m) => m.name === "Yumurta").suggestedQuantity).toBe(2);
    expect(await Product.countDocuments({ userId })).toBe(2);
  });

  it("geçersiz gövdeyi 400 ile reddeder", async () => {
    const { token } = await login("bad@test.com");
    await request(app)
      .post("/api/recipes/cooked/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({ ingredients: "yumurta" })
      .expect(400);
  });
});

describe("POST /api/recipes/cooked", () => {
  it("kısmen kullanılanı azaltır, tamamı kullanılanı siler ve kurtarmayı sayar", async () => {
    const { token, userId } = await login("cook2@test.com");
    const eggs = await addProduct(userId, "Yumurta", 10, "adet", 20);
    const milk = await addProduct(userId, "Süt", 0.4, "lt", 1);

    const res = await request(app)
      .post("/api/recipes/cooked")
      .set("Authorization", `Bearer ${token}`)
      .send({
        items: [
          { productId: String(eggs._id), quantity: 3 },
          { productId: String(milk._id), quantity: 0.4 },
        ],
      })
      .expect(200);

    expect(res.body.reduced).toEqual([{ name: "Yumurta", remaining: 7, unit: "adet" }]);
    expect(res.body.finished).toEqual(["Süt"]);
    expect(res.body.rescued).toEqual(["Süt"]);

    expect((await Product.findById(eggs._id)).quantity).toBe(7);
    expect(await Product.findById(milk._id)).toBeNull();

    const logs = await ConsumptionLog.find({ userId }).sort({ productName: 1 });
    expect(logs.map((l) => [l.productName, l.reason, l.wasRescue])).toEqual([
      ["Süt", "consumed", true],
      ["Yumurta", "quantity_reduced", false],
    ]);
    expect((await User.findById(userId)).rescueCount).toBe(1);
  });

  it("başka kullanıcının ürününe dokunmaz", async () => {
    const owner = await login("owner@test.com");
    const attacker = await login("attacker@test.com");
    const product = await addProduct(owner.userId, "Peynir", 1, "kg", 10);

    const res = await request(app)
      .post("/api/recipes/cooked")
      .set("Authorization", `Bearer ${attacker.token}`)
      .send({ items: [{ productId: String(product._id), quantity: 1 }] })
      .expect(200);

    expect(res.body.finished).toEqual([]);
    expect((await Product.findById(product._id)).quantity).toBe(1);
  });

  it("geçersiz miktarı reddeder", async () => {
    const { token, userId } = await login("cook3@test.com");
    const product = await addProduct(userId, "Un", 1, "kg", 100);
    await request(app)
      .post("/api/recipes/cooked")
      .set("Authorization", `Bearer ${token}`)
      .send({ items: [{ productId: String(product._id), quantity: -1 }] })
      .expect(400);
    await request(app)
      .post("/api/recipes/cooked")
      .set("Authorization", `Bearer ${token}`)
      .send({ items: [] })
      .expect(400);
  });
});

describe("kayıtlı tarifler", () => {
  const recipe = {
    title: "Menemen",
    ingredients: ["2 yumurta", "1 domates"],
    steps: ["Domatesi pişir.", "Yumurtayı ekle."],
    nutrition: { calories: 250, protein: 14, carbs: 8, fat: 18 },
    unknownField: "saklanmamalı",
  };

  it("kaydeder, listeler, tekrar kaydı engeller ve siler", async () => {
    const { token } = await login("fav@test.com");
    const auth = { Authorization: `Bearer ${token}` };

    const created = await request(app).post("/api/recipes/saved").set(auth).send({ recipe }).expect(201);
    expect(created.body.item.recipe.unknownField).toBeUndefined();

    await request(app).post("/api/recipes/saved").set(auth).send({ recipe }).expect(200);

    const list = await request(app).get("/api/recipes/saved").set(auth).expect(200);
    expect(list.body.count).toBe(1);
    expect(list.body.items[0].recipe.nutrition.calories).toBe(250);

    await request(app).delete(`/api/recipes/saved/${created.body.item._id}`).set(auth).expect(200);
    expect(await SavedRecipe.countDocuments()).toBe(0);
  });

  it("başka kullanıcının kaydını silemez", async () => {
    const owner = await login("favowner@test.com");
    const other = await login("favother@test.com");
    const created = await request(app)
      .post("/api/recipes/saved")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ recipe })
      .expect(201);

    await request(app)
      .delete(`/api/recipes/saved/${created.body.item._id}`)
      .set("Authorization", `Bearer ${other.token}`)
      .expect(404);
    expect(await SavedRecipe.countDocuments()).toBe(1);
  });

  it("bozuk tarifi reddeder", async () => {
    const { token } = await login("favbad@test.com");
    await request(app)
      .post("/api/recipes/saved")
      .set("Authorization", `Bearer ${token}`)
      .send({ recipe: { title: "X", ingredients: "yok", steps: [] } })
      .expect(400);
  });

  it("hesap silinince kayıtlı tarifler de silinir", async () => {
    const { token } = await login("favdel@test.com");
    await request(app).post("/api/recipes/saved").set("Authorization", `Bearer ${token}`).send({ recipe }).expect(201);
    await request(app).delete("/api/auth/account").set("Authorization", `Bearer ${token}`).expect(200);
    expect(await SavedRecipe.countDocuments()).toBe(0);
  });
});
