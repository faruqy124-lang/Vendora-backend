const express = require("express");
const router = express.Router();

const {
  getCart,
  addToCart,
  updateItem,
  removeItem,
  clearCart
} = require("../controllers/Cart.controllers");

const { requireAuth } = require("../middleware/auth.middleware");
router.get("/", requireAuth, getCart);

router.post("/getCartItem", requireAuth, addToCart);

router.patch("/:productId", requireAuth, updateItem);

router.delete("/:productId", requireAuth, removeItem);
router.delete("/", requireAuth, clearCart);

module.exports = router;