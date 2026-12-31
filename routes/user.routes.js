const express = require("express");

const {
  registerUser,
  loginUser,
  getMe,
  logoutUser,
  getAllUser,
  getVendor,
  deleteAccount,
} = require("../controllers/user.controller");
const { requireAuth, isAdmin } = require("../middleware/auth.middleware");
const { streamSessionEvents } = require("../services/sessionEvents");

const router = express.Router();

router.post("/registerUser", registerUser);
router.post("/LoginUser", loginUser);
router.post("/logout",requireAuth, logoutUser);
router.get("/getUser", requireAuth, isAdmin, getAllUser);
router.get("/getVendor", requireAuth, isAdmin, getVendor);
router.get("/me", requireAuth, getMe);
router.get("/session-events", requireAuth, streamSessionEvents);
router.delete("/deleteAccount", requireAuth, deleteAccount);

module.exports = router;
