const mongoose = require("mongoose");
const Wishlist = require("../model/Wishlist.model");
const Product = require("../model/Product.model");

const isValidProductId = (id) => mongoose.isValidObjectId(id);

const getWishlist = async (req, res) => {
  try {
    const wishlist = await Wishlist.find({ user: req.userId })
      .sort({ addedAt: -1 })
      .populate({
        path: "product",
        select: "name description category price stock sku images status deletedAt vendor",
        populate: {
          path: "vendor",
          select: "firstName lastName businessName",
        },
      })
      .lean();

    res.json({ ok: true, wishlist });
  } catch (error) {
    console.error("getWishlist error:", error);
    res.status(500).json({ ok: false, message: "Failed to fetch wishlist" });
  }
};

const checkWishlistProduct = async (req, res) => {
  try {
    const { productId } = req.params;
    if (!isValidProductId(productId)) {
      return res.status(400).json({ ok: false, message: "Invalid product id" });
    }

    const exists = await Wishlist.exists({ user: req.userId, product: productId });
    res.json({ ok: true, inWishlist: Boolean(exists) });
  } catch (error) {
    console.error("checkWishlistProduct error:", error);
    res.status(500).json({ ok: false, message: "Failed to check wishlist" });
  }
};

const addWishlistProduct = async (req, res) => {
  try {
    const { productId } = req.params;
    if (!isValidProductId(productId)) {
      return res.status(400).json({ ok: false, message: "Invalid product id" });
    }

    const product = await Product.findOne({
      _id: productId,
      status: "published",
      deletedAt: null,
    }).select("_id");
    if (!product) {
      return res.status(404).json({ ok: false, message: "Product not found" });
    }

    const existing = await Wishlist.exists({ user: req.userId, product: productId });
    const wishlistItem = await Wishlist.findOneAndUpdate(
      { user: req.userId, product: productId },
      { $setOnInsert: { user: req.userId, product: productId, addedAt: new Date() } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    res.status(existing ? 200 : 201).json({
      ok: true,
      alreadySaved: Boolean(existing),
      wishlistItem,
    });
  } catch (error) {
    // A concurrent add may win the unique-index race; treat that as idempotent.
    if (error?.code === 11000) {
      const wishlistItem = await Wishlist.findOne({
        user: req.userId,
        product: req.params.productId,
      });
      if (wishlistItem) {
        return res.json({ ok: true, alreadySaved: true, wishlistItem });
      }
    }
    console.error("addWishlistProduct error:", error);
    res.status(500).json({ ok: false, message: "Failed to add product to wishlist" });
  }
};

const removeWishlistProduct = async (req, res) => {
  try {
    const { productId } = req.params;
    if (!isValidProductId(productId)) {
      return res.status(400).json({ ok: false, message: "Invalid product id" });
    }

    const result = await Wishlist.deleteOne({ user: req.userId, product: productId });
    if (!result.deletedCount) {
      return res.status(404).json({ ok: false, message: "Product is not in your wishlist" });
    }
    res.json({ ok: true, removed: true });
  } catch (error) {
    console.error("removeWishlistProduct error:", error);
    res.status(500).json({ ok: false, message: "Failed to remove product from wishlist" });
  }
};

module.exports = {
  getWishlist,
  checkWishlistProduct,
  addWishlistProduct,
  removeWishlistProduct,
};
