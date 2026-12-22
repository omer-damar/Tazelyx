const express = require("express");
const { getAppSettings } = require("../services/appSettings");

// Uygulama içi duyuru: yönetici panelden yayınlar, giriş yapmış herkes
// Kiler ekranının üstünde görür. Yayında değilse announcement null döner.
const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const { announcement } = await getAppSettings();
    res.json({
      announcement: announcement.active && announcement.text
        ? { text: announcement.text, tone: announcement.tone, updatedAt: announcement.updatedAt }
        : null,
    });
  } catch {
    // Duyuru alınamazsa uygulama sessizce duyurusuz devam etsin.
    res.json({ announcement: null });
  }
});

module.exports = router;
