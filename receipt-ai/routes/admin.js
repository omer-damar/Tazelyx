const express = require("express");
const { computeAdminOverview, computeAiUsage, listRecentErrors } = require("../services/adminStats");
const mongoose = require("mongoose");
const User = require("../models/User");
const Product = require("../models/Product");
const { safeErrorDetail } = require("../utils/errorResponse");
const { getAppSettings, updateAppSettings } = require("../services/appSettings");
const { refreshDemoAccount, undoLastDemoRefresh, getDemoStatus } = require("../services/demoAccount");
const { deleteUserWithData } = require("../services/accountDeletion");
const { generateUrlToken } = require("../services/auth");
const { sendVerificationEmail } = require("../services/email");
const { recordAdminAction, listRecentAdminActions } = require("../services/adminActions");
const config = require("../config");

// Yönetim paneli uç noktaları. app.js'te requireAuth + requireAdmin arkasında
// bağlanıyor; buradaki hiçbir handler kendi başına yetki kontrolü yapmaz.
const router = express.Router();

router.get("/overview", async (req, res) => {
  try {
    res.json(await computeAdminOverview());
  } catch (error) {
    res.status(500).json({
      message: "Yönetim özeti hazırlanamadı.",
      error: safeErrorDetail(error),
    });
  }
});

router.get("/ai-usage", async (req, res) => {
  try {
    res.json(await computeAiUsage());
  } catch (error) {
    res.status(500).json({
      message: "AI kullanım özeti hazırlanamadı.",
      error: safeErrorDetail(error),
    });
  }
});

router.get("/errors", async (req, res) => {
  try {
    res.json({ errors: await listRecentErrors() });
  } catch (error) {
    res.status(500).json({
      message: "Hata kayıtları alınamadı.",
      error: safeErrorDetail(error),
    });
  }
});

router.get("/actions", async (req, res) => {
  try {
    res.json({ actions: await listRecentAdminActions() });
  } catch (error) {
    res.status(500).json({
      message: "İşlem geçmişi alınamadı.",
      error: safeErrorDetail(error),
    });
  }
});

// Hata gövdesi: bilinen durumlar (400/404/409) kendi mesajıyla, gerisi 500.
function sendError(res, error, fallbackMessage) {
  if (error.status && error.status < 500) {
    return res.status(error.status).json({ message: error.message });
  }
  return res.status(500).json({ message: fallbackMessage, error: safeErrorDetail(error) });
}

// ---- Acil durum anahtarları ve duyuru ----

router.get("/settings", async (req, res) => {
  try {
    const [settings, demo] = await Promise.all([getAppSettings(), getDemoStatus()]);
    res.json({ ...settings, demo });
  } catch (error) {
    sendError(res, error, "Ayarlar alınamadı.");
  }
});

router.put("/settings", async (req, res) => {
  try {
    const { aiEnabled, announcement } = req.body || {};
    const before = await getAppSettings();
    const after = await updateAppSettings({ aiEnabled, announcement });
    // Yalnızca gerçekten değişeni kaydet: aynı ayarı tekrar göndermek
    // geçmişi kalabalıklaştırmasın.
    if (aiEnabled !== undefined && after.aiEnabled !== before.aiEnabled) {
      await recordAdminAction(req, after.aiEnabled ? "ai_on" : "ai_off");
    }
    if (announcement !== undefined) {
      if (after.announcement.active) {
        await recordAdminAction(req, "announcement_publish", {
          details: { text: after.announcement.text, tone: after.announcement.tone },
        });
      } else if (before.announcement?.active) {
        await recordAdminAction(req, "announcement_unpublish");
      }
    }
    res.json(after);
  } catch (error) {
    sendError(res, error, "Ayarlar kaydedilemedi.");
  }
});

// ---- Demo hesabı ----

router.post("/demo/refresh", async (req, res) => {
  try {
    const lastRefresh = await refreshDemoAccount();
    await recordAdminAction(req, "demo_refresh", { details: lastRefresh.summary });
    res.json({ lastRefresh });
  } catch (error) {
    sendError(res, error, "Demo hesabı yenilenemedi.");
  }
});

router.post("/demo/undo", async (req, res) => {
  try {
    const lastRefresh = await undoLastDemoRefresh();
    await recordAdminAction(req, "demo_undo");
    res.json({ lastRefresh });
  } catch (error) {
    sendError(res, error, "Demo yenilemesi geri alınamadı.");
  }
});

