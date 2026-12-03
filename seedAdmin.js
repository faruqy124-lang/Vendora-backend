require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const usermodel = require("./model/user.model");

(async () => {
  await mongoose.connect(process.env.DB_URI);
  const email = process.env.ADMIN_EMAIL.trim().toLowerCase();
  const password = await bcrypt.hash(process.env.ADMIN_PASSWORD.trim(), 10);

  await usermodel.findOneAndUpdate(
    { email },
    {
      $set: { password, role: "admin" },
      $setOnInsert: { firstName: "Super", lastName: "Admin", phoneNo: "08000000000" },
    },
    { upsert: true }
  );
  console.log("Admin ready:", email);
  process.exit();
})();