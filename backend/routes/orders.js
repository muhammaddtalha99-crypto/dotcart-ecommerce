const express = require("express");
const Order = require("../models/Order");
const Product = require("../models/Product");
const { protect, optionalAuth, adminOnly } = require("../middleware/auth");
const { asyncHandler, httpError } = require("../middleware/error");

const router = express.Router();

const FREE_SHIPPING_OVER = 15000;
const SHIPPING_FEE = 250;

const makeOrderNo = () =>
  "DC-" +
  Date.now().toString(36).toUpperCase().slice(-5) +
  Math.floor(100 + Math.random() * 900);

const PAY_METHODS = ["cod", "easypaisa", "jazzcash", "bank"];
const digits = (s) => String(s || "").replace(/\D/g, "");

// find an order by order number + phone (last 10 digits must match)
const findByNoAndPhone = async (orderNo, phone) => {
  const no = String(orderNo || "")
    .trim()
    .toUpperCase();
  const ph = digits(phone);
  const order = ph.length >= 10 ? await Order.findOne({ orderNo: no }) : null;
  if (!order || digits(order.customer.phone).slice(-10) !== ph.slice(-10))
    throw httpError(
      404,
      "No order found with that order number and phone number",
    );
  return order;
};

// POST /api/orders (guest or logged in)
router.post(
  "/",
  optionalAuth,
  asyncHandler(async (req, res) => {
    const { items, customer, payment = "cod", paymentRef = "" } = req.body;

    if (!PAY_METHODS.includes(payment))
      throw httpError(400, "Invalid payment method");

    if (payment !== "cod" && String(paymentRef).trim().length < 6)
      throw httpError(400, "Enter the transaction ID of your payment");

    if (!Array.isArray(items) || items.length === 0)
      throw httpError(400, "Your cart is empty");
    const { name, phone, address, city } = customer || {};
    if (!name || !phone || !address || !city)
      throw httpError(400, "Please fill in all delivery details");
    if (!/^[0-9+\-\s]{10,15}$/.test(phone))
      throw httpError(400, "Enter a valid phone number");

    const reserved = []; // for rollback
    const lines = [];

    try {
      for (const it of items) {
        const qty = Math.floor(Number(it.qty));
        if (!it.product || !qty || qty < 1)
          throw httpError(400, "Invalid cart item");

        // atomic: only decrement if enough stock remains
        const product = await Product.findOneAndUpdate(
          { _id: it.product, stock: { $gte: qty } },
          { $inc: { stock: -qty, sold: qty } },
          { new: true },
        );
        if (!product) {
          const exists = await Product.findById(it.product);
          throw httpError(
            409,
            exists
              ? `Only ${exists.stock} left of "${exists.name}"`
              : "A product in your cart no longer exists",
          );
        }
        reserved.push({ id: product._id, qty });
        // price always comes from the database, never from the client
        lines.push({
          product: product._id,
          sku: product.sku,
          name: product.name,
          price: product.price,
          qty,
        });
      }
    } catch (err) {
      // put stock back for anything already reserved
      await Promise.all(
        reserved.map((r) =>
          Product.updateOne(
            { _id: r.id },
            { $inc: { stock: r.qty, sold: -r.qty } },
          ),
        ),
      );
      throw err;
    }

    const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
    const shipping = subtotal >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;

    const order = await Order.create({
      orderNo: makeOrderNo(),
      user: req.user ? req.user._id : null,
      items: lines,
      customer: { name, phone, address, city, note: customer.note || "" },
      subtotal,
      shipping,
      total: subtotal + shipping,

      payment,
      paymentRef: payment === "cod" ? "" : String(paymentRef).trim(),
      paymentStatus: payment === "cod" ? "unpaid" : "pending",
    });

    res.status(201).json(order);
  }),
);

// GET /api/orders/track?orderNo=&phone=   (no login needed)
router.get(
  '/track',
  asyncHandler(async (req, res) => {
    res.json(await findByNoAndPhone(req.query.orderNo, req.query.phone));
  })
);

// PATCH /api/orders/claim  { orderNo, phone }  -> attach a guest order to the logged-in account
router.patch(
  '/claim',
  protect,
  asyncHandler(async (req, res) => {
    const order = await findByNoAndPhone(req.body.orderNo, req.body.phone);
    if (order.user && String(order.user) !== String(req.user._id))
      throw httpError(403, 'This order already belongs to another account');
    order.user = req.user._id;
    await order.save();
    res.json(order);
  })
);

// GET /api/orders/mine
router.get(
  "/mine",
  protect,
  asyncHandler(async (req, res) => {
    const orders = await Order.find({ user: req.user._id }).sort({
      createdAt: -1,
    });
    res.json(orders);
  }),
);

// ---------- admin ----------
router.get(
  "/stats",
  protect,
  adminOnly,
  asyncHandler(async (req, res) => {
    const [orders, revenue, products, lowStock] = await Promise.all([
      Order.countDocuments(),
      Order.aggregate([
        { $match: { status: { $ne: "cancelled" } } },
        { $group: { _id: null, total: { $sum: "$total" } } },
      ]),
      Product.countDocuments(),
      Product.countDocuments({ stock: { $lte: 5 } }),
    ]);
    res.json({
      orders,
      revenue: revenue[0] ? revenue[0].total : 0,
      products,
      lowStock,
    });
  }),
);

router.get(
  "/",
  protect,
  adminOnly,
  asyncHandler(async (req, res) => {
    res.json(await Order.find().sort({ createdAt: -1 }).limit(100));
  }),
);

router.patch(
  "/:id",
  protect,
  adminOnly,
  asyncHandler(async (req, res) => {
    if (!req.body.status) throw httpError(400, "Status is required");

    const order = await Order.findById(req.params.id);
    if (!order) throw httpError(404, "Order not found");
    if (order.status === "cancelled")
      throw httpError(400, "Cancelled orders cannot be changed");

    order.status = req.body.status;
    // admin verified the transfer by packing it; COD is paid on delivery
    if (['packed', 'shipped', 'delivered'].includes(order.status) && order.payment !== 'cod')
      order.paymentStatus = 'paid';

    if (order.status === 'delivered')
      order.paymentStatus = 'paid';
    await order.save(); // also checks the status is one of the allowed values

    // cancelling puts the stock back on the shelf
    if (order.status === "cancelled") {
      await Promise.all(
        order.items.map((i) =>
          Product.updateOne(
            { _id: i.product },
            { $inc: { stock: i.qty, sold: -i.qty } },
          ),
        ),
      );
    }

    res.json(order);
  }),
);

module.exports = router;
