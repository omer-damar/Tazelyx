// Doğrulama ve şifre sıfırlama maillerinin biçimi: bağlantı çıplak adres olarak
// değil düğme olarak görünmeli ve token adresin "#token=" parçasında taşınmalı
// (sunucuya/erişim kayıtlarına/Referer'a gitmez).
const mockSendMail = jest.fn().mockResolvedValue(undefined);

jest.mock("nodemailer", () => ({
  createTransport: () => ({ sendMail: mockSendMail }),
}));

const { sendVerificationEmail, sendPasswordResetEmail } = require("../services/email");

const TOKEN = "a".repeat(64);

beforeEach(() => {
  mockSendMail.mockClear();
});

describe.each([
  ["verification", sendVerificationEmail, "/api/auth/verify-email", "E-postamı onayla"],
  ["password reset", sendPasswordResetEmail, "/api/auth/reset-password", "Şifremi sıfırla"],
])("%s email", (_name, send, path, buttonLabel) => {
  it("carries the token in the URL fragment, not the query string", async () => {
    await send("user@test.com", TOKEN);
    const { html } = mockSendMail.mock.calls[0][0];

    expect(html).toContain(`${path}#token=${TOKEN}`);
    expect(html).not.toContain(`?token=${TOKEN}`);
  });

  it("shows a button, not the raw link as visible text", async () => {
    await send("user@test.com", TOKEN);
    const { html } = mockSendMail.mock.calls[0][0];

    expect(html).toContain(`>${buttonLabel}</a>`);
    // Bağlantı yalnızca href içinde geçmeli; görünen metin olarak (>...</a>) çıplak adres olmamalı.
    expect(html).not.toMatch(/>\s*https?:\/\/[^<]*<\/a>/);
    expect(html.split(TOKEN).length - 1).toBe(1); // token mailde yalnızca bir kez (href'te)
  });
});

// Bulutta (BREVO_API_KEY tanımlıyken) e-postalar SMTP yerine Brevo'nun HTTPS
// API'siyle gönderilir. Gerçek ağ isteği yapılmaz; fetch taklit edilir.
describe("Brevo ile gönderim", () => {
  const ENV_KEYS = ["BREVO_API_KEY", "EMAIL_FROM", "APP_BASE_URL"];
  let savedEnv;
  let fetchMock;
  let email;

  beforeEach(() => {
    savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    process.env.BREVO_API_KEY = "test-brevo-key";
    process.env.EMAIL_FROM = "gonderen@example.test";
    process.env.APP_BASE_URL = "https://api.example.test";
    fetchMock = jest.fn().mockResolvedValue({ ok: true, text: async () => "" });
    global.fetch = fetchMock;
    jest.isolateModules(() => {
      email = require("../services/email");
    });
    mockSendMail.mockClear();
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    delete global.fetch;
  });

  it("SMTP yerine Brevo API'sine doğru gövdeyle istek atar", async () => {
    await email.sendVerificationEmail("user@test.com", TOKEN);

    expect(mockSendMail).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(options.headers["api-key"]).toBe("test-brevo-key");

    const body = JSON.parse(options.body);
    expect(body.sender.email).toBe("gonderen@example.test");
    expect(body.to).toEqual([{ email: "user@test.com" }]);
    expect(body.htmlContent).toContain(`/api/auth/verify-email#token=${TOKEN}`);
    // Gömülü resim (cid) Brevo'da çalışmadığı için logo herkese açık adresten gelir.
    expect(body.htmlContent).toContain("https://api.example.test/assets/tazelyx-logo.png");
    expect(body.htmlContent).not.toContain("cid:");
  });

  it("Brevo hata dönerse hatayı yukarı iletir", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401, text: async () => "unauthorized" });

    await expect(email.sendPasswordResetEmail("user@test.com", TOKEN)).rejects.toThrow(/401/);
  });
});
