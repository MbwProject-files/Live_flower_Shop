const express = require('express');
const router = express.Router();
const Order = require('../models/Order');
const OrderItem = require('../models/OrderItem');
const Product = require('../models/Product');
const Cart = require('../models/Cart');
const CartItem = require('../models/CartItem');
const auth = require('../middleware/auth');
const sequelize = require('../config/database');
const { Op } = require('sequelize');

const { verifyAdmin } = require('../middleware/adminAuth');

// Place Order & Reduce Stock (Supports both Guest and Logged-in)
router.post('/place', auth, async (req, res) => {
  const { 
    items, 
    totalAmount, 
    paymentMethod,
    paymentId,
    customerInfo,
    shippingAddress, 
    deliveryMethod,
    deliveryDate,
    timeSlot,
    giftMessage,
    occasionType,
    orderNotes,
    sessionId 
  } = req.body;

  // Identify Customer from Authentication Middleware
  const userId = req.user ? req.user.id : null;

  const transaction = await sequelize.transaction();

  try {
    if (!items || items.length === 0) {
        throw new Error("No botanical items detected in your registry.");
    }

    // Data Normalization
    const normalizedPaymentMethod = paymentMethod?.toUpperCase() === 'COD' ? 'COD' : 'Online';
    const normalizedDeliveryDate = (deliveryDate && deliveryDate !== '' && deliveryDate !== 'Invalid date') ? deliveryDate : null;

    console.log(`[Order API] Processing order for ${userId ? 'User '+userId : 'Guest'}. Payment: ${normalizedPaymentMethod}`);

    // 1. Stock Validation & Price Locking
    let calculatedTotal = 0;
    for (const item of items) {
      const product = await Product.findByPk(item.id, { transaction });
      if (!product) {
        throw new Error(`Archived specimen #${item.id} no longer exists.`);
      }
      if (product.stock < item.quantity) {
        throw new Error(`Insufficent stock for '${product.name}'. Remaining: ${product.stock}`);
      }
      
      const priceVal = parseFloat(product.price.toString().replace(/[^0-9.]/g, '')) || 0;
      let itemExtra = 0;
      if (item.options?.chocolates) {
        const match = item.options.chocolates.match(/\+(\d+\.\d+)/);
        if (match) itemExtra += parseFloat(match[1]);
      }
      if (item.options?.stuffedAnimal) {
        const match = item.options.stuffedAnimal.match(/\+(\d+\.\d+)/);
        if (match) itemExtra += parseFloat(match[1]);
      }
      calculatedTotal += (priceVal + itemExtra) * item.quantity;
    }

    const shipping = deliveryMethod === 'pickup' ? 0 : (calculatedTotal > 99 ? 0 : 15);
    const tax = calculatedTotal * 0.08;
    const finalTotal = calculatedTotal + shipping + tax;

    const custName = customerInfo?.name || req.body.name || (req.body.firstName ? `${req.body.firstName} ${req.body.lastName || ''}` : null);
    const custEmail = customerInfo?.email || req.body.email || null;
    const custPhone = customerInfo?.phone || req.body.phone || null;

    // 3. Create Order dossier
    const order = await Order.create({
      customer_id: userId,
      customer_name: custName,
      customer_email: custEmail,
      customer_phone: custPhone,
      total_amount: finalTotal,
      payment_method: normalizedPaymentMethod,
      payment_status: normalizedPaymentMethod === 'COD' ? 'pending' : (paymentId ? 'paid' : 'pending'),
      payment_id: paymentId,
      shipping_address: shippingAddress?.address,
      shipping_city: shippingAddress?.city,
      shipping_zip: shippingAddress?.zip,
      delivery_method: deliveryMethod,
      delivery_date: normalizedDeliveryDate,
      time_slot: timeSlot,
      gift_message: giftMessage,
      occasion_type: occasionType,
      order_notes: orderNotes,
      status: 'placed'
    }, { transaction });

    // 3. Create OrderItems & Reduce Stock
    for (const item of items) {
      const product = await Product.findByPk(item.id, { transaction });
      
      await OrderItem.create({
        order_id: order.id,
        product_id: item.id,
        name: item.name,
        price: parseFloat(product.price.toString().replace(/[^0-9.]/g, '')) || 0,
        quantity: item.quantity,
        options: item.options,
        image: item.image
      }, { transaction });

      await product.update({ stock: product.stock - item.quantity }, { transaction });
    }

    if (userId || sessionId) {
      const cartWhere = userId ? { customer_id: userId, status: 'active' } : { session_id: sessionId, status: 'active' };
      const cart = await Cart.findOne({ where: cartWhere, transaction });
      if (cart) {
        await CartItem.destroy({ where: { cart_id: cart.id }, transaction });
      }
    }

    await transaction.commit();
    res.status(201).json({ 
      message: 'Order archived successfully', 
      orderId: order.id,
      total: finalTotal 
    });

  } catch (error) {
    if (transaction) await transaction.rollback();
    console.error('[Order API] CLINICAL FAILURE:', {
        message: error.message,
        stack: error.stack,
        payload: req.body
    });
    res.status(500).json({ 
        message: 'Order Processing Failed', 
        error: error.message,
        tip: 'Check if all specimens are in stock and delivery date is valid.'
    });
  }
});

// ADMIN ROUTES
// Get all orders with filters
router.get('/admin/all', verifyAdmin, async (req, res) => {
  const { status, dateFrom, dateTo } = req.query;
  const where = {};
  
  if (status && status !== 'all') where.status = status;
  if (dateFrom || dateTo) {
    where.created_at = {};
    if (dateFrom) where.created_at[Op.gte] = new Date(dateFrom);
    if (dateTo) where.created_at[Op.lte] = new Date(dateTo);
  }

  try {
    const orders = await Order.findAll({
      where,
      include: [{ model: OrderItem, as: 'items' }],
      order: [['created_at', 'DESC']]
    });
    res.json(orders);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching orders' });
  }
});

// Update order status
router.patch('/admin/:id/status', verifyAdmin, async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  try {
    const order = await Order.findByPk(id);
    if (!order) return res.status(404).json({ message: 'Order not found' });
    
    await order.update({ status });
    res.json({ message: `Order status updated to ${status}`, order });
  } catch (error) {
    res.status(500).json({ message: 'Error updating order status' });
  }
});

// Get User's Orders
router.get('/my-orders', auth, async (req, res) => {
  const userId = req.user.id;
  try {
    const orders = await Order.findAll({
      where: { customer_id: userId },
      include: [{ model: OrderItem, as: 'items' }],
      order: [['created_at', 'DESC']]
    });
    res.json(orders);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching orders' });
  }
});

module.exports = router;

