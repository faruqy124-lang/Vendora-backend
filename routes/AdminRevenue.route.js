const express = require("express");
const router = express.Router();

const { requireAuth, isAdmin } = require("../middleware/auth.middleware");

const {
   recordOrderRevenue,
  applyRefundToRevenue,
  getRevenueSummary,
  getRevenueList,
} = require("../controllers/adminRevenue.controllers");

router.get("/revenue/summary", requireAuth, isAdmin, getRevenueSummary);
router.get("/revenue", requireAuth, isAdmin, getRevenueList);

module.exports = router;
