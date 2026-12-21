const fetch = require("node-fetch");
const Refund = require("../model/Refund.model");

// Spread order-level tax and shipping in cents by each line's share of subtotal.
// Largest remainders ensure the allocated shared amount adds up exactly.
const getItemRefundAmounts = (order) => {
  const lines = order.items.map((item) => ({
    item,
    cents: Math.round(Number(item.price || 0) * Number(item.quantity || 0) * 100),
  }));
  const subtotal = lines.reduce((sum, line) => sum + line.cents, 0);
  const sharedCents = Math.round((Number(order.tax || 0) + Number(order.shipping || 0)) * 100);
  if (!sharedCents) return new Map(lines.map(({ item, cents }) => [String(item._id), cents]));
  if (!subtotal) {
    const base = Math.floor(sharedCents / lines.length);
    const remainder = sharedCents % lines.length;
    return new Map(lines.map(({ item, cents }, index) => [
      String(item._id), cents + base + (index < remainder ? 1 : 0),
    ]));
  }

  let assigned = 0;
  const shares = lines.map(({ item, cents }, index) => {
    const exact = (sharedCents * cents) / subtotal;
    const base = Math.floor(exact);
    assigned += base;
    return { item, index, base, remainder: exact - base, cents };
  });
  const remainderOrder = [...shares].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0; i < sharedCents - assigned; i += 1) remainderOrder[i].base += 1;
  return new Map(shares.map(({ item, cents, base }) => [String(item._id), cents + base]));
};

const statusFromPaystack = (status) => {
  const normalized = String(status || "pending").toLowerCase();
  return ["pending", "processing", "needs-attention", "processed", "failed"].includes(normalized)
    ? normalized
    : "pending";
};

const updatePendingRefund = async (refund, fields) => {
  const updated = await Refund.findOneAndUpdate(
    { _id: refund._id, status: "pending" },
    { $set: fields },
    { new: true },
  );
  return updated || Refund.findById(refund._id);
};

const findPaystackRefund = async (reference, secretKey) => {
  const response = await fetch(`https://api.paystack.co/refund?reference=${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secretKey}` },
  });
  const payload = await response.json();
  if (!response.ok || !payload.status) return null;
  const rows = Array.isArray(payload.data) ? payload.data : [payload.data];
  return rows.find((row) => row?.reference === reference) || rows[0] || null;
};

const initiateRefund = async (refund) => {
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    return updatePendingRefund(refund, {
      status: "failed",
      failureMessage: "Paystack secret key is not configured",
    });
  }

  try {
    const response = await fetch("https://api.paystack.co/refund", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        transaction: refund.transactionReference,
        amount: refund.amountInKobo,
        reference: refund.refundReference,
        merchant_note: refund.reason,
      }),
    });
    const payload = await response.json();
    let data = payload?.data;

    // Paystack may accept a request but the response can be lost. Recover by
    // the same unique reference rather than submitting a new refund.
    if (response.status === 409 || response.status === 429 || response.status >= 500) {
      data = await findPaystackRefund(refund.refundReference, secretKey);
      if (!data) return Refund.findById(refund._id);
    }
    if (!response.ok && response.status !== 409 && response.status !== 429 && response.status < 500) {
      return updatePendingRefund(refund, {
        status: "failed",
        failureMessage: payload?.message || "Paystack rejected the refund",
      });
    }
    if (!data) {
      // A network/ambiguous response must stay pending and be retried with the
      // same reference. Never report it as a confirmed failure or success.
      return Refund.findById(refund._id);
    }
    const status = statusFromPaystack(data.status);
    const fields = {
      status,
      ...(data.id || data.refund_id ? { paystackRefundId: String(data.id || data.refund_id) } : {}),
      failureMessage: status === "failed" ? (data.failure_reason || payload.message) : undefined,
      ...(status === "processed" ? { completedAt: new Date() } : {}),
    };
    return updatePendingRefund(refund, fields);
  } catch (error) {
    return Refund.findById(refund._id);
  }
};

const createAndInitiateRefund = async ({ order, item, product }) => {
  const amounts = getItemRefundAmounts(order);
  const amountInKobo = amounts.get(String(item._id));
  // Deterministic and Paystack-safe: retries always use the same reference.
  const refundReference = `VENDORA_${order._id}_${item._id}`;
  let refund = await Refund.findOne({ order: order._id, orderItem: item._id });
  if (!refund) {
    try {
      refund = await Refund.create({
        order: order._id,
        orderItem: item._id,
        product: product._id,
        productSnapshot: {
          name: item.name || product.name,
          sku: item.sku || product.sku,
          image: item.image || product.images?.[0]?.url,
          price: item.price,
          quantity: item.quantity,
        },
        customer: order.customer,
        vendor: item.vendor,
        transactionReference: order.reference,
        refundReference,
        amountInKobo,
        status: "pending",
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      refund = await Refund.findOne({ order: order._id, orderItem: item._id });
    }
  }
  if (refund.status === "pending") return initiateRefund(refund);
  return refund;
};

module.exports = { getItemRefundAmounts, createAndInitiateRefund };
