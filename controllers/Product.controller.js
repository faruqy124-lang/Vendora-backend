const mongoose = require("mongoose");
const { randomBytes } = require("node:crypto");
const Product = require("../model/Product.model");
const usermodel = require("../model/user.model");
const Order = require("../model/Order.model");
const { createAndInitiateRefund } = require("../services/refund.service");
const { uploadBuffer, deleteImage } = require("../utils/cloudinary");

const generateSku = (category) => {
  const categoryCode = String(category || "PR")
    .trim()
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 3)
    .toUpperCase() || "PR";

  return `${categoryCode}-${randomBytes(5).toString("hex").toUpperCase()}`;
};

// Only vendors may create products (runs after your JWT middleware sets req.userId)
const isVendor = async (req, res, next) => {
  try {
    console.log("1. isVendor started, userId:", req.userId);
    const user = await usermodel.findById(req.userId).select("role");
    console.log("2. user found, role:", user?.role);
    if (!user || user.role !== "vendor") {
      return res.status(403).json({ message: "Only vendors can do this" });
    }
    next();
  } catch (err) {
    console.error("isVendor error:", err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/products
const createProduct = async (req, res) => {
  try {
    const { name, description, category, price, stock, tags, status } =
      req.body;

    if (!name || !category || price === undefined || price === "") {
      return res
        .status(400)
        .json({ message: "Name, category and price are required" });
    }
    if (!req.files || req.files.length === 0) {
      return res
        .status(400)
        .json({ message: "Add at least one product image" });
    }

    // Upload all images to Cloudinary at the same time
    const results = await Promise.all(
      req.files.map((f) => uploadBuffer(f.buffer)),
    );
    const images = results.map((r) => ({
      url: r.secure_url,
      publicId: r.public_id,
    }));

    // tags can arrive as JSON '["a","b"]' or as "a,b"
    let tagList = [];
    if (tags) {
      try {
        tagList = JSON.parse(tags);
      } catch {
        tagList = String(tags)
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean);
      }
    }

    const productData = {
      vendor: req.userId,
      name,
      description,
      category,
      price: Number(price),
      stock: Number(stock) || 0,
      tags: tagList,
      images,
      status: status === "draft" ? "draft" : "published",
    };

    // The unique SKU index is the authority for concurrent requests. If two
    // requests happen to generate the same value, retry with a fresh value.
    let product;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        product = await Product.create({
          ...productData,
          sku: generateSku(category),
        });
        break;
      } catch (error) {
        const isSkuCollision =
          error?.code === 11000 &&
          (error.keyPattern?.sku || error.keyValue?.sku);
        if (!isSkuCollision || attempt === 4) throw error;
      }
    }
    res.status(201).json({ message: "Product uploaded", data: product });
  } catch (error) {
    console.error("Create product error:", error);
    res.status(500).json({ message: "Failed to upload product" });
  }
};

const updateProduct = async (req, res) => {
  try {
    const product = await Product.findOne({
      _id: req.params.id,
      vendor: req.userId,
      deletedAt: null,
    });
    if (!product) return res.status(404).json({ message: "Product not found" });

    let retainedImages = product.images;
    if (req.body.retainedImages !== undefined) {
      let requestedIds;
      try {
        requestedIds = JSON.parse(req.body.retainedImages);
      } catch {
        return res.status(400).json({ message: "Invalid retained images" });
      }
      if (!Array.isArray(requestedIds)) {
        return res.status(400).json({ message: "Invalid retained images" });
      }
      retainedImages = product.images.filter((image) =>
        requestedIds.includes(image.publicId),
      );
    }

    if (retainedImages.length + (req.files || []).length > 6) {
      return res.status(400).json({ message: "A product can have at most 6 images" });
    }

    const uploadedImages = await Promise.all(
      (req.files || []).map((file) => uploadBuffer(file.buffer)),
    );
    const newImages = uploadedImages.map((image) => ({
      url: image.secure_url,
      publicId: image.public_id,
    }));
    const images = [...retainedImages, ...newImages];
    if (!images.length) {
      return res.status(400).json({ message: "Keep or upload at least one product image" });
    }
    if (images.length > 6) {
      return res.status(400).json({ message: "A product can have at most 6 images" });
    }

    const fields = ["name", "description", "category", "price", "stock"];
    for (const field of fields) {
      if (req.body[field] === undefined) continue;
      product[field] = field === "price" || field === "stock"
        ? Number(req.body[field])
        : req.body[field];
    }
    const removedPublicIds = product.images
      .filter((image) => !retainedImages.some((kept) => kept.publicId === image.publicId))
      .map((image) => image.publicId);
    product.images = images;
    await product.save();

    await Promise.allSettled(removedPublicIds.map((publicId) => deleteImage(publicId)));
    res.json({ message: "Product updated", data: product });
  } catch (error) {
    console.error("Update product error:", error);
    res.status(500).json({ message: "Failed to update product" });
  }
};