// ---- Hesaplar ----

const USER_LIST_LIMIT = 200;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

router.get("/users", async (req, res) => {
  try {
    const query = String(req.query.q || "").trim().toLowerCase();
    const filter = query ? { email: { $regex: escapeRegExp(query) } } : {};
    const [users, total] = await Promise.all([
      User.find(filter)
        .sort({ createdAt: -1 })
        .limit(USER_LIST_LIMIT)
        .select("email name emailVerified suspended role createdAt")
        .lean(),
      User.countDocuments(filter),
    ]);
    const counts = await Product.aggregate([
      { $match: { userId: { $in: users.map((u) => u._id) } } },
      { $group: { _id: "$userId", count: { $sum: 1 } } },
    ]);
    const countByUser = new Map(counts.map((c) => [String(c._id), c.count]));
    res.json({
      total,
      users: users.map((u) => ({
        id: String(u._id),
        email: u.email,
        name: u.name || "",
        emailVerified: Boolean(u.emailVerified),
        suspended: Boolean(u.suspended),
        role: u.role || "user",
        createdAt: u.createdAt,
        productCount: countByUser.get(String(u._id)) || 0,
        isSelf: String(u._id) === String(req.userId),
      })),
    });
  } catch (error) {
    sendError(res, error, "Hesaplar listelenemedi.");
  }
});

// Hedef hesabı bulur; kendine ve diğer yöneticilere yönelik askıya alma/
// silme işlemleri reddedilir (yanlışlıkla kendini kilitlememek için).
async function loadTarget(req, { protectAdmins }) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    const error = new Error("Hesap bulunamadı.");
    error.status = 404;
    throw error;
  }
  const user = await User.findById(req.params.id);
  if (!user) {
    const error = new Error("Hesap bulunamadı.");
    error.status = 404;
    throw error;
  }
  if (protectAdmins && (String(user._id) === String(req.userId) || user.role === "admin")) {
    const error = new Error("Yönetici hesapları bu panelden askıya alınamaz ya da silinemez.");
    error.status = 400;
    throw error;
  }
  return user;
}

router.post("/users/:id/suspend", async (req, res) => {
  try {
    const { suspended } = req.body || {};
    if (typeof suspended !== "boolean") {
      return res.status(400).json({ message: "suspended true ya da false olmalı." });
    }
    const user = await loadTarget(req, { protectAdmins: true });
    user.suspended = suspended;
    await user.save();
    await recordAdminAction(req, suspended ? "user_suspend" : "user_unsuspend", { targetEmail: user.email });
    res.json({
      message: suspended ? "Hesap askıya alındı." : "Hesabın askısı kaldırıldı.",
      suspended,
    });
  } catch (error) {
    sendError(res, error, "Hesap güncellenemedi.");
  }
});

router.post("/users/:id/resend-verification", async (req, res) => {
  try {
    const user = await loadTarget(req, { protectAdmins: false });
    if (user.emailVerified) {
      return res.status(409).json({ message: "Bu hesabın e-postası zaten doğrulanmış." });
    }
    const { rawToken, hashedToken } = generateUrlToken();
    user.emailVerificationToken = hashedToken;
    user.emailVerificationExpires = new Date(Date.now() + config.EMAIL_TOKEN_EXPIRES_MS);
    await user.save();
    await sendVerificationEmail(user.email, rawToken);
    await recordAdminAction(req, "user_resend_verification", { targetEmail: user.email });
    res.json({ message: "Doğrulama e-postası yeniden gönderildi." });
  } catch (error) {
    sendError(res, error, "Doğrulama e-postası gönderilemedi.");
  }
});

// Kalıcı silme: yanlış hesabı silmemek için istemci hesabın e-postasını
// confirmEmail olarak tekrar göndermek zorunda.
router.delete("/users/:id", async (req, res) => {
  try {
    const user = await loadTarget(req, { protectAdmins: true });
    const confirmEmail = String(req.body?.confirmEmail || "").toLowerCase().trim();
    if (confirmEmail !== user.email) {
      return res.status(400).json({ message: "Onay için hesabın e-postası eşleşmiyor." });
    }
    await deleteUserWithData(user._id);
    await recordAdminAction(req, "user_delete", { targetEmail: user.email });
    res.json({ message: "Hesap ve tüm verileri kalıcı olarak silindi." });
  } catch (error) {
    sendError(res, error, "Hesap silinemedi.");
  }
});

module.exports = router;
