const express = require("express");
const router = express.Router();

const { initializeCheckout, CheckoutVef } = require("../controllers/payment.controller");
const { refundWebhook } = require("../controllers/refund.controller");

const { requireAuth } = require("../middleware/auth.middleware");
router.post("/webhook", refundWebhook);
router.post("/initialize", requireAuth, initializeCheckout);
router.get("/verify/:reference", requireAuth, CheckoutVef);

module.exports = router;
