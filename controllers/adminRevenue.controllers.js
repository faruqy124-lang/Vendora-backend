const AdminRevenue = require("../model/AdminRevenue.model"); // match your real filename

// Shipping is tracked separately. Set to true only if you treat shipping
// fees as admin income too (it is normally a cost you pass on to a courier).
const COUNT_SHIPPING_AS_REVENUE = false;

const toKobo = (naira) => Math.round(Number(naira || 0) * 100);
const toNaira = (kobo) => (kobo || 0) / 100;

// ---------------------------------------------------------------------------
// 1) RECORD: call this once an order is confirmed PAID.
//    Safe to call twice: the unique `reference` plus $setOnInsert means the
//    second call changes nothing.
//    It never throws, so a ledger problem can't break a customer's order.
// ---------------------------------------------------------------------------
const recordOrderRevenue = async (order) => {
  try {
    await AdminRevenue.updateOne(
      { reference: order.reference },
      {
        $setOnInsert: {
          order: order._id,
          customer: order.customer,
          // order.tax / order.shipping are saved in NAIRA on the order
          taxInKobo: toKobo(order.tax),
          shippingInKobo: toKobo(order.shipping),
          earnedAt: new Date(),
        },
      },
      { upsert: true },
    );
    return true;
  } catch (err) {
    // 11000 = two requests inserted the same reference at once. Already recorded.
    if (err.code === 11000) return true;
    console.error("Record revenue error:", err);
    return false;
  }
};

// ---------------------------------------------------------------------------
// 2) REVERSE: call this when a refund is PROCESSED (e.g. in your Paystack
//    refund webhook). Pass the tax and shipping portion of that refund.
//    - refundRef makes it idempotent (same refund can't apply twice)
//    - amounts are capped so refunds never exceed what was earned
// ---------------------------------------------------------------------------
const applyRefundToRevenue = async ({
  reference, // the order's Paystack reference
  refundRef, // unique id of THIS refund (Paystack refund id or your Refund record id)
  taxRefundedInKobo = 0,
  shippingRefundedInKobo = 0,
}) => {
  try {
    const doc = await AdminRevenue.findOne({ reference });
    if (!doc) return { applied: false, reason: "no revenue row for this order" };

    // Never refund more than is left
    const tax = Math.max(
      0,
      Math.min(taxRefundedInKobo, doc.taxInKobo - doc.taxRefundedInKobo),
    );
    const ship = Math.max(
      0,
      Math.min(
        shippingRefundedInKobo,
        doc.shippingInKobo - doc.shippingRefundedInKobo,
      ),
    );

    const result = await AdminRevenue.updateOne(
      {
        reference,
        refundRefs: { $ne: String(refundRef) }, // not applied before
        // re-check the cap atomically in case two refunds race
        $expr: {
          $and: [
            { $lte: [{ $add: ["$taxRefundedInKobo", tax] }, "$taxInKobo"] },
            {
              $lte: [
                { $add: ["$shippingRefundedInKobo", ship] },
                "$shippingInKobo",
              ],
            },
          ],
        },
      },
      {
        $inc: { taxRefundedInKobo: tax, shippingRefundedInKobo: ship },
        $push: { refundRefs: String(refundRef) },
      },
    );

    return { applied: result.modifiedCount === 1 };
  } catch (err) {
    console.error("Apply refund to revenue error:", err);
    return { applied: false, reason: "error" };
  }
};

// Parse ?from=2026-12-01&to=2026-12-31 (both optional). Returns null if invalid.
const buildDateMatch = (from, to) => {
  const match = {};
  if (from) {
    const d = new Date(from);
    if (isNaN(d)) return null;
    match.$gte = d;
  }
  if (to) {
    const d = new Date(to);
    if (isNaN(d)) return null;
    d.setUTCHours(23, 59, 59, 999); // include the whole "to" day
    match.$lte = d;
  }
  return Object.keys(match).length ? { earnedAt: match } : {};
};

// ---------------------------------------------------------------------------
// 3) READ: GET /admin/revenue/summary?from=&to=
//    Totals plus a per-day breakdown. Admin only (add your admin middleware
//    in the route).
// ---------------------------------------------------------------------------
const getRevenueSummary = async (req, res) => {
  try {
    const match = buildDateMatch(req.query.from, req.query.to);
    if (match === null) {
      return res.status(400).json({ message: "Invalid from/to date" });
    }

    const sums = {
      orders: { $sum: 1 },
      tax: { $sum: "$taxInKobo" },
      taxRefunded: { $sum: "$taxRefundedInKobo" },
      shipping: { $sum: "$shippingInKobo" },
      shippingRefunded: { $sum: "$shippingRefundedInKobo" },
    };

    const [out] = await AdminRevenue.aggregate([
      { $match: match },
      {
        $facet: {
          totals: [{ $group: { _id: null, ...sums } }],
          daily: [
            {
              $group: {
                _id: {
                  $dateToString: { format: "%Y-%m-%d", date: "$earnedAt" },
                },
                ...sums,
              },
            },
            { $sort: { _id: 1 } },
          ],
        },
      },
    ]);

    const shape = (r) => {
      const taxNet = (r.tax || 0) - (r.taxRefunded || 0);
      const shippingNet = (r.shipping || 0) - (r.shippingRefunded || 0);
      return {
        orders: r.orders || 0,
        taxEarned: toNaira(r.tax),
        taxRefunded: toNaira(r.taxRefunded),
        taxNet: toNaira(taxNet),
        shippingNet: toNaira(shippingNet),
        // This is "the admin's income":
        revenueNet: toNaira(
          taxNet + (COUNT_SHIPPING_AS_REVENUE ? shippingNet : 0),
        ),
      };
    };

    res.json({
      ok: true,
      shippingCountedAsRevenue: COUNT_SHIPPING_AS_REVENUE,
      totals: shape(out.totals[0] || {}),
      daily: out.daily.map((d) => ({ date: d._id, ...shape(d) })),
    });
  } catch (err) {
    console.error("Revenue summary error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ---------------------------------------------------------------------------
// 4) READ: GET /admin/revenue?page=1&limit=20&from=&to=
//    The ledger, newest first, so the admin can see each order's tax.
// ---------------------------------------------------------------------------
const getRevenueList = async (req, res) => {
  try {
    const match = buildDateMatch(req.query.from, req.query.to);
    if (match === null) {
      return res.status(400).json({ message: "Invalid from/to date" });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));

    const [rows, total] = await Promise.all([
      AdminRevenue.find(match)
        .sort({ earnedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AdminRevenue.countDocuments(match),
    ]);

    res.json({
      ok: true,
      page,
      limit,
      total,
      items: rows.map((r) => ({
        id: r._id,
        order: r.order,
        reference: r.reference,
        earnedAt: r.earnedAt,
        tax: toNaira(r.taxInKobo),
        taxRefunded: toNaira(r.taxRefundedInKobo),
        taxNet: toNaira(r.taxInKobo - r.taxRefundedInKobo),
        shipping: toNaira(r.shippingInKobo),
      })),
    });
  } catch (err) {
    console.error("Revenue list error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

module.exports = {
  recordOrderRevenue,
  applyRefundToRevenue,
  getRevenueSummary,
  getRevenueList,
};