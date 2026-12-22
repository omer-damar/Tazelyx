const express = require("express");
const { computeAdminOverview, computeAiUsage, listRecentErrors } = require("../services/adminStats");
const { safeErrorDetail } = require("../utils/errorResponse");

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

module.exports = router;
