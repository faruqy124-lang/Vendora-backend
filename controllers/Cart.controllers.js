// controllers/cart.controller.js
const mongoose = require("mongoose");
const Cart = require("../model/Cart.model");
const Product = require("../model/Product.model");



const MAX_QTY = 99;

// Turn any input into a whole number from 1 to 99, or null if it isn't one
const toQty = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= MAX_QTY ? n : null;
};

// Log the real error on the server, send a generic message to the browser
const fail = (res, label, err) => {
  console.error(`${label} error:`, err);
  return res.status(500).json({ success: false, message: "Server error" });
};

// Find the user's cart or create it (safe if two requests arrive at once)
const findOrCreateCart = (userId) =>
  Cart.findOneAndUpdate(
    { customer: userId },
    { $setOnInsert: { customer: userId, items: [] } },
    { returnDocument: "after", upsert: true }, // change here
  );
// Send the cart back with product details. Items whose product was deleted
// or unpublished are left out, so the frontend never meets a null product.
const sendCart = async (res, cart) => {
  await cart.populate({
    path: "items.product",
    select: "name price images stock status vendor deletedAt", // "vendor" has to be listed here
    populate: { path: "vendor", select: "businessName" },
  });

  const obj = cart.toObject();
  obj.items = obj.items.filter(
    (i) =>
      i.product &&
      i.product.status === "published" &&
      !i.product.deletedAt &&
      Number(i.product.stock) > 0,
  );
  obj.subtotal = obj.items.reduce(
    (sum, i) => sum + i.product.price * i.quantity,
    0,
  );

  res.json({ success: true, cart: obj });
};

// -------------------- GET CART --------------------
const getCart = async (req, res) => {
  try {
    const cart = await findOrCreateCart(req.userId);
    await sendCart(res, cart);
  } catch (err) {
    fail(res, "getCart", err);
  }
};

// -------------------- ADD TO CART --------------------
const addToCart = async (req, res) => {
  try {
    const { productId } = req.body || {};
    const qty = toQty(req.body?.quantity ?? 1);

    if (!mongoose.isValidObjectId(productId)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid product id" });
    }
    if (!qty) {
      return res.status(400).json({
        success: false,
        message: `Quantity must be a whole number from 1 to ${MAX_QTY}`,
      });
    }

    // Only published products can be bought
    const product = await Product.findOne({
      _id: productId,
      status: "published",
      deletedAt: null,
    });
    if (!product) {
      return res
        .status(404)
        .json({ success: false, message: "Product not found" });
    }

    const cart = await findOrCreateCart(req.userId);
    const existing = cart.items.find((i) => i.product.toString() === productId);

    // Check the TOTAL wanted (already in cart + new) against the stock
    const newQty = (existing?.quantity || 0) + qty;
    if (product.stock < 1 || newQty > product.stock) {
      return res.status(400).json({
        success: false,
        message: product.stock < 1
          ? "This product is out of stock"
          : `Only ${product.stock} in stock`,
      });
    }

    if (existing) {
      existing.quantity = newQty;
    } else {
      cart.items.push({ product: productId, quantity: qty });
    }

    await cart.save();
    await sendCart(res, cart);
  } catch (err) {
    fail(res, "addToCart", err);
  }
};

// -------------------- UPDATE QUANTITY --------------------
const updateItem = async (req, res) => {
  try {
    const { productId } = req.params;
    const qty = toQty(req.body?.quantity);

    if (!mongoose.isValidObjectId(productId)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid product id" });
    }
    if (!qty) {
      return res.status(400).json({
        success: false,
        message: `Quantity must be a whole number from 1 to ${MAX_QTY}`,
      });
    }

    const cart = await findOrCreateCart(req.userId);
    const item = cart.items.find((i) => i.product.toString() === productId);
    if (!item) {
      return res
        .status(404)
        .json({ success: false, message: "Item not in cart" });
    }

    const product = await Product.findOne({
      _id: productId,
      status: "published",
      deletedAt: null,
    });
    if (!product) {
      return res
        .status(404)
        .json({ success: false, message: "Product not available" });
    }
    if (product.stock < 1 || qty > product.stock) {
      return res.status(400).json({
        success: false,
        message: product.stock < 1
          ? "This product is out of stock"
          : `Only ${product.stock} in stock`,
      });
    }

    item.quantity = qty;
    await cart.save();
    await sendCart(res, cart);
  } catch (err) {
    fail(res, "updateItem", err);
  }
};

// -------------------- REMOVE ITEM --------------------
const removeItem = async (req, res) => {
  try {
    const { productId } = req.params;
    if (!mongoose.isValidObjectId(productId)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid product id" });
    }

    const cart = await findOrCreateCart(req.userId);
    cart.items = cart.items.filter((i) => i.product.toString() !== productId);
    await cart.save();
    await sendCart(res, cart);
  } catch (err) {
    fail(res, "removeItem", err);
  }
};

// -------------------- CLEAR CART --------------------
const clearCart = async (req, res) => {
  try {
    const cart = await Cart.findOneAndUpdate(
      { customer: req.userId },
      { $set: { items: [] } },
      { returnDocument: "after", upsert: true }, // change here
    );
    await sendCart(res, cart);
  } catch (err) {
    fail(res, "clearCart", err);
  }
};

module.exports = { getCart, addToCart, updateItem, removeItem, clearCart };
