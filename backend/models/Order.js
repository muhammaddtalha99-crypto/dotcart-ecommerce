const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema(
  {
    orderNo: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    items: [
      {
        _id: false,
        product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
        sku: String,
        name: String,
        price: Number,
        qty: Number,
      },
    ],
    customer: {
      name: { type: String, required: true },
      phone: { type: String, required: true },
      address: { type: String, required: true },
      city: { type: String, required: true },
      note: { type: String, default: '' },
    },
    payment: { type: String, enum: ['cod', 'easypaisa', 'jazzcash', 'bank'], default: 'cod' },
    paymentRef: { type: String, default: '' },
    paymentStatus: { type: String, enum: ['unpaid', 'pending', 'paid'], default: 'unpaid' },
    subtotal: Number,
    shipping: Number,
    total: Number,
    status: {
      type: String,
      enum: ['placed', 'packed', 'shipped', 'delivered', 'cancelled'],
      default: 'placed',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Order', orderSchema);