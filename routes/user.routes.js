const express = require("express");

const {
  registerUser,
  loginUser,
  getMe,
  logoutUser,
  getAllUser,
  getVendor,
} = require("../controllers/user.controller");
const { requireAuth, isAdmin } = require("../middleware/auth.middleware");

const router = express.Router();

router.post("/registerUser", registerUser);
router.post("/LoginUser", loginUser);
router.post("/logout", logoutUser);
router.get("/getUser", requireAuth, isAdmin, getAllUser);
router.get("/getVendor", requireAuth, isAdmin, getVendor);
router.get("/me", requireAuth, getMe);

module.exports = router;
