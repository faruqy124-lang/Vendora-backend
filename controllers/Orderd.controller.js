const mongoose = require("mongoose");
const Order = require("../model/Order.model"); // match your real filename
const User = require("../model/user.model");
const Product = require("../model/Product.model");

// Allowed status moves, so an order can't jump backwards or skip steps
const TRANSITIONS = {
  processing: ["shipped", "cancelled"],
  shipped: ["out_for_delivery", "delivered"],
  out_for_delivery: ["delivered"],
  delivered: [],
  cancelled: [],
  pending_payment: [],
};

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const ADMIN_ORDER_STATUSES = [
  "pending_payment",
  "processing",
  "shipped",
  "out_for_delivery",
  "delivered",
  "cancelled",
];

const ADMIN_PAYMENT_STATUSES = ["pending", "paid", "failed"];

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// GET /orders  (customer: their paid orders)
const getMyOrders = async (req, res) => {
  try {
    const { status } = req.query;
    const filter = { customer: req.userId, paymentStatus: "paid" };
    if (status) filter.status = status;

    const orders = await Order.find(filter).sort({ createdAt: -1 }).lean();
    res.json({ ok: true, count: orders.length, orders });
  } catch (err) {
    console.error("getMyOrders error:", err);
    res.status(500).json({ ok: false, message: "Failed to fetch orders" });
  }
};

// GET /orders/:id  (customer: one of their orders)
const getOrderById = async (req, res) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ ok: false, message: "Invalid order id" });
    }

    const order = await Order.findOne({
      _id: req.params.id,
      customer: req.userId,
    }).lean();

    if (!order) {
      return res.status(404).json({ ok: false, message: "Order not found" });
    }
    res.json({ ok: true, order });
  } catch (err) {
    console.error("getOrderById error:", err);
    res.status(500).json({ ok: false, message: "Failed to fetch order" });
  }
};

// GET /orders/vendor/all  (vendor: paid orders containing their products)
const getVendorOrders = async (req, res) => {
  try {
    const { status } = req.query;
    const filter = { "items.vendor": req.userId, paymentStatus: "paid" };
    if (status) filter.status = status;

    const orders = await Order.find(filter)
      .populate("customer", "firstName lastName email")
      .populate("items.product", "sku")
      .sort({ createdAt: -1 })
      .lean();

    // Show each vendor only their own items
    const vendorId = String(req.userId);
    const result = orders.map((o) => ({
      ...o,
      items: o.items.filter((i) => String(i.vendor) === vendorId),
    }));

    res.json({ ok: true, count: result.length, orders: result });
  } catch (err) {
    console.error("getVendorOrders error:", err);
    res.status(500).json({
      ok: false,
      message: `Failed to fetch orders: ${err.message}`,
    });
  }
};