// GET /api/products   (public: shoppers browse published products)
const getProducts = async (req, res) => {
  try {
    const { category, search } = req.query;
    const filter = { status: "published", stock: { $gt: 0 }, deletedAt: null };
    if (category) filter.category = category;
    if (search) filter.name = { $regex: search, $options: "i" };

    const products = await Product.find(filter)
      .sort({ createdAt: -1 })
      .populate("vendor", "firstName lastName businessName");

    res.json({ data: products });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/products/mine   (a vendor's own products, including drafts)
const getMyProducts = async (req, res) => {
  try {
    const products = await Product.find({ vendor: req.userId, deletedAt: null }).sort({
      createdAt: -1,
    });
    res.json({ data: products });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

const getProductsByVendor = async (req, res) => {
  try {
    const { vendorId } = req.params;
    if (!mongoose.isValidObjectId(vendorId)) {
      return res.status(400).json({ message: "Invalid vendor id" });
    }
    const products = await Product.find({
      vendor: vendorId,
      status: "published",
      stock: { $gt: 0 },
      deletedAt: null,
    }).sort({ createdAt: -1 });
    res.json({ data: products });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// product.controller.js
const getAdminStats = async (req, res) => {
  try {
    const total = await Product.countDocuments();
    res.json({data: {total} });
  } catch (e) {
    res.status(500).json({ message: "Server error" });
  }
};
// DELETE /api/products/:id
const deleteProduct = async (req, res) => {
  try {
    const product = await Product.findOne({
      _id: req.params.id,
      vendor: req.userId,
    });

    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }
    const orders = await Order.find({
      paymentStatus: "paid",
      "items.product": product._id,
    });
    let refundsInitiated = 0;
    let refundFailed = 0;

    for (const order of orders) {
      let changed = false;
      for (const item of order.items) {
        if (String(item.product) !== String(product._id)) continue;
        if (item.itemStatus === "cancelled" && item.refundStatus !== "pending") continue;
        // Persist the original SKU before this product is hidden from inventory.
        item.sku = item.sku || product.sku;
        const refund = await createAndInitiateRefund({ order, item, product });
        item.itemStatus = "cancelled";
        item.cancellationReason = "Product deleted by vendor";
        item.cancelledAt = item.cancelledAt || new Date();
        item.refundStatus = refund.status;
        item.refundReference = refund.refundReference;
        item.refundAmountInKobo = refund.amountInKobo;
        refundsInitiated += 1;
        if (refund.status === "failed") refundFailed += 1;
        changed = true;
      }
      if (changed) await order.save();
    }

    if (orders.length) {
      product.deletedAt = product.deletedAt || new Date();
      await product.save();
      return res.json({
        message: refundFailed
          ? "Product removed from inventory. Some refunds need attention."
          : "Product removed from inventory and refunds initiated.",
        refundsInitiated,
        refundFailed,
      });
    }
    await product.deleteOne();
    res.json({ message: "Product deleted" });
  } catch (error) {
    console.error("Delete product error:", error);
    res.status(500).json({ message: "Failed to delete product" });
  }
};

// GET /api/v1/products/:id  (public, published only)
const getProductById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid product id" });
    }

    const product = await Product.findOne({
      _id: id,
      status: "published",
      stock: { $gt: 0 },
      deletedAt: null,
    })
      .populate("vendor", "firstName lastName businessName businessAddress");

    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }
    res.json({ data: product });
  } catch (error) {
    console.error("getProductById error:", error.message);
    res.status(500).json({ message: "Server error" });
  }
};


const getProductVendorId = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid product id" });
    }

    const product = await Product.findOne({ _id: id, vendor: req.userId, deletedAt: null });
      // .populate("vendor", "firstName lastName businessName businessAddress");

    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }
    res.json({ data: product });
  } catch (error) {
    console.error("getProductById error:", error.message);
    res.status(500).json({ message: "Server error" });
  }
};
module.exports = {
  isVendor,
  createProduct,
  updateProduct,
  getProducts,
  getMyProducts,
  getProductsByVendor,
  getAdminStats,
  deleteProduct,
  getProductById,
  getProductVendorId
};
