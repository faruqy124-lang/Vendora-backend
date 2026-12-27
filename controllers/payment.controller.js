require("dotenv").config();
const fetch = require("node-fetch");
const Cart = require("../model/Cart.model");
const Payment = require("../model/payment.model"); // match your real filename
const Order = require("../model/Order.model"); // match your real filename
const Product = require("../model/Product.model"); // match your real filename
const { recordOrderRevenue } = require("./adminRevenue.controllers");

const secretKey = process.env.PAYSTACK_SECRET_KEY;

const SHIPPING = 500;
const TAX = 500;

// Ask Paystack to refund a successful transaction in full.
// Never throws: returns { ok, data } so the caller can record the outcome.
const requestRefund = async (reference) => {
  try {
    const res = await fetch("https://api.paystack.co/refund", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ transaction: reference }),
    });
    const data = await res.json();
    return { ok: Boolean(data.status), data };
  } catch (err) {
    console.error("Refund request error:", err);
    return { ok: false, data: null };
  }
};

// GET /payment/verify/:reference
const CheckoutVef = async (req, res) => {
  try {
    const { reference } = req.params;

    const response = await fetch(
      `https://api.paystack.co/transaction/verify/${reference}`,
      { headers: { Authorization: `Bearer ${secretKey}` } },
    );
    const result = await response.json();

    if (!result.status || result.data.status !== "success") {
      return res
        .status(400)
        .json({ ok: false, message: "Payment not successful" });
    }

    const payment = await Payment.findOne({ reference });
    if (!payment) {
      return res
        .status(404)
        .json({ ok: false, message: "Payment record not found" });
    }

    if (result.data.amount !== payment.amountInKobo) {
      return res.status(400).json({ ok: false, message: "Amount mismatch" });
    }

    // Atomically flip pending -> paid so a double call can't fulfil twice
    const updated = await Payment.findOneAndUpdate(
      { reference, status: "pending" },
      { $set: { status: "paid" } },
      { new: true },
    );

    if (!updated) {
      // Already processed earlier (fulfilled, or cancelled/refunded)
      const existing = await Order.findOne({ reference });
      return res.json({
        ok: existing ? existing.status !== "cancelled" : false,
        message: "Already processed",
        order: existing,
      });
    }

    const order = await Order.findOne({ reference });
    if (!order) {
      // Money was taken but we have no order: refund it
      const refund = await requestRefund(reference);
      await Payment.updateOne(
        { reference },
        { $set: { status: refund.ok ? "refund_pending" : "refund_failed" } },
      );
      return res
        .status(404)
        .json({ ok: false, message: "Order record not found" });
    }

    // Try to reserve stock for every item (atomic per product, never negative)
    const results = await Promise.all(
      order.items.map((i) =>
        Product.updateOne(
          {
            _id: i.product,
            status: "published",
            deletedAt: null,
            stock: { $gte: i.quantity },
          },
          { $inc: { stock: -i.quantity } },
        ),
      ),
    );

    const failedItems = order.items.filter(
      (_, idx) => results[idx].modifiedCount !== 1,
    );

    if (failedItems.length > 0) {
      // Put back stock for the items that DID get reserved
      await Promise.all(
        order.items
          .filter((_, idx) => results[idx].modifiedCount === 1)
          .map((i) =>
            Product.updateOne(
              { _id: i.product },
              { $inc: { stock: i.quantity } },
            ),
          ),
      );

      // Full refund through Paystack
      const refund = await requestRefund(reference);
      const newStatus = refund.ok ? "refund_pending" : "refund_failed";

      order.status = "cancelled";
      order.paymentStatus = newStatus;
      order.statusHistory.push({ status: "cancelled" });
      await order.save();

      await Payment.updateOne({ reference }, { $set: { status: newStatus } });

      // Remove the dead items from the cart, keep the rest
      const failedIds = failedItems.map((i) => i.product);
      await Cart.findOneAndUpdate(
        { customer: payment.customer },
        { $pull: { items: { product: { $in: failedIds } } } },
      );

      return res.status(409).json({
        ok: false,
        message: refund.ok
          ? "Some items just became unavailable. Your payment is being refunded."
          : "Some items just became unavailable. We could not start your refund automatically; please contact support with your reference.",
        reference,
        unavailable: failedItems.map((i) => i.name),
      });
    }

    // All stock reserved: move the order to processing
    order.paymentStatus = "paid";
    order.status = "processing";
    order.statusHistory.push({ status: "processing" });
    await order.save();
    await recordOrderRevenue(order);

    // Clear the cart
    await Cart.findOneAndUpdate(
      { customer: payment.customer },
      { $set: { items: [] } },
    );

    res.json({ ok: true, order, data: result.data });
  } catch (err) {
    console.error("Verify error:", err);
    res.status(500).json({ ok: false, message: "Server error" });
  }
};

// POST /payment/initialize
const initializeCheckout = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ message: "Unauthorized" });

    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ message: "Email is required" });
    }

    const cart = await Cart.findOne({ customer: userId }).populate(
      "items.product",
    );
    if (!cart || cart.items.length === 0) {
      return res.status(400).json({ message: "Cart is empty" });
    }

    // Reject deleted / unpublished / out-of-stock items before charging
    const unavailableItems = cart.items.filter((item) => {
      const product = item.product;
      return (
        !product ||
        product.status !== "published" ||
        product.deletedAt ||
        Number(product.stock) < Number(item.quantity)
      );
    });
    if (unavailableItems.length > 0) {
      return res.status(409).json({
        message:
          "One or more cart items are out of stock or unavailable. Refresh your cart and try again.",
        unavailable: unavailableItems.map(
          (i) => i.product?.name || "Removed item",
        ),
      });
    }

    // Trusted amount, calculated on the server
    const subtotal = cart.items.reduce(
      (sum, item) => sum + item.product.price * item.quantity,
      0,
    );
    const total = subtotal + SHIPPING + TAX;
    const amountInKobo = Math.round(total * 100);

    // Call Paystack first, because the reference comes from it
    const response = await fetch(
      "https://api.paystack.co/transaction/initialize",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email, amount: amountInKobo }),
      },
    );

    const result = await response.json();
    if (!response.ok) return res.status(response.status).json(result);

    const reference = result.data.reference;

    await Payment.create({
      customer: userId,
      reference,
      amountInKobo,
      status: "pending",
    });

    await Order.create({
      customer: userId,
      reference,
      items: cart.items.map((i) => ({
        product: i.product._id,
        vendor: i.product.vendor,
        name: i.product.name,
        sku: i.product.sku,
        image: i.product.images?.[0]?.url,
        price: i.product.price,
        quantity: i.quantity,
      })),
      subtotal,
      shipping: SHIPPING,
      tax: TAX,
      total,
      paymentStatus: "pending",
      status: "pending_payment",
      statusHistory: [{ status: "pending_payment" }],
    });

    res.json({
      access_code: result.data.access_code,
      reference,
    });
  } catch (error) {
    console.error("Initialize error:", error);
    res
      .status(500)
      .json({ message: "Initialization failed", error: error.message });
  }
};

module.exports = {
  initializeCheckout,
  CheckoutVef,
};
