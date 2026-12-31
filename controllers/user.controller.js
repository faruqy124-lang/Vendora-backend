const usermodel = require("../model/user.model");
const bcrypt = require("bcryptjs");
require("dotenv").config();
const cors = require("cors");
const jwt = require("jsonwebtoken");
const nodemailer = require("nodemailer");
const welcomeEmail = require("../email/welcomeEmail");
const Cart = require("../model/Cart.model");
const Wishlist = require("../model/Wishlist.model");
const { authCookieOptions, clearAuthCookie } = require("../utils/authCookie");
const { notifyAccountDeleted } = require("../services/sessionEvents");
const { validateSignupEmail } = require("../utils/emailDomainChecker");

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.APP_MAIL,
    pass: process.env.MAIL_PASS,
  },
});

// app.post("/api/registerUser",

const registerUser = async (req, res) => {
  try {
    const {
      firstName,
      lastName,
      password,
      phoneNo,
      role,
      businessName,
      businessAddress,
      vehicleType,
      licenseNumber,
    } = req.body || {};
    if (
      !String(firstName || "").trim() ||
      !String(lastName || "").trim() ||
      !String(req.body?.email || "").trim() ||
      !password
    ) {
      return res.status(400).json({ message: "Please fill in all required fields" });
    }

    const check = await validateSignupEmail(req.body.email);
    if (!check.ok) {
      return res.status(check.status || 400).json({ message: check.message });
    }
    const email = check.email;
    const hashedPassword = await bcrypt.hash(password, 10);

    const allowedRoles = ["user", "vendor", "rider"];
    const safeRole = allowedRoles.includes(role) ? role : "user";

    const newUser = new usermodel({
      firstName,
      lastName,
      email,
      password: hashedPassword,
      phoneNo,
      role: safeRole,
      businessName,
      businessAddress,
      vehicleType,
      licenseNumber,
    });

    const savedUser = await newUser.save();

    const token = jwt.sign(
      { id: savedUser._id, tv: savedUser.tokenVersion ?? 0 },
      process.env.JWT_SECRET,
      {
        expiresIn: "1d",
      },
    );

    res.cookie("token", token, {
      httpOnly: true,
      ...authCookieOptions,
      path: "/", // ← ADD THIS LINE
      maxAge: 86400000,
    });

    let mailOptions = {
      from: process.env.APP_MAIL,
      // ======================================================================
      // bcc: "faruqy124@gmail.com, bolumattew44@gmail.com, olarinde.uk@gmail.com, 	aminahodun22@gmail.com, 	kh9185197@gmail.com, 	onifadjosh@gmail.com",
      // ======================================================================
      ...welcomeEmail({ firstName: savedUser.firstName }),
    };

    transporter.sendMail(mailOptions, function (error, info) {
      if (error) {
        console.error("Welcome email failed:", error.message);
      } else {
        console.log("Email sent: " + info.response);
      }
    });

    res.status(200).json({
      message: "Login successful",
      data: {
        _id: savedUser._id,
        firstName: savedUser.firstName,
        lastName: savedUser.lastName,
        email: savedUser.email,
        phoneNo: savedUser.phoneNo,
        role: savedUser.role,
        businessName: savedUser.businessName,
        businessAddress: savedUser.businessAddress,
        vehicleType: savedUser.vehicleType,
        licenseNumber: savedUser.licenseNumber,
        createdAt: savedUser.createdAt,
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: "An account with this email already exists" });
    }
    console.error("Register account failed:", error.message);
    return res.status(500).json({ message: "Failed to register account" });
  }
};

// app.post("/api/LoginUser",

const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password)
      return res
        .status(400)
        .json({ message: "Please provide email and password" });

    const user = await usermodel
      .findOne({ email: email.trim().toLowerCase() })
      .select("+password");

    if (!user || !(await bcrypt.compare(password, user.password)))
      return res.status(401).json({ message: "Invalid email or password" });

    const token = jwt.sign(
      { id: user._id, tv: user.tokenVersion ?? 0 },
      process.env.JWT_SECRET,
      { expiresIn: "1d" },
    );
    res.cookie("token", token, {
      httpOnly: true,
      ...authCookieOptions,
      path: "/",
      maxAge: 86400000,
    });

    res.status(200).json({
      message: "Login successful",
      data: {
        _id: user._id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phoneNo: user.phoneNo,
        role: user.role,
        businessName: user.businessName,
        businessAddress: user.businessAddress,
        vehicleType: user.vehicleType,
        licenseNumber: user.licenseNumber,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    console.error("Login failed:", error.message);
    res.status(500).json({ message: "Server error" });
  }
};

const getMe = async (req, res) => {
  try {
    // Change this line to findById(req.userId)
    const user = await usermodel
      .findById(req.userId)
      .select(
        "firstName lastName email phoneNo role businessName businessAddress vehicleType licenseNumber createdAt",
      );

    if (!user) return res.status(401).json({ message: "User not found" });

    res.json({ data: user });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};
// app.post("/api/logout", auth, logoutUser)
const logoutUser = async (req, res) => {
  try {
    const token = req.cookies?.token;
    if (token) {
      try {
        const { id } = jwt.verify(token, process.env.JWT_SECRET);
        await usermodel.updateOne({ _id: id }, { $inc: { tokenVersion: 1 } });
      } catch {
        // expired or invalid token: nothing to revoke
      }
    }
    res.clearCookie("token", authCookieOptions);
    res.json({ message: "Logged out successfully" });
  } catch (err) {
    console.error("Logout error:", err);
    res.status(500).json({ message: "Server error" });
  }
};
const getAllUser = async (req, res) => {
  try {
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Number(req.query.limit) || 20, 100);

    const [users, total] = await Promise.all([
      usermodel
        .find()
        .select("-password")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      usermodel.countDocuments(),
    ]);

    res.json({ data: users, page, limit, total });
  } catch (error) {
    console.error("getAllUser error:", error.message);
    res.status(500).json({ message: "Server error" });
  }
};

const getVendor = async (req, res) => {
  try {
    const [vendors, total] = await Promise.all([
      usermodel
        .find({ role: "vendor" })
        .select("-password")
        .sort({ createdAt: -1 }),
      usermodel.countDocuments({ role: "vendor" }),
    ]);
    res.json({ data: vendors, total });
  } catch (error) {
    console.error("getVendor error:", error.message);
    res.status(500).json({ message: "Server error" });
  }
};

const deleteAccount = async (req, res) => {
  try {
    const deletedUser = await usermodel
      .findByIdAndDelete(req.userId)
      .select("_id");
    if (!deletedUser) {
      return res.status(404).json({ message: "Account not found" });
    }

    // Keep order, payment, and refund records for transaction history. Remove
    // the user's private shopping data after deleting the account.
    const cleanup = await Promise.allSettled([
      Cart.deleteOne({ customer: req.userId }),
      Wishlist.deleteMany({ user: req.userId }),
    ]);
    cleanup.forEach((result) => {
      if (result.status === "rejected") {
        console.error("Account data cleanup failed:", result.reason?.message);
      }
    });

    clearAuthCookie(res);
    notifyAccountDeleted(req.userId);
    return res.json({ message: "Account deleted successfully" });
  } catch (error) {
    console.error("deleteAccount error:", error.message);
    return res.status(500).json({ message: "Failed to delete account" });
  }
};

module.exports = {
  registerUser,
  loginUser,
  getMe,
  logoutUser,
  getAllUser,
  getVendor,
  deleteAccount,
};
