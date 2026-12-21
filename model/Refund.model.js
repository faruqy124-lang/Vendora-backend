const mongoose = require("mongoose");

const refundSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true },
    orderItem: { type: mongoose.Schema.Types.ObjectId, required: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
    productSnapshot: {
      name: String,
      sku: String,
      image: String,
      price: Number,
      quantity: Number,
    },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "userId", required: true },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: "userId", required: true },
    transactionReference: { type: String, required: true },
    refundReference: { type: String, required: true, unique: true },
    paystackRefundId: String,
    amountInKobo: { type: Number, required: true },
    status: {
      type: String,
      enum: ["pending", "processing", "needs-attention", "processed", "failed"],
      default: "pending",
    },
    reason: { type: String, default: "Product deleted by vendor" },
    failureMessage: String,
    completedAt: Date,
  },
  { timestamps: true },
);

refundSchema.index({ order: 1, orderItem: 1 }, { unique: true });
refundSchema.index({ customer: 1, createdAt: -1 });

module.exports = mongoose.model("Refund", refundSchema);
