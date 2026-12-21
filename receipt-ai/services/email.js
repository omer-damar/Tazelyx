const path = require("path");
const nodemailer = require("nodemailer");
const config = require("../config");

// İki gönderim yolu var:
// - Yerelde: Gmail SMTP. Gerçek Gmail şifresi değil, Google hesabında
//   2 Adımlı Doğrulama açıkken üretilen bir "Uygulama Şifresi" ile çalışır.
// - Bulutta: Brevo'nun HTTPS API'si (BREVO_API_KEY tanımlıysa). Render gibi
//   ücretsiz bulut planları giden SMTP bağlantılarını engellediği için Gmail
//   SMTP orada çalışmaz; HTTPS ise her yerde açık.
const useBrevo = Boolean(config.BREVO_API_KEY);
const BREVO_SEND_URL = "https://api.brevo.com/v3/smtp/email";
const BREVO_TIMEOUT_MS = 10 * 1000;

const transporter = useBrevo
  ? null
  : nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: config.EMAIL_USER,
        pass: config.EMAIL_APP_PASSWORD,
      },
    });

const LOGO_PATH = path.join(__dirname, "..", "assets", "tazelyx-logo.png");
const LOGO_CID = "tazelyxlogo";

// NOT: Gönderen hesabının Google profil fotoğrafı e-posta istemcilerinde
// GÖRÜNMEZ (ör. Outlook/Hotmail bunu hiç okumaz, kendi baş harf ikonunu
// gösterir) — bu, istemciye özgü bir davranış, bizim kontrolümüzde değil.
// Marka görselinin her istemcide tutarlı görünmesi için logo SMTP'de
// e-postanın gövdesine gömülü bir resim (cid) olarak eklenir. Brevo API'si
// gömülü resmi desteklemediği için orada logo, sunucunun herkese açık
// /assets adresinden gösterilir (bulutta APP_BASE_URL herkese açık https).
const LOGO_ATTACHMENT = {
  filename: "tazelyx-logo.png",
  path: LOGO_PATH,
  cid: LOGO_CID,
};

const LOGO_SRC = useBrevo ? `${config.APP_BASE_URL}/assets/tazelyx-logo.png` : `cid:${LOGO_CID}`;
const LOGO_HEADER_HTML = `<img src="${LOGO_SRC}" alt="${config.EMAIL_SENDER_NAME}" style="height:40px;margin-bottom:16px;" />`;

async function sendViaBrevo({ to, subject, html }) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), BREVO_TIMEOUT_MS);
  try {
    const response = await fetch(BREVO_SEND_URL, {
      method: "POST",
      headers: {
        "api-key": config.BREVO_API_KEY,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: config.EMAIL_SENDER_NAME, email: config.EMAIL_FROM },
        to: [{ email: to }],
        subject,
        htmlContent: html,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      // Yanıt gövdesi hata ayıklamaya yardımcı olur; API anahtarını içermez.
      const detail = await response.text().catch(() => "");
      throw new Error(`Brevo e-posta gönderimi başarısız (${response.status}): ${detail.slice(0, 300)}`);
    }
  } finally {
    clearTimeout(timeoutId);
  }
}

async function sendMail({ to, subject, html }) {
  if (useBrevo) {
    await sendViaBrevo({ to, subject, html });
    return;
  }
  await transporter.sendMail({
    from: `"${config.EMAIL_SENDER_NAME}" <${config.EMAIL_USER}>`,
    to,
    subject,
    attachments: [LOGO_ATTACHMENT],
    html,
  });
}

// Bağlantı mailde çıplak adres olarak DEĞİL, düğme olarak gösterilir (ekran
// görüntüsünde / paylaşımda token görünmesin). Token adresin "#token=" parçasında
// (fragment) taşınır: sunucuya, erişim kayıtlarına ve Referer'a hiç gitmez;
// açılan sayfa onu okuyup adres çubuğundan siler (bkz. services/htmlPage.js).
const BUTTON_STYLE =
  "display:inline-block;background:#047857;color:#ffffff;padding:13px 26px;border-radius:12px;text-decoration:none;font-weight:600;font-family:Arial,Helvetica,sans-serif;font-size:15px;";

function actionButton(url, label) {
  return `<p style="margin:22px 0;"><a href="${url}" style="${BUTTON_STYLE}">${label}</a></p>`;
}

async function sendVerificationEmail(toEmail, token) {
  const verifyUrl = `${config.APP_BASE_URL}/api/auth/verify-email#token=${token}`;

  await sendMail({
    to: toEmail,
    subject: `${config.EMAIL_SENDER_NAME} - E-posta Adresini Onayla`,
    html: `
      ${LOGO_HEADER_HTML}
      <p>Merhaba,</p>
      <p>${config.EMAIL_SENDER_NAME} hesabını aktifleştirmek için aşağıdaki düğmeye tıkla:</p>
      ${actionButton(verifyUrl, "E-postamı onayla")}
      <p>Bu bağlantı 24 saat geçerlidir. Bu hesabı sen açmadıysan bu e-postayı yok sayabilirsin.</p>
    `,
  });
}

async function sendPasswordResetEmail(toEmail, token) {
  // Link "exp://" şemasına değil, backend'in http(s) uç noktasına işaret eder —
  // e-posta istemcileri (Outlook/Gmail/Mail) "exp://" gibi özel şemaları
  // linklemez. Açılan sayfa (GET /reset-password) tarayıcıda bir şifre formu
  // gösterir; telefonda uygulamayı tercih edenler için derin bağlantı da sunar.
  const resetUrl = `${config.APP_BASE_URL}/api/auth/reset-password#token=${token}`;

  await sendMail({
    to: toEmail,
    subject: `${config.EMAIL_SENDER_NAME} - Şifre Sıfırlama`,
    html: `
      ${LOGO_HEADER_HTML}
      <p>Merhaba,</p>
      <p>Şifreni sıfırlamak için aşağıdaki düğmeyi kullan:</p>
      ${actionButton(resetUrl, "Şifremi sıfırla")}
      <p>Bu bağlantı 1 saat geçerlidir. Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin.</p>
    `,
  });
}

module.exports = { sendVerificationEmail, sendPasswordResetEmail };
