const mongoose = require("mongoose");

// Demo hesabı yenilemesinin geri alma kaydı: yenilemenin sildiği ürünler ve
// eklediği ürün/kayıt kimlikleri. Yalnızca en son yenileme tutulur.
const demoRefreshSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    deletedProducts: { type: [mongoose.Schema.Types.Mixed], default: [] },
    insertedProductIds: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    insertedLogIds: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    rescueCountBefore: { type: Number, default: 0 },
    summary: {
      deletedProducts: Number,
      insertedProducts: Number,
      insertedLogs: Number,
    },
    undoneAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

module.exports = mongoose.model("DemoRefresh", demoRefreshSchema);
