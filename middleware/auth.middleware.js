const jwt = require("jsonwebtoken");
const usermodel = require("../model/user.model");
const { clearAuthCookie } = require("../utils/authCookie");

const requireAuth = async (req, res, next) => {
  try {
    const token = req.cookies?.token;
    if (!token) return res.status(401).json({ message: "Not authenticated" });

    const payload = jwt.verify(token, process.env.JWT_SECRET);

    // Account must still exist, and the token must match its current version.
    // `?? 0` keeps tokens issued before this change working until the user logs out.
    const user = await usermodel.findById(payload.id).select("role tokenVersion");
    if (!user || (payload.tv ?? 0) !== (user.tokenVersion ?? 0)) {
      clearAuthCookie(res);
      return res.status(401).json({ message: "Session expired" });
    }

    req.userId = String(user._id); // still a string, like before
    req.userRole = user.role;
    next();
  } catch (error) {
    if (["JsonWebTokenError", "TokenExpiredError", "NotBeforeError"].includes(error.name)) {
      clearAuthCookie(res);
      return res.status(401).json({ message: "Not authenticated" });
    }
    console.error("Authentication lookup failed:", error.message);
    return res.status(500).json({ message: "Authentication check failed" });
  }
};

// Must run after requireAuth
const requireRole =
  (...allowedRoles) =>
  (req, res, next) => {
    if (!allowedRoles.includes(req.userRole)) {
      return res.status(403).json({ message: "Access denied" });
    }
    next();
  };

const isAdmin = (req, res, next) => {
  if (req.userRole !== "admin") {
    return res.status(403).json({ message: "Admins only" });
  }
  next();
};



module.exports = { requireAuth, requireRole, isAdmin };
