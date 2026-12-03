// routes/product.route.js
const express = require("express");
const router = express.Router();

const upload = require("../middleware/upload.middleware");
const {
  isVendor,
  createProduct,
  getProducts,
  getMyProducts,
  getProductsByVendor,
  deleteProduct,
  getAdminStats
} = require("../controllers/Product.controller");

// Same import style as your user.route.js
const { requireAuth, isAdmin } = require("../middleware/auth.middleware");


router.get("/", getProducts);
router.get("/mine", requireAuth, isVendor, getMyProducts);
router.get("/vendor/:vendorId", getProductsByVendor);
router.get("/admin/stats", requireAuth, isAdmin, getAdminStats);
router.post("/", requireAuth, isVendor, upload.array("images", 6), createProduct);
router.delete("/:id", requireAuth, isVendor, deleteProduct);


module.exports = router;