// Sunucu internete (buluta) açılırken eklenen korumalar: güvenlik başlıkları,
// e-posta sayfalarındaki satır içi betiğin nonce ile izinlenmesi, vekil
// sunucu arkasında gerçek IP'nin okunması ve kullanıcı başına istek sınırı.
// app.js'i yüklemek AI istemcilerini de kuruyor; gerçek çağrı yapılmaz ama
// kurulum için bir anahtar tanımlı olmalı (bkz. tests/integration/ownership.test.js).
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || "test-dummy-key";

const express = require("express");
const request = require("supertest");

function loadApp(env = {}) {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  let app;
  jest.isolateModules(() => {
    app = require("../app");
  });
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return app;
}

describe("güvenlik başlıkları", () => {
  const app = loadApp();

  it("API yanıtlarında temel güvenlik başlıklarını gönderir", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toBeDefined();
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("e-posta sayfasındaki betik, CSP'deki nonce ile aynı nonce'u taşır", async () => {
    const res = await request(app).get("/api/auth/reset-password");
    expect(res.status).toBe(200);

    const csp = res.headers["content-security-policy"];
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    expect(res.text).toContain(`<script nonce="${nonce}">`);
    // Satır içi betiğe genel izin verilmemeli; yalnızca bu nonce geçerli.
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    // Yerelde (HTTP) sayfanın kendi istekleri https'e çevrilmemeli.
    expect(csp).not.toContain("upgrade-insecure-requests");
  });

  it("her istekte farklı nonce üretir", async () => {
    const a = await request(app).get("/api/auth/reset-password");
    const b = await request(app).get("/api/auth/reset-password");
    const nonceOf = (r) => /'nonce-([^']+)'/.exec(r.headers["content-security-policy"])[1];
    expect(nonceOf(a)).not.toBe(nonceOf(b));
  });

  it("logo başka sitelerden (e-posta istemcileri) gösterilebilir", async () => {
    const res = await request(app).get("/assets/tazelyx-logo.png");
    expect(res.status).toBe(200);
    expect(res.headers["cross-origin-resource-policy"]).toBe("cross-origin");
  });
});

describe("vekil sunucu ayarı (TRUST_PROXY)", () => {
  it("tanımlı değilse vekile güvenmez", () => {
    expect(loadApp({}).get("trust proxy")).toBeFalsy();
  });

  it("TRUST_PROXY=1 ise önündeki tek vekile güvenir", () => {
    expect(loadApp({ TRUST_PROXY: "1" }).get("trust proxy")).toBe(1);
  });
});

describe("kullanıcı başına istek sınırı", () => {
  const { userRateLimit } = require("../middleware/userRateLimit");
  let savedNodeEnv;

  beforeEach(() => {
    // Sınırlayıcı test ortamında kapalı; burada davranışını sınamak için açıyoruz.
    savedNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
  });

  afterEach(() => {
    process.env.NODE_ENV = savedNodeEnv;
  });

  function makeApp() {
    const app = express();
    app.use((req, res, next) => {
      req.userId = req.get("x-test-user");
      next();
    });
    app.get("/ai", userRateLimit({ windowMs: 60 * 1000, max: 2, message: "Çok fazla istek." }), (req, res) =>
      res.json({ ok: true })
    );
    return app;
  }

  it("sınır aşılınca 429 ve Türkçe mesaj döner", async () => {
    const app = makeApp();
    await request(app).get("/ai").set("x-test-user", "u1").expect(200);
    await request(app).get("/ai").set("x-test-user", "u1").expect(200);
    const res = await request(app).get("/ai").set("x-test-user", "u1");
    expect(res.status).toBe(429);
    expect(res.body.message).toBe("Çok fazla istek.");
  });

  it("sınır her kullanıcı için ayrı sayılır (aynı IP'den gelseler de)", async () => {
    const app = makeApp();
    await request(app).get("/ai").set("x-test-user", "u1").expect(200);
    await request(app).get("/ai").set("x-test-user", "u1").expect(200);
    await request(app).get("/ai").set("x-test-user", "u2").expect(200);
  });
});
