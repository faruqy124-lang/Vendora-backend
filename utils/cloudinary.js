// utils/cloudinary.js
const cloudinary = require("cloudinary").v2;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Uploads one image buffer (from multer) to Cloudinary
const uploadBuffer = (buffer, folder = "vendora/products") =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder, timeout: 60000 },
      (err, result) => (err ? reject(err) : resolve(result)),
    );
    stream.end(buffer);
  });

const deleteImage = (publicId) => cloudinary.uploader.destroy(publicId);

module.exports = { uploadBuffer, deleteImage };