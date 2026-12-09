// APK Creator Pro backend — local .env support + trusted Razorpay/Firebase flow.
// Local: copy .env.example to .env and fill only the explicitly marked values.
require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const cors = require('cors');
const admin = require('firebase-admin');
const Razorpay = require('razorpay');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const projectId = process.env.FIREBASE_PROJECT_ID || 'login-page-ea453';
const databaseURL = (process.env.FIREBASE_DATABASE_URL || '').trim().replace(/\/$/, '');
const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000,https://mayuresh-300.github.io')
  .split(',').map(s => s.trim()).filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    // Requests from same-origin scripts and command-line health checks may have no Origin header.
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Origin not included in ALLOWED_ORIGINS'));
  },
  allowedHeaders: ['Content-Type', 'Authorization'],
  methods: ['GET', 'POST', 'OPTIONS']
}));
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, '.')));

let database = null;
let firebaseAdminError = null;
let razorpay = null;
let razorpayConfigError = null;
const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();

// Accept either a local service-account file or a hosting secret containing the full JSON.
try {
  if (!databaseURL) throw new Error('FIREBASE_DATABASE_URL is missing in .env/environment.');
  let credential;
  const serviceAccountJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  const serviceAccountPath = (process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim();
  if (serviceAccountJson) {
    let serviceAccount;
    try { serviceAccount = JSON.parse(serviceAccountJson); }
    catch (_) { throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON. Use the full service-account JSON or use FIREBASE_SERVICE_ACCOUNT_PATH locally.'); }
    credential = admin.credential.cert(serviceAccount);
  } else if (serviceAccountPath) {
    const absolutePath = path.isAbsolute(serviceAccountPath) ? serviceAccountPath : path.resolve(__dirname, serviceAccountPath);
    if (!fs.existsSync(absolutePath)) throw new Error(`Firebase service-account file not found at ${absolutePath}`);
    credential = admin.credential.cert(require(absolutePath));
  } else {
    throw new Error('Missing Firebase Admin credentials. Set FIREBASE_SERVICE_ACCOUNT_PATH=./serviceAccountKey.json or FIREBASE_SERVICE_ACCOUNT_JSON.');
  }
  if (!admin.apps.length) admin.initializeApp({ credential, databaseURL, projectId });
  database = admin.database();
  console.log('[config] Firebase Admin initialized for project ' + projectId);
} catch (error) {
  firebaseAdminError = error.message;
  console.error('[config] Firebase Admin is not configured: ' + firebaseAdminError);
}

if (keyId && keySecret) {
  if (!keyId.startsWith('rzp_test_') && !keyId.startsWith('rzp_live_')) {
    razorpayConfigError = 'RAZORPAY_KEY_ID format is invalid. Copy the Key ID (not the Key Secret) from Razorpay Dashboard > Account & Settings > API Keys. It normally starts with rzp_test_ or rzp_live_.';
    console.error('[config] ' + razorpayConfigError);
  } else {
    try {
      razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
      console.log('[config] Razorpay SDK initialized. Key ID prefix indicates ' + (keyId.startsWith('rzp_test_') ? 'Test Mode' : 'Live Mode') + '. This does not independently prove the secret matches.');
    } catch (error) {
      razorpayConfigError = 'Could not initialize Razorpay SDK. Check RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.';
      console.error('[config] ' + razorpayConfigError, error.message);
    }
  }
} else {
  razorpayConfigError = !keyId && !keySecret
    ? 'Both RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are missing.'
    : !keyId ? 'RAZORPAY_KEY_ID is missing. A secret alone cannot initialize Checkout or the Razorpay API.'
      : 'RAZORPAY_KEY_SECRET is missing.';
  console.error('[config] Razorpay is not configured: ' + razorpayConfigError);
}

// Prices are controlled only by this backend, never accepted from browser input.
const PRODUCTS = {
  gold_plan: { type: 'subscription', name: 'Gold Monthly', firstAmount: 1900, repeatAmount: 9900, dailyLimit: 10, durationDays: 30, currency: 'INR' },
  gold_3month: { type: 'subscription', name: 'Gold Quarterly', amount: 29900, dailyLimit: 10, durationDays: 90, currency: 'INR' },
  gold_yearly: { type: 'subscription', name: 'Gold Yearly', amount: 69900, dailyLimit: 10, durationDays: 365, currency: 'INR' },
  pass_1day: { type: 'subscription', name: '1-Day Pass', amount: 900, dailyLimit: 200, durationDays: 1, currency: 'INR' },
  monthly_unlimited: { type: 'subscription', name: 'Monthly Platinum', amount: 19900, dailyLimit: 200, durationDays: 30, currency: 'INR' },
  yearly_pass: { type: 'subscription', name: 'Yearly Platinum', amount: 89900, dailyLimit: 200, durationDays: 365, currency: 'INR' },
  lifetime_access: { type: 'subscription', name: 'Lifetime Access', amount: 499900, dailyLimit: 200, durationDays: 36500, currency: 'INR' },
  credits_10: { type: 'credits', name: 'Starter Top-up', amount: 900, credits: 10, currency: 'INR' },
  credits_30: { type: 'credits', name: 'Builder Pack', amount: 1990, credits: 30, currency: 'INR' },
  credits_100: { type: 'credits', name: 'Power Pack', amount: 4990, credits: 100, currency: 'INR' },
  credits_250: { type: 'credits', name: 'Studio Pack', amount: 9990, credits: 250, currency: 'INR' }
};

function healthState() {
  const missing = [];
  if (!databaseURL) missing.push('FIREBASE_DATABASE_URL');
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_PATH && !process.env.GOOGLE_APPLICATION_CREDENTIALS && !process.env.FIREBASE_SERVICE_ACCOUNT_JSON) missing.push('FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_SERVICE_ACCOUNT_JSON');
  if (!keyId) missing.push('RAZORPAY_KEY_ID');
  if (!keySecret) missing.push('RAZORPAY_KEY_SECRET');
  return {
    website: 'online',
    firebaseAdmin: !!database,
    firebaseProjectId: projectId,
    firebaseDatabaseUrlConfigured: !!databaseURL,
    razorpayConfigured: !!razorpay,
    razorpayMode: !razorpay ? 'not-configured' : keyId.startsWith('rzp_test_') ? 'test' : keyId.startsWith('rzp_live_') ? 'live' : 'unknown-or-not-configured',
    razorpayKeyIdPrefixValid: keyId.startsWith('rzp_test_') || keyId.startsWith('rzp_live_'),
    razorpayKeyIdHint: keyId ? keyId.slice(0, Math.min(9, keyId.length)) + '…' : null,
    missingConfiguration: missing,
    configurationErrors: [firebaseAdminError, razorpayConfigError].filter(Boolean)
  };
}

app.get('rzp_test_U4fzjDQVLPkzcX', (_req, res) => {
  const state = healthState();
  res.status(state.firebaseAdmin && state.razorpayConfigured ? 200 : 503).json(state);
});
app.get('/api/info', (_req, res) => res.json({ status: 'online', server: 'APK Creator Pro secure backend', projectId, time: Date.now() }));

async function requireAuthenticatedUser(req, res, next) {
  if (!admin.apps.length) return res.status(503).json({ success: false, message: 'Firebase Admin is not configured. Check rzp_test_U4fzjDQVLPkzcX and .env.' });
  const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  if (!match) return res.status(401).json({ success: false, message: 'Sign in with Google before purchasing.' });
  try { req.firebaseUser = await admin.auth().verifyIdToken(match[1]); next(); }
  catch (error) { console.warn('Invalid Firebase ID token:', error.code || error.message); res.status(401).json({ success: false, message: 'Firebase login token is invalid or expired. Sign out and sign in again.' }); }
}
function paymentReady(res) {
  if (!database) { res.status(503).json({ success: false, message: 'Firebase Admin is unavailable. Check rzp_test_U4fzjDQVLPkzcX and Firebase .env settings.' }); return false; }
  if (!razorpay) { res.status(503).json({ success: false, message: razorpayConfigError || 'Razorpay is not configured. Set a matching Key ID and Key Secret.' }); return false; }
  return true;
}

app.post('/api/orders', requireAuthenticatedUser, async (req, res) => {
  if (!paymentReady(res)) return;
  try {
    const productId = String(req.body.product_id || '');
    const product = PRODUCTS[productId];
    if (!product) return res.status(400).json({ success: false, message: 'Unknown product ID.' });
    let amount = product.amount;
    if (productId === 'gold_plan') {
      const snap = await database.ref(`users/${req.firebaseUser.uid}/payments`).once('value');
      const prior = Object.values(snap.val() || {}).filter(p => p && p.verified === true && p.status === 'paid' && p.product_id === 'gold_plan').length;
      amount = prior === 0 ? product.firstAmount : product.repeatAmount;
    }
    const order = await razorpay.orders.create({
      amount, currency: product.currency,
      receipt: `${productId}_${req.firebaseUser.uid.slice(0, 8)}_${Date.now()}`.slice(0, 40),
      notes: { uid: req.firebaseUser.uid, product_id: productId }
    });
    await database.ref(`paymentOrders/${order.id}`).set({
      uid: req.firebaseUser.uid, product_id: productId, amount, currency: product.currency,
      status: 'created', createdAt: admin.database.ServerValue.TIMESTAMP
    });
    res.json({ success: true, order_id: order.id, amount, currency: product.currency, key_id: keyId, product_id: productId });
  } catch (error) {
    console.error('Order creation failed:', { statusCode: error.statusCode || null, code: error.error && error.error.code || error.code || null, description: error.error && error.error.description || error.description || error.message || 'Unknown Razorpay error' });
    const detail = error.error && error.error.description || error.description;
    res.status(502).json({ success: false, message: detail ? `Razorpay rejected the order: ${detail}` : 'Razorpay rejected the order. Check server terminal for the safe error code, and confirm the Key ID and Key Secret are a matching pair from the same mode.' });
  }
});

app.post('/api/payments/verify', requireAuthenticatedUser, async (req, res) => {
  if (!paymentReady(res)) return;
  const paymentId = String(req.body.razorpay_payment_id || '');
  const orderId = String(req.body.razorpay_order_id || '');
  const signature = String(req.body.razorpay_signature || '');
  if (!paymentId || !orderId || !signature) return res.status(400).json({ success: false, message: 'Missing Razorpay verification fields.' });
  const expected = crypto.createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex');
  const left = Buffer.from(expected); const right = Buffer.from(signature);
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return res.status(400).json({ success: false, message: 'Razorpay payment signature verification failed.' });
  try {
    const orderSnapshot = await database.ref(`paymentOrders/${orderId}`).once('value');
    const orderRecord = orderSnapshot.val();
    if (!orderRecord || orderRecord.uid !== req.firebaseUser.uid) return res.status(403).json({ success: false, message: 'Payment order does not belong to the signed-in account.' });
    const product = PRODUCTS[orderRecord.product_id];
    if (!product) return res.status(400).json({ success: false, message: 'Product configuration for this order is missing.' });
    const payment = await razorpay.payments.fetch(paymentId);
    if (payment.order_id !== orderId || Number(payment.amount) !== Number(orderRecord.amount) || payment.currency !== orderRecord.currency || payment.status !== 'captured') {
      return res.status(409).json({ success: false, message: 'Payment is not captured or its order/amount/currency does not match. No account benefits were applied.' });
    }
    const userRef = database.ref(`users/${req.firebaseUser.uid}`);
    let wasDuplicate = false;
    const transaction = await userRef.transaction(current => {
      current = current || {};
      current.payments = current.payments || {};
      if (current.payments[paymentId] && current.payments[paymentId].verified === true) { wasDuplicate = true; return current; }
      const now = Date.now();
      current.payments[paymentId] = { payment_id: paymentId, order_id: orderId, product_id: orderRecord.product_id, amount: Number(orderRecord.amount), currency: orderRecord.currency, status: 'paid', verified: true, created_at: now, user_email: req.firebaseUser.email || '' };
      if (product.type === 'credits') {
        current.credits = current.credits || {};
        current.credits.balance = Math.max(0, Number(current.credits.balance) || 0) + Number(product.credits);
        current.credits.transactions = current.credits.transactions || {};
        current.credits.transactions[paymentId] = { type: 'purchase', credits: Number(product.credits), amount: Number(orderRecord.amount), created_at: now, payment_id: paymentId };
      } else {
        const oldSub = current.subscription || {};
        const oldExpiry = Number(oldSub.subscription_expires_at) || 0;
        const base = Math.max(now, oldExpiry);
        current.subscription = {
          plan_type: product.name,
          subscription_expires_at: base + Number(product.durationDays) * 86400000,
          daily_build_limit: Number(product.dailyLimit), payment_id: paymentId,
          user_email: req.firebaseUser.email || '', product_id: orderRecord.product_id, updated_at: now
        };
      }
      return current;
    }, undefined, false);
    if (!transaction.committed) return res.status(500).json({ success: false, message: 'Firebase did not commit the verified purchase. Contact support with your payment ID.' });
    await database.ref(`paymentOrders/${orderId}`).update({ status: 'paid', payment_id: paymentId, verifiedAt: admin.database.ServerValue.TIMESTAMP });
    const message = wasDuplicate ? 'This payment was already processed; it was not credited twice.' : product.type === 'credits' ? `${product.credits} verified build credits added to your Firebase account.` : `${product.name} verified and saved to your Firebase account.`;
    res.json({ success: true, duplicate: wasDuplicate, message });
  } catch (error) {
    console.error('Payment verification/storage failed:', error.statusCode || error.message);
    res.status(502).json({ success: false, message: 'Could not verify/store this payment. No success was reported; contact support with the payment ID.' });
  }
});

app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));
function getLocalIpAddresses() {
  const interfaces = os.networkInterfaces(), addresses = [];
  for (const name of Object.keys(interfaces)) for (const net of interfaces[name] || []) if (net.family === 'IPv4' && !net.internal) addresses.push({ name, address: net.address });
  return addresses;
}
app.listen(PORT, '0.0.0.0', () => {
  console.log(`APK Creator Pro backend listening on ${PORT}`);
  console.log(`Health: http://localhost:${PORT}rzp_test_U4fzjDQVLPkzcX`);
  for (const ip of getLocalIpAddresses()) console.log(`Local network: http://${ip.address}:${PORT}`);
});