// GET /orders/admin/management (admin: read-only marketplace order directory)
const getAdminOrderDirectory = async (req, res) => {
  try {
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 100);
    const status = String(req.query.status || "").trim();
    const search = String(req.query.search || "").trim();

    if (status && !ADMIN_ORDER_STATUSES.includes(status)) {
      return res.status(400).json({
        ok: false,
        message: "Invalid order status",
        allowedStatuses: ADMIN_ORDER_STATUSES,
      });
    }

    const filter = {};
    if (status) filter.status = status;

    if (search) {
      const searchRegex = new RegExp(escapeRegex(search), "i");
      const searchTerms = search.split(/\s+/).filter(Boolean);
      const userMatch = {
        $and: searchTerms.map((term) => {
          const termRegex = new RegExp(escapeRegex(term), "i");
          return {
            $or: [
              { firstName: termRegex },
              { lastName: termRegex },
              { email: termRegex },
              { businessName: termRegex },
              { phoneNo: termRegex },
            ],
          };
        }),
      };
      const [matchingCustomers, matchingVendors] = await Promise.all([
        User.find(userMatch).distinct("_id"),
        User.find({ ...userMatch, role: "vendor" }).distinct("_id"),
      ]);

      const searchClauses = [{ reference: searchRegex }];
      if (isValidId(search)) searchClauses.push({ _id: new mongoose.Types.ObjectId(search) });
      if (matchingCustomers.length) searchClauses.push({ customer: { $in: matchingCustomers } });
      if (matchingVendors.length) searchClauses.push({ "items.vendor": { $in: matchingVendors } });
      filter.$or = searchClauses;
    }

    const [orders, matchingTotal, total, statusCounts, paymentCounts] = await Promise.all([
      Order.find(filter)
        .populate("customer", "firstName lastName email phoneNo")
        .populate("items.vendor", "businessName firstName lastName email")
        .populate("items.product", "name sku")
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Order.countDocuments(filter),
      Order.countDocuments(),
      Promise.all(
        ADMIN_ORDER_STATUSES.map(async (value) => [value, await Order.countDocuments({ status: value })]),
      ),
      Promise.all(
        ADMIN_PAYMENT_STATUSES.map(async (value) => [value, await Order.countDocuments({ paymentStatus: value })]),
      ),
    ]);

    res.json({
      ok: true,
      data: orders,
      total: matchingTotal,
      page,
      limit,
      totalPages: Math.ceil(matchingTotal / limit),
      summary: {
        total,
        byStatus: Object.fromEntries(statusCounts),
        byPaymentStatus: Object.fromEntries(paymentCounts),
      },
    });
  } catch (err) {
    console.error("getAdminOrderDirectory error:", err);
    res.status(500).json({ ok: false, message: "Failed to fetch marketplace orders" });
  }
};

// GET /orders/admin/all  (admin: every paid order)
const getAllOrders = async (req, res) => {
  try {
    const { status } = req.query;
    const filter = { paymentStatus: "paid" };
    if (status) filter.status = status;

    const orders = await Order.find(filter)
      .populate("customer", "firstName lastName email")
      .populate("items.vendor", "businessName firstName lastName")
      .sort({ createdAt: -1 })
      .lean();

    res.json({ ok: true, count: orders.length, orders });
  } catch (err) {
    console.error("getAllOrders error:", err);
    res.status(500).json({
      ok: false,
      message: `Failed to fetch orders: ${err.message}`,
    });
  }
};

// PATCH /orders/:id/status  (vendor: move the order forward)
const updateOrderStatus = async (req, res) => {
  try {
    const { status } = req.body;

    if (!isValidId(req.params.id)) {
      return res.status(400).json({ ok: false, message: "Invalid order id" });
    }
    if (!status || !(status in TRANSITIONS)) {
      return res.status(400).json({ ok: false, message: "Invalid status" });
    }

    const order = await Order.findOne({
      _id: req.params.id,
      "items.vendor": req.userId,
      paymentStatus: "paid",
    });

    if (!order) {
      return res.status(404).json({ ok: false, message: "Order not found" });
    }

    if (!TRANSITIONS[order.status].includes(status)) {
      return res.status(400).json({
        ok: false,
        message: `Cannot move order from "${order.status}" to "${status}"`,
      });
    }

    order.status = status;
    order.statusHistory.push({ status });
    await order.save();
    await order.populate("items.product", "sku");

    res.json({ ok: true, order });
  } catch (err) {
    console.error("updateOrderStatus error:", err);
    res.status(500).json({ ok: false, message: "Failed to update order" });
  }
};

// PATCH /orders/:id/cancel  (customer: only while still processing)
const cancelMyOrder = async (req, res) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ ok: false, message: "Invalid order id" });
    }

    const order = await Order.findOne({
      _id: req.params.id,
      customer: req.userId,
    });

    if (!order) {
      return res.status(404).json({ ok: false, message: "Order not found" });
    }
    if (order.status !== "processing") {
      return res.status(400).json({
        ok: false,
        message: "Only orders that are still processing can be cancelled",
      });
    }

    order.status = "cancelled";
    order.statusHistory.push({ status: "cancelled" });
    await order.save();

    // NOTE: restore stock and issue a refund via Paystack here if needed
    res.json({ ok: true, order });
  } catch (err) {
    console.error("cancelMyOrder error:", err);
    res.status(500).json({ ok: false, message: "Failed to cancel order" });
  }
};

const DAY_MS = 24 * 60 * 60 * 1000;

