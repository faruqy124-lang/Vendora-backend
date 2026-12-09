const mongoose = require("mongoose");
const Product = require("../model/Product.model");
const usermodel = require("../model/user.model");
const { uploadBuffer } = require("../utils/cloudinary");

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
    const { name, description, category, price, stock, sku, tags, status } =
      req.body;

    if (!name || !category || !sku || price === undefined || price === "") {
      return res
        .status(400)
        .json({ message: "Name, category, SKU and price are required" });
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

    const product = await Product.create({
      vendor: req.userId,
      name,
      description,
      category,
      sku: sku.trim(), // <-- add this line
      price: Number(price),
      stock: Number(stock) || 0,
      tags: tagList,
      images,
      status: status === "draft" ? "draft" : "published",
    });
    res.status(201).json({ message: "Product uploaded", data: product });
  } catch (error) {
    console.error("Create product error:", error);
    res.status(500).json({ message: "Failed to upload product" });
  }
};

// GET /api/products   (public: shoppers browse published products)
const getProducts = async (req, res) => {
  try {
    const { category, search } = req.query;
    const filter = { status: "published" };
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
    const products = await Product.find({ vendor: req.userId }).sort({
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

    const product = await Product.findOne({ _id: id, status: "published" })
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

    const product = await Product.findOne({ _id: id, vendor: req.userId });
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
  getProducts,
  getMyProducts,
  getProductsByVendor,
  getAdminStats,
  deleteProduct,
  getProductById,
  getProductVendorId
};
