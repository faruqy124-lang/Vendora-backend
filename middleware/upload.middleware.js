// middleware/upload.middleware.js
const multer = require("multer");

const upload = multer({
  storage: multer.memoryStorage(), // keep file in memory, then send to Cloudinary
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB per image
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) {
      return cb(new Error("Only image files are allowed"));
    }
    cb(null, true);
  },
});

module.exports = upload;
