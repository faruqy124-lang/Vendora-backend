// routes/product.route.js
const express = require("express");
const router = express.Router();

const upload = require("../middleware/upload.middleware");
const {
  isVendor,
  createProduct,
  updateProduct,
  getProducts,
  getMyProducts,
  getProductsByVendor,
  deleteProduct,
  getAdminStats,
  getProductById,
  getProductVendorId
} = require("../controllers/Product.controller");

// Same import style as your user.route.js
const { requireAuth, isAdmin } = require("../middleware/auth.middleware");


router.get("/getProduct", getProducts);
router.get("/mine", requireAuth, isVendor, getMyProducts);
router.get("/vendor/:vendorId", getProductsByVendor);
router.get("/admin/stats", requireAuth, isAdmin, getAdminStats);
router.post("/", requireAuth, isVendor, upload.array("images", 6), createProduct);
router.put("/:id", requireAuth, isVendor, upload.array("images", 6), updateProduct);
router.delete("/:id", requireAuth, isVendor, deleteProduct);
router.get("/:id", getProductById);
router.get("/vendor/product/:id", requireAuth, isVendor, getProductVendorId);

module.exports = router;
