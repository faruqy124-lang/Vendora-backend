const express = require("express");
const dotenv = require("dotenv");

const app = express();
dotenv.config();

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cors = require("cors");
const cookieParser = require("cookie-parser");

app.use(
  cors({
    origin: [
      "http://localhost:5173",
      "https://vendora-ciwb.vercel.app",
      "https://vendora-dusky-nine.vercel.app", // ✅ no trailing slash
    ],
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  }),
);

app.use(express.urlencoded({ extended: true }));
app.use(
  express.json({
    verify: (req, res, buffer) => {
      if (req.originalUrl.startsWith("/api/v1/payment/webhook")) {
        req.rawBody = Buffer.from(buffer);
      }
    },
  }),
);
app.use(cookieParser());

const DB_URL = process.env.DB_URI;

mongoose
  .connect(DB_URL, { serverSelectionTimeoutMS: 10000 })
  .then(() => {
    console.log("Database successful initialize");
    app.listen(process.env.PORT, () => {
      console.log("Server is running on port", process.env.PORT);
    });
  })
  .catch((err) => {
    console.error("Database connection failed:", err.message);
  });
const userRoute = require("./routes/user.routes");
app.use("/api/v1", userRoute);

const productRoutes = require("./routes/product.route");
app.use("/api/v1/products", productRoutes);

const CartRoute = require("./routes/Cart.route");
app.use("/api/v1/cart", CartRoute);

const Payment = require("./routes/Verify.route");
app.use("/api/v1/payment", Payment);

const Orders = require("./routes/Order.route");
app.use("/api/v1/orders", Orders);

const Wishlist = require("./routes/Wishlist.route");
app.use("/api/v1/wishlist", Wishlist);

const adminRev = require("./routes/AdminRevenue.route");
app.use("/api/v1", adminRev);

// STARTING SERVER
app.get("/", (req, res) => {
  res.send("App is live");
});

// LOG ERROR IS SERVER IS NOT WORKING
// app.listen(process.env.PORT, (err) => {
//   if (err) {
//     console.log("cannot start server at this time:", err);
//   } else {
//     console.log("Server is running on port", process.env.PORT);
//   }
// });
