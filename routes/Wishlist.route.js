const express = require("express");
const { requireAuth } = require("../middleware/auth.middleware");
const {
  getWishlist,
  checkWishlistProduct,
  addWishlistProduct,
  removeWishlistProduct,
} = require("../controllers/Wishlist.controller");

const router = express.Router();

router.get("/", requireAuth, getWishlist);
router.get("/:productId/check", requireAuth, checkWishlistProduct);
router.post("/:productId", requireAuth, addWishlistProduct);
router.delete("/:productId", requireAuth, removeWishlistProduct);

module.exports = router;
