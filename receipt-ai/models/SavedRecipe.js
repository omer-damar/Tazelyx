const mongoose = require("mongoose");

// Kullanıcının "❤️ Kaydet" ile sakladığı tarifler. Tarif yapay zekâ
// tarafından üretildiği ve tekrar üretilemeyeceği için olduğu gibi (başlık,
// malzemeler, adımlar, besin değerleri...) saklanır; kiler eşleştirmesi gibi
// o anki duruma bağlı alanlar saklanmaz.
const savedRecipeSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true },
    recipe: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { timestamps: true }
);

savedRecipeSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model("SavedRecipe", savedRecipeSchema);
