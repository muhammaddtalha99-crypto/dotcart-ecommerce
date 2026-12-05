const express = require('express');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const { protect, adminOnly } = require('../middleware/auth');
const { asyncHandler, httpError } = require('../middleware/error');

const router = express.Router();
const CATEGORIES = Product.CATEGORIES;

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const SORTS = {
  new: { createdAt: -1 },
  popular: { sold: -1 },
  'price-asc': { price: 1 },
  'price-desc': { price: -1 },
  rating: { rating: -1 },
};

// GET /api/products?q=&category=&min=&max=&sort=&page=&limit=&featured=
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { q, category, min, max, sort = 'new', featured, inStock } = req.query;
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(parseInt(req.query.limit) || 12, 50);

    const filter = {};
    if (q && q.trim()) {
      const rx = new RegExp(escapeRegex(q.trim()), 'i');
      filter.$or = [{ name: rx }, { tagline: rx }, { category: rx }, { tags: rx }, { sku: rx }];
    }
    if (category && CATEGORIES.includes(category)) filter.category = category;
    if (min || max) {
      filter.price = {};
      if (min) filter.price.$gte = Number(min);
      if (max) filter.price.$lte = Number(max);
    }
    if (featured === 'true') filter.featured = true;
    if (inStock === 'true') filter.stock = { $gt: 0 };

    const [items, total] = await Promise.all([
      Product.find(filter)
        .sort(SORTS[sort] || SORTS.new)
        .skip((page - 1) * limit)
        .limit(limit),
      Product.countDocuments(filter),
    ]);

    res.json({ items, total, page, pages: Math.max(Math.ceil(total / limit), 1) });
  })
);

// GET /api/products/meta -> categories with counts + price range (for filters UI)
router.get(
  '/meta',
  asyncHandler(async (req, res) => {
    const [cats, range] = await Promise.all([
      Product.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]),
      Product.aggregate([{ $group: { _id: null, min: { $min: '$price' }, max: { $max: '$price' } } }]),
    ]);
    res.json({
      categories: CATEGORIES.map((c) => ({
        name: c,
        count: (cats.find((x) => x._id === c) || {}).count || 0,
      })),
      price: { min: range[0] ? range[0].min : 0, max: range[0] ? range[0].max : 0 },
    });
  })
);

// GET /api/products/stock?ids=a,b,c -> live stock + price for cart items
router.get(
  '/stock',
  asyncHandler(async (req, res) => {
    const ids = String(req.query.ids || '')
      .split(',')
      .filter((id) => mongoose.isValidObjectId(id))
      .slice(0, 50);
    const found = await Product.find({ _id: { $in: ids } }).select('_id stock price');
    res.json(found);
  })
);

// GET /api/products/:idOrSlug
router.get(
  '/:idOrSlug',
  asyncHandler(async (req, res) => {
    const { idOrSlug } = req.params;
    const product = mongoose.isValidObjectId(idOrSlug)
      ? await Product.findById(idOrSlug)
      : await Product.findOne({ slug: idOrSlug });
    if (!product) throw httpError(404, 'Product not found');
    const related = await Product.find({ category: product.category, _id: { $ne: product._id } }).limit(4);
    res.json({ product, related });
  })
);

// ---------- admin ----------
router.post(
  '/',
  protect,
  adminOnly,
  asyncHandler(async (req, res) => {
    const product = await Product.create(req.body);
    res.status(201).json(product);
  })
);

router.put(
  '/:id',
  protect,
  adminOnly,
  asyncHandler(async (req, res) => {
    const product = await Product.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!product) throw httpError(404, 'Product not found');
    res.json(product);
  })
);

// PATCH /api/products/:id/stock  { delta: +10 | -3 }
// adds/removes stock atomically, so it never overwrites an order placed at the same moment
router.patch(
  '/:id/stock',
  protect,
  adminOnly,
  asyncHandler(async (req, res) => {
    const delta = Math.trunc(Number(req.body.delta));
    if (!delta) throw httpError(400, 'Delta must be a non-zero whole number');
    const product = await Product.findOneAndUpdate(
      { _id: req.params.id, stock: { $gte: delta < 0 ? -delta : 0 } }, // never go below 0
      { $inc: { stock: delta } },
      { new: true }
    );
    if (!product) throw httpError(400, 'Stock cannot go below 0');
    res.json(product);
  })
);

router.delete(
  '/:id',
  protect,
  adminOnly,
  asyncHandler(async (req, res) => {
    const product = await Product.findByIdAndDelete(req.params.id);
    if (!product) throw httpError(404, 'Product not found');
    res.json({ message: 'Product deleted' });
  })
);

module.exports = router;