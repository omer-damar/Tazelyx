const User = require("../models/User");
const Product = require("../models/Product");
const ConsumptionLog = require("../models/ConsumptionLog");
const UploadedReceipt = require("../models/UploadedReceipt");
const ShoppingList = require("../models/ShoppingList");
const SavedRecipe = require("../models/SavedRecipe");

// Hesabı TÜM verisiyle birlikte kalıcı olarak siler; "yetim" (sahipsiz
// userId'li) kayıt bırakmaz. Kullanıcının kendi "Hesabımı sil" isteği ve
// yönetim panelindeki silme aynı fonksiyonu kullanır. Silinen kullanıcıyı
// (yoksa null) döner.
async function deleteUserWithData(userId) {
  await Promise.all([
    Product.deleteMany({ userId }),
    ConsumptionLog.deleteMany({ userId }),
    UploadedReceipt.deleteMany({ userId }),
    ShoppingList.deleteMany({ userId }),
    SavedRecipe.deleteMany({ userId }),
  ]);
  return User.findByIdAndDelete(userId);
}

module.exports = { deleteUserWithData };
