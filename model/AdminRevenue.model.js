const mongoose = require("mongoose");

const adminRevenueSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "userId",
      required: true,
    },
    reference: { type: String, required: true, unique: true },
    taxInKobo: { type: Number, required: true, default: 0 },
    taxRefundedInKobo: { type: Number, default: 0 },
    shippingInKobo: { type: Number, required: true, default: 0 },
    shippingRefundedInKobo: { type: Number, default: 0 },
    refundRefs: { type: [String], default: [] },
    earnedAt: { type: Date, required: true, default: Date.now, index: true },
  },
  { timestamps: true },
);

module.exports = mongoose.model("AdminRevenue", adminRevenueSchema);
