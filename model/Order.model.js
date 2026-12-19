const mongoose = require("mongoose");

const orderSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "userId", required: true },
    items: [
      {
        product: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
        vendor: { type: mongoose.Schema.Types.ObjectId, ref: "userId" },
        name: String,
        image: String,
        price: Number, // snapshot: the price at purchase time
        quantity: Number,
      },
    ],
    subtotal: Number,
    shipping: Number,
    tax: Number,
    total: Number,
    reference: { type: String, required: true, unique: true },
    paymentStatus: { type: String, enum: ["pending", "paid", "failed"], default: "pending" },
    status: {
      type: String,
      enum: ["pending_payment", "processing", "shipped", "out_for_delivery", "delivered", "cancelled"],
      default: "pending_payment",
    },
    statusHistory: [{ status: String, at: { type: Date, default: Date.now } }],
  },
  { timestamps: true },
);

module.exports = mongoose.model("Order", orderSchema);
