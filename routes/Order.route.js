const express = require("express");
const router = express.Router();

const { requireAuth, isAdmin } = require("../middleware/auth.middleware");
const {
  getMyOrders,
  getOrderById,
  getVendorOrders,
  getAllOrders,
  getAdminOrderDirectory,
  updateOrderStatus,
  cancelMyOrder,
  getOrderStats,
  getAdminProductEarnings,
} = require("../controllers/Orderd.controller");
const { getMyRefunds } = require("../controllers/refund.controller");

// Vendor routes first, so "vendor" isn't treated as an :id
router.get("/vendor/all", requireAuth, getVendorOrders);
router.get("/refunds", requireAuth, getMyRefunds);
router.patch("/:id/status", requireAuth, updateOrderStatus);

// Read-only centralized marketplace order directory for admins
router.get("/admin/management", requireAuth, isAdmin, getAdminOrderDirectory);

// Customer routes
router.get("/", requireAuth, getMyOrders);
router.get("/:id", requireAuth, getOrderById);
router.patch("/:id/cancel", requireAuth, cancelMyOrder);
router.get("/admin/all", requireAuth, isAdmin, getAllOrders);
router.get("/admin/stats", requireAuth, isAdmin, getOrderStats);
router.get("/admin/product-earnings", requireAuth, isAdmin, getAdminProductEarnings);

module.exports = router;
