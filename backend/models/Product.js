const mongoose = require("mongoose");

const CATEGORIES = ["Boards", "Sensors", "Desk", "Audio", "Carry"];

const productSchema = new mongoose.Schema(
  {
    sku: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true },
    tagline: { type: String, default: "" },
    description: { type: String, default: "" },
    category: { type: String, enum: CATEGORIES, required: true },
    price: { type: Number, required: true, min: 0 },
    oldPrice: { type: Number, default: 0 },
    stock: { type: Number, required: true, min: 0, default: 0 },
    image: { type: String, default: "" },
    accent: { type: String, default: "#ff5a1f" },
    specs: [{ _id: false, k: String, v: String }],
    tags: [String],
    featured: { type: Boolean, default: false },
    rating: { type: Number, default: 4.5, min: 0, max: 5 },
    sold: { type: Number, default: 0 },
  },
  { timestamps: true },
);

const Product = mongoose.model("Product", productSchema);
Product.CATEGORIES = CATEGORIES; // so routes can use Product.CATEGORIES

module.exports = Product;
