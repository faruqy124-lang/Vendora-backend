require("dotenv").config();
const fetch = require("node-fetch");
const Cart = require("../model/Cart.model");
const Payment = require("../model/payment.model"); // match your real filename
const Order = require("../model/Order.model"); // match your real filename
const Product = require("../model/Product.model"); // match your real filename

const secretKey = process.env.PAYSTACK_SECRET_KEY;

const SHIPPING = 500;
const TAX = 10.5;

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
      // Already fulfilled earlier
      const existing = await Order.findOne({ reference });
      return res.json({
        ok: true,
        message: "Already fulfilled",
        order: existing,
      });
    }

    // Move the order to processing
    const order = await Order.findOne({ reference });
    if (!order) {
      return res
        .status(404)
        .json({ ok: false, message: "Order record not found" });
    }

    order.paymentStatus = "paid";
    order.status = "processing";
    order.statusHistory.push({ status: "processing" });
    await order.save();

    // Reduce stock
    await Promise.all(
      order.items.map((i) =>
        Product.updateOne(
          { _id: i.product, stock: { $gte: i.quantity } },
          { $inc: { stock: -i.quantity } },
        ),
      ),
    );

    // Clear the cart
    await Cart.findOneAndUpdate(
      { customer: payment.customer },
      { $set: { items: [] } },
    );
    await Promise.all([
      ...order.items.map((i) =>
        Product.updateOne(
          { _id: i.product, stock: { $gte: i.quantity } },
          { $inc: { stock: -i.quantity } },
        ),
      ),
      Cart.findOneAndUpdate(
        { customer: payment.customer },
        { $set: { items: [] } },
      ),
    ]);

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
