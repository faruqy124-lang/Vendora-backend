const jwt = require("jsonwebtoken");
const usermodel = require("../model/user.model");


const requireAuth = (req, res, next) => {
  try {
    const payload = jwt.verify(req.cookies.token, process.env.JWT_SECRET);
    req.userId = payload.id;
    next();
   } catch (error) {
  console.log("requireAuth failed:", error.message);
  res.status(401).json({ message: "Not authenticated" });
}
};

const requireRole =
  (...allowedRoles) =>
  async (req, res, next) => {
    try {
      const user = await usermodel.findById(req.userId).select("role");
      if (!user || !allowedRoles.includes(user.role)) {
        return res.status(403).json({ message: "Access denied" });
      }
      next();
    } catch (error) {
      res.status(500).json({ message: "Server error" });
    }
  };

  const isAdmin = async (req, res, next) => {
  try {
    const user = await usermodel.findById(req.userId).select("role");
    if (!user || user.role !== "admin") {
      return res.status(403).json({ message: "Admins only" });
    }
    next();
  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
};

module.exports = {
  requireAuth, requireRole, isAdmin
};
