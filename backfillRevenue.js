require("dotenv").config();
const mongoose = require("mongoose");
const Order = require("./model/Order.model");
const {
  recordOrderRevenue,
} = require("./controllers/adminRevenue.controllers");

const backfillRevenue = async () => {
  if (!process.env.DB_URI) {
    throw new Error("DB_URI is not configured");
  }

  await mongoose.connect(process.env.DB_URI);

  let processed = 0;
  let failed = 0;

  try {
    const orders = Order.find({ paymentStatus: "paid" }).cursor();
    for await (const order of orders) {
      if (await recordOrderRevenue(order)) {
        processed += 1;
      } else {
        failed += 1;
      }
    }

    console.log(`Processed ${processed} paid orders; failed ${failed}.`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

backfillRevenue().catch((err) => {
  console.error("Revenue backfill failed:", err.message);
  process.exitCode = 1;
});
