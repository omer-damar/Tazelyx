const mongoose = require("mongoose");
const AdminActionLog = require("../models/AdminActionLog");
const User = require("../models/User");

// "test@ornek.com" → "te***@ornek.com". Kısa yerel kısımda yalnızca ilk harf.
function maskEmail(email) {
  const [local = "", domain = ""] = String(email || "").split("@");
  if (!local || !domain) return "";
  const visible = local.length <= 3 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

// Yönetici işlemini kaydeder. Kayıt yazılamazsa asıl işlem geri alınmaz
// (hesap zaten askıya alındı / silindi); yalnızca sunucu günlüğüne uyarı düşer.
async function recordAdminAction(req, action, { targetEmail, details } = {}) {
  try {
    if (mongoose.connection.readyState !== 1) return;
    const admin = await User.findById(req.userId).select("email").lean();
    await AdminActionLog.create({
      action,
      adminId: req.userId,
      adminEmail: admin?.email || "bilinmiyor",
      targetEmail: targetEmail ? maskEmail(targetEmail) : undefined,
      details,
    });
  } catch (error) {
    console.warn(`Yönetici işlemi (${action}) kaydedilemedi:`, error.message);
  }
}

const RECENT_ACTION_LIMIT = 30;

async function listRecentAdminActions(limit = RECENT_ACTION_LIMIT) {
  const actions = await AdminActionLog.find()
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .select("action adminEmail targetEmail details createdAt")
    .lean();
  return actions.map(({ _id, ...rest }) => ({ id: String(_id), ...rest }));
}

module.exports = { maskEmail, recordAdminAction, listRecentAdminActions };
