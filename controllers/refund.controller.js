const crypto = require("node:crypto");
const Refund = require("../model/Refund.model");
const Order = require("../model/Order.model");

const getMyRefunds = async (req, res) => {
  try {
    const refunds = await Refund.find({ customer: req.userId }).sort({ createdAt: -1 }).lean();
    const totalRefundedInKobo = refunds.reduce(
      (sum, refund) => sum + (refund.status === "processed" ? refund.amountInKobo : 0),
      0,
    );
    res.json({ ok: true, totalRefundedInKobo, refunds });
  } catch (error) {
    res.status(500).json({ ok: false, message: "Failed to fetch refunds" });
  }
};

const safeEqualHex = (expected, received) => {
  if (!/^[a-f\d]+$/i.test(received || "") || expected.length !== received.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(received, "hex"));
};

const verifyPaystackSignature = (req) => {
  if (!req.rawBody) return false;
  const modern = req.get("Paystack-Signature");
  if (modern) {
    const signingSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
    if (!signingSecret) return false;
    let timestamp = null;
    const signatures = [];
    for (const part of modern.split(",")) {
      const separator = part.indexOf("=");
      if (separator < 0) continue;
      const key = part.slice(0, separator).trim();
      const value = part.slice(separator + 1).trim();
      if (key === "t") timestamp = Number(value);
      if (key === "v1") {
        const colon = value.indexOf(":");
        if (colon > -1) signatures.push(value.slice(colon + 1));
      }
    }
    if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > 300) return false;
    const expected = crypto.createHmac("sha512", signingSecret)
      .update(`${timestamp}.`)
      .update(req.rawBody)
      .digest("hex");
    return signatures.some((signature) => safeEqualHex(expected, signature));
  }
  const legacy = req.get("x-paystack-signature");
  if (!legacy) return false;
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) return false;
  const expected = crypto.createHmac("sha512", secretKey)
    .update(req.rawBody)
    .digest("hex");
  return safeEqualHex(expected, legacy);
};

const refundWebhook = async (req, res) => {
  if (!verifyPaystackSignature(req)) {
    return res.status(401).json({ ok: false, message: "Invalid Paystack signature" });
  }
  try {
    const event = req.body?.event;
    const data = req.body?.data || {};
    const statusByEvent = {
      "refund.pending": "pending",
      "refund.processing": "processing",
      "refund.needs-attention": "needs-attention",
      "refund.failed": "failed",
      "refund.processed": "processed",
    };
    const status = statusByEvent[event];
    if (!status) return res.sendStatus(200);

    const reference = data.refund_reference || data.reference;
    const query = [];
    if (reference) query.push({ refundReference: reference });
    if (data.id) query.push({ paystackRefundId: String(data.id) });
    let refund = query.length ? await Refund.findOne({ $or: query }) : null;
    if (!refund && data.transaction_reference && data.amount !== undefined) {
      const amountInKobo = Number(data.amount);
      const candidates = await Refund.find({
        transactionReference: data.transaction_reference,
        amountInKobo,
        status: { $in: ["pending", "processing", "needs-attention"] },
      }).limit(2);
      // Refund webhooks may omit refund_reference. Match only when the
      // transaction and amount identify exactly one pending item refund.
      if (candidates.length === 1) refund = candidates[0];
    }
    if (!refund) return res.sendStatus(200);

    // Late/repeated events cannot reverse a confirmed processed refund.
    if (!(refund.status === "processed" && status !== "processed")) {
      refund.status = status;
      refund.paystackRefundId = data.id ? String(data.id) : refund.paystackRefundId;
      refund.failureMessage = status === "failed" ? (data.failure_reason || data.message) : undefined;
      if (status === "processed") refund.completedAt = refund.completedAt || new Date();
      await refund.save();
      await Order.updateOne(
        { _id: refund.order, "items._id": refund.orderItem },
        { $set: {
          "items.$.refundStatus": status,
          "items.$.refundReference": refund.refundReference,
          "items.$.refundAmountInKobo": refund.amountInKobo,
        } },
      );
    }
    return res.sendStatus(200);
  } catch (error) {
    console.error("Paystack refund webhook error:", error.message);
    return res.sendStatus(500);
  }
};

module.exports = { getMyRefunds, refundWebhook };