// GET /orders/admin/stats
const getOrderStats = async (req, res) => {
  try {
    const CHART_DAYS = 90;

    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setTime(start.getTime() - (CHART_DAYS - 1) * DAY_MS);

    const d30 = new Date(Date.now() - 30 * DAY_MS);
    const d60 = new Date(Date.now() - 60 * DAY_MS);

    // Paid orders that were not cancelled
    const active = { paymentStatus: "paid", status: { $ne: "cancelled" } };

    const [paid, totalAgg, daily, windows] = await Promise.all([
      Order.countDocuments({ paymentStatus: "paid" }),

      // All-time revenue
      Order.aggregate([
        { $match: active },
        { $group: { _id: null, revenue: { $sum: "$total" } } },
      ]),

      // Revenue and order count for each day of the last 90 days
      Order.aggregate([
        { $match: { ...active, createdAt: { $gte: start } } },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$createdAt",
                timezone: "Africa/Lagos",
              },
            },
            revenue: { $sum: "$total" },
            orders: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),

      // Last 30 days vs the 30 days before, for the trend arrows
      Order.aggregate([
        { $match: { ...active, createdAt: { $gte: d60 } } },
        {
          $group: {
            _id: {
              $cond: [{ $gte: ["$createdAt", d30] }, "current", "previous"],
            },
            revenue: { $sum: "$total" },
            orders: { $sum: 1 },
          },
        },
      ]),
    ]);

    const win = (key) => {
      const row = windows.find((w) => w._id === key);
      return { revenue: row?.revenue || 0, orders: row?.orders || 0 };
    };

    res.json({
      ok: true,
      data: {
        paid,
        revenue: totalAgg[0]?.revenue || 0,
        daily: daily.map((d) => ({
          date: d._id,
          revenue: d.revenue,
          orders: d.orders,
        })),
        last30: win("current"),
        prev30: win("previous"),
      },
    });
  } catch (err) {
    console.error("getOrderStats error:", err);
    res.status(500).json({ ok: false, message: err.message });
  }
};

// GET /orders/admin/product-earnings
// Orders are the source of truth: each order reference is unique, and only
// paid, non-cancelled line items contribute. Fully cancelled/refunded items
// are omitted, so a delayed or repeated refund webhook cannot double count.
const getAdminProductEarnings = async (_req, res) => {
  try {
    const orders = await Order.find({ paymentStatus: "paid", status: { $ne: "cancelled" } })
      .select("items")
      .lean();
    const productIds = [...new Set(orders.flatMap((order) => order.items
      .map((item) => item.product).filter(Boolean).map(String)))];
    const products = await Product.find({ _id: { $in: productIds } })
      .select("name images vendor")
      .populate("vendor", "businessName firstName lastName")
      .lean();
    const productById = new Map(products.map((product) => [String(product._id), product]));
    const earnings = new Map();

    for (const order of orders) {
      for (const item of order.items || []) {
        if (item.itemStatus === "cancelled" || !item.product) continue;
        const id = String(item.product);
        const product = productById.get(id);
        const row = earnings.get(id) || {
          id,
          name: item.name || product?.name || "Product",
          image: item.image || product?.images?.[0]?.url || "",
          vendor: product?.vendor?.businessName || [product?.vendor?.firstName, product?.vendor?.lastName].filter(Boolean).join(" ") || "Vendor",
          unitsSold: 0,
          amount: 0,
        };
        const quantity = Math.max(0, Number(item.quantity) || 0);
        row.unitsSold += quantity;
        row.amount += (Number(item.price) || 0) * quantity;
        earnings.set(id, row);
      }
    }

    res.json({ ok: true, data: [...earnings.values()].sort((a, b) => b.amount - a.amount) });
  } catch (error) {
    console.error("getAdminProductEarnings error:", error);
    res.status(500).json({ ok: false, message: "Failed to fetch product earnings" });
  }
};

module.exports = {
  getMyOrders,
  getOrderById,
  getVendorOrders,
  getAdminOrderDirectory,
  getAllOrders,
  updateOrderStatus,
  cancelMyOrder,
  getOrderStats,
  getAdminProductEarnings,
};
