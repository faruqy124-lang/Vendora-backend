// const { default: mongoose } = require("mongoose");

const mongoose = require("mongoose")

const UserSchema = new mongoose.Schema(
  {
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true },
    password: { type: String, required: true, select: false, minlength: 6 },
    phoneNo: { type: String, required: true, unique: true },
    tokenVersion: { type: Number, default: 0 },

    role: {
      type: String,
      enum: ["user", "vendor", "rider","admin"],
      default: "user", // If no role is sent, they are a regular user
      required: true,
    },
    businessName: {
      type: String,
      required: function () {
        return this.role === "vendor";
      },
    },
    businessAddress: {
      type: String,
      required: function () {
        return this.role === "vendor";
      },
    },

    vehicleType: {
      type: String,
      enum:["Motorcycle", "Bicycle", "Car", "Van", "Truck"],
      required: function () {
        return this.role === "rider";
      },
    },
    licenseNumber: {
      type: String,
      required: function () {
        return this.role === "rider";
      },
    },
  },
  {
    timestamps: true,
    strict: true,
  },
);

const usermodel = mongoose.model("userId", UserSchema, "userIds");


module.exports = usermodel;