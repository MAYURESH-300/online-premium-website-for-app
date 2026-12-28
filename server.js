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
// Keep the known first-party origins enabled even when Render has an older or
// incomplete comma-separated environment value. Extra trusted origins can be added
// through the environment variables; entries are additive rather than replacements.
const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:8787',
  'http://127.0.0.1:8787',
  'https://mayuresh-300.github.io',
  'https://android-studio-web-version-coral.vercel.app',
  'https://online-premium-website-for-app.onrender.com'
];
const DEFAULT_AUTH_BRIDGE_ALLOWED_ORIGINS = [
  'https://mayuresh-300.github.io',
  'https://android-studio-web-version-coral.vercel.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:8787',
  'http://127.0.0.1:8787',
  'https://online-premium-website-for-app.onrender.com'
];
function parseOriginList(value) {
  return String(value || '').split(',').map(origin => origin.trim().replace(/\/$/, '')).filter(Boolean);
}
const allowedOrigins = [...new Set([
  ...DEFAULT_ALLOWED_ORIGINS,
  ...parseOriginList(process.env.ALLOWED_ORIGINS)
])];
const authBridgeAllowedOrigins = [...new Set([
  ...DEFAULT_AUTH_BRIDGE_ALLOWED_ORIGINS,
  ...parseOriginList(process.env.AUTH_BRIDGE_ALLOWED_ORIGINS)
])];
const configuredBuildBridgeSecret = (process.env.BUILD_BRIDGE_SHARED_SECRET || '').trim();
const buildBridgeSecret = configuredBuildBridgeSecret.length >= 32 && !/^CHANGE_THIS/i.test(configuredBuildBridgeSecret) ? configuredBuildBridgeSecret : '';

app.use(cors({
  origin(origin, callback) {
    // Requests from same-origin scripts and command-line health checks may have no Origin header.
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    // Reject untrusted browser origins without throwing an Express error (which
    // otherwise turns an OPTIONS preflight into an HTML 500 response).
    return callback(null, false);
  },
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Build-Bridge-Key'],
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
    buildBridgeConfigured: Boolean(buildBridgeSecret),
    authBridgeConfigured: authBridgeAllowedOrigins.length > 0,
    missingConfiguration: missing,
    configurationErrors: [firebaseAdminError, razorpayConfigError].filter(Boolean)
  };
}

app.get('/api/health', (_req, res) => {
  const state = healthState();
  res.status(state.firebaseAdmin && state.razorpayConfigured ? 200 : 503).json(state);
});
app.get('/api/info', (_req, res) => res.json({ status: 'online', server: 'APK Creator Pro secure backend', projectId, time: Date.now() }));

async function requireAuthenticatedUser(req, res, next) {
  if (!admin.apps.length) return res.status(503).json({ success: false, message: 'Firebase Admin is not configured. Check Firebase service-account and environment settings.' });
  const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  if (!match) return res.status(401).json({ success: false, message: 'Sign in with your Google/Firebase account first.' });
  try { req.firebaseUser = await admin.auth().verifyIdToken(match[1]); next(); }
  catch (error) { console.warn('Invalid Firebase ID token:', error.code || error.message); res.status(401).json({ success: false, message: 'Firebase login token is invalid or expired. Sign out and sign in again.' }); }
}
function paymentReady(res) {
  if (!database) { res.status(503).json({ success: false, message: 'Firebase Admin is unavailable. Check Firebase service-account credentials, FIREBASE_DATABASE_URL, and .env settings.' }); return false; }
  if (!razorpay) { res.status(503).json({ success: false, message: razorpayConfigError || 'Razorpay is not configured. Set a matching Key ID and Key Secret.' }); return false; }
  return true;
}

function accountDatabaseReady(res) {
  if (!database || !admin.apps.length) {
    res.status(503).json({ success: false, message: 'Firebase account service is unavailable. Check Firebase Admin credentials and FIREBASE_DATABASE_URL.' });
    return false;
  }
  return true;
}
function requireBuildBridgeSecret(req, res, next) {
  if (!buildBridgeSecret) return res.status(503).json({ success: false, message: 'Build accounting is not configured: set BUILD_BRIDGE_SHARED_SECRET on both backend services.' });
  const supplied = String(req.get('X-Build-Bridge-Key') || '');
  const a = Buffer.from(supplied), b = Buffer.from(buildBridgeSecret);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(403).json({ success: false, message: 'Build bridge authentication failed.' });
  next();
}
function cleanRequestId(value) {
  const id = String(value || '');
  return /^[A-Za-z0-9_-]{20,128}$/.test(id) ? id : '';
}
function utcDayKey(time = Date.now()) { return new Date(time).toISOString().slice(0, 10); }
function buildPolicy(userData, time = Date.now()) {
  const account = userData || {};
  const sub = account.subscription || null;
  const planName = String(sub && sub.plan_type || 'free');
  const expiry = Number(sub && sub.subscription_expires_at || 0);
  const active = !!sub && planName.toLowerCase() !== 'free' && (/lifetime/i.test(planName) || (expiry > time));
  const dailyLimit = active ? Math.max(1, Math.floor(Number(sub.daily_build_limit) || 3)) : 3;
  const dayKey = utcDayKey(time);
  const usageEntry = account.buildAccounting && account.buildAccounting.daily && account.buildAccounting.daily[dayKey];
  const dailyUsed = Math.max(0, Math.floor(Number(usageEntry && typeof usageEntry === 'object' ? usageEntry.used : usageEntry) || 0));
  const credits = Math.max(0, Math.floor(Number(account.credits && account.credits.balance) || 0));
  const dailyRemaining = Math.max(0, dailyLimit - dailyUsed);
  return {
    plan: active ? planName : 'Free tier',
    subscriptionActive: active,
    subscriptionExpiresAt: active ? expiry || null : null,
    dayKey, dailyLimit, dailyUsed, dailyRemaining,
    credits, canBuild: dailyRemaining > 0 || credits > 0,
    nextCharge: dailyRemaining > 0 ? 'daily' : credits > 0 ? 'credit' : null
  };
}
async function readUserAccount(uid) {
  const snapshot = await database.ref(`users/${uid}`).once('value');
  return snapshot.val() || {};
}
function sendAccountPolicy(res, userData, status = 200) {
  res.status(status).json({ success: true, account: buildPolicy(userData) });
}

// Cross-origin session coordination. Only the UID owner can publish an event because
// the caller's Firebase ID token is verified above. The public signal contains no UID,
// email, credentials, or subscription data; it lets a previously paired app origin
// reconcile login/logout state without sharing Firebase local persistence.
app.post('/api/auth/session', requireAuthenticatedUser, async (req, res) => {
  if (!accountDatabaseReady(res)) return;
  const action = String(req.body && req.body.action || '');
  if (!['login', 'logout'].includes(action)) return res.status(400).json({ success: false, message: 'action must be login or logout.' });
  const syncId = String(req.body && req.body.syncId || '');
  if (!/^[a-f0-9]{64}$/i.test(syncId)) return res.status(400).json({ success: false, message: 'A valid browser sync ID is required.' });
  const sourceOrigin = String(req.get('Origin') || '').replace(/\/$/, '');
  if (!sourceOrigin || !allowedOrigins.includes(sourceOrigin) || !authBridgeAllowedOrigins.includes(sourceOrigin)) {
    return res.status(403).json({ success: false, message: 'Origin is not approved for account synchronization.' });
  }
  const now = Date.now();
  const eventId = crypto.randomBytes(16).toString('hex');
  const active = action === 'login';
  const session = { active, sourceOrigin, updatedAt: now, eventId };
  const bridgeSession = { uid: req.firebaseUser.uid, active, sourceOrigin, updatedAt: now, eventId };
  try {
    // Multi-path update keeps the private per-user sign-out record, the private pair
    // mapping, and the generic public change signal consistent as one atomic operation.
    const updates = {};
    updates[`users/${req.firebaseUser.uid}/authSessions/${syncId}`] = session;
    updates[`authBridgeSessions/${syncId}`] = bridgeSession;
    updates.authSyncSignal = { action, revision: eventId, at: now };
    await database.ref().update(updates);
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, action, updatedAt: now });
  } catch (error) {
    console.error('Account session sync failed:', error.code || error.message);
    res.status(502).json({ success: false, message: 'Could not publish the cross-site account session event.' });
  }
});

// A previously paired origin can reconcile the current Firebase session without
// sharing browser storage. The caller must present the unguessable 256-bit pair ID,
// an exact allowlisted origin and a fresh nonce. UID and token are derived server-side
// from the Admin-only bridge-session record, never from a client-supplied UID.
app.post('/api/auth/bridge-session', async (req, res) => {
  if (!accountDatabaseReady(res)) return;
  const callerOrigin = String(req.get('Origin') || '').replace(/\/$/, '');
  const targetOrigin = String(req.body && req.body.targetOrigin || '');
  const syncId = String(req.body && req.body.syncId || '');
  const nonce = String(req.body && req.body.nonce || '');
  if (!callerOrigin || callerOrigin !== targetOrigin || !allowedOrigins.includes(callerOrigin) || !authBridgeAllowedOrigins.includes(callerOrigin)) {
    return res.status(403).json({ success: false, message: 'The account-sync origin is not approved.' });
  }
  if (!/^[a-f0-9]{64}$/i.test(syncId) || !/^[a-f0-9]{64}$/i.test(nonce)) {
    return res.status(400).json({ success: false, message: 'A valid browser pair ID and nonce are required.' });
  }
  try {
    const snapshot = await database.ref(`authBridgeSessions/${syncId}`).once('value');
    const record = snapshot.val();
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    if (!record || record.active !== true || !record.uid) {
      return res.json({ success: true, available: false, exists: Boolean(record), active: false, sourceOrigin: record && record.sourceOrigin || null, updatedAt: Number(record && record.updatedAt) || 0, eventId: record && record.eventId || null, nonce, targetOrigin });
    }
    if (!authBridgeAllowedOrigins.includes(String(record.sourceOrigin || ''))) {
      return res.status(403).json({ success: false, message: 'The stored account-sync source origin is no longer allowed.' });
    }
    const customToken = await admin.auth().createCustomToken(String(record.uid));
    res.json({ success: true, available: true, exists: true, active: true, uid: String(record.uid), sourceOrigin: record.sourceOrigin, updatedAt: Number(record.updatedAt) || 0, eventId: record.eventId || null, nonce, targetOrigin, customToken });
  } catch (error) {
    console.error('Paired Firebase session reconciliation failed:', error.code || error.message);
    res.status(502).json({ success: false, message: 'Could not reconcile the paired Firebase session.' });
  }
});

// A source site can mint a short-lived Firebase custom token only for the UID
// represented by its own verified ID token. The target origin is allowlisted on the
// server; the token is returned with no-store headers and is never placed in a URL.
app.post('/api/auth/bridge-token', requireAuthenticatedUser, async (req, res) => {
  if (!accountDatabaseReady(res)) return;
  const sourceOrigin = String(req.get('Origin') || '').replace(/\/$/, '');
  if (!sourceOrigin || !allowedOrigins.includes(sourceOrigin)) return res.status(403).json({ success: false, message: 'Source origin is not approved for account handoff.' });
  const nonce = String(req.body && req.body.nonce || '');
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(nonce)) return res.status(400).json({ success: false, message: 'Invalid account handoff nonce.' });
  let targetOrigin;
  try {
    const raw = String(req.body && req.body.targetOrigin || '');
    const parsed = new URL(raw);
    const secureOrigin = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname));
    if (parsed.origin !== raw || !secureOrigin) throw new Error('Invalid origin');
    targetOrigin = parsed.origin;
  } catch (_) { return res.status(400).json({ success: false, message: 'targetOrigin must be an exact allowed origin.' }); }
  if (!authBridgeAllowedOrigins.includes(targetOrigin)) return res.status(403).json({ success: false, message: 'The target website is not enabled for secure account handoff. Add its exact origin to AUTH_BRIDGE_ALLOWED_ORIGINS.' });
  try {
    const customToken = await admin.auth().createCustomToken(req.firebaseUser.uid);
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    res.json({ success: true, uid: req.firebaseUser.uid, nonce, customToken, targetOrigin });
  } catch (error) {
    console.error('Firebase custom token handoff failed:', error.code || error.message);
    res.status(502).json({ success: false, message: 'Could not create the secure Firebase account handoff token.' });
  }
});

app.get('/api/builds/status', requireAuthenticatedUser, async (req, res) => {
  if (!accountDatabaseReady(res)) return;
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  try { sendAccountPolicy(res, await readUserAccount(req.firebaseUser.uid)); }
  catch (error) {
    console.error('Build entitlement status read failed:', error.code || error.message);
    res.status(502).json({ success: false, message: 'Could not read current subscription and build credits.' });
  }
});

// Atomically account for a build before the build bridge uploads or dispatches anything.
// The existing commercial policy is preserved: use the subscription/free daily allowance
// first, then consume one purchased credit per accepted build. Failed/canceled builds that
// were accepted by GitHub remain charged; only a build that never dispatches is released.
app.post('/api/builds/reserve', requireAuthenticatedUser, requireBuildBridgeSecret, async (req, res) => {
  if (!accountDatabaseReady(res)) return;
  const requestId = cleanRequestId(req.body && req.body.requestId);
  if (!requestId) return res.status(400).json({ success: false, message: 'A valid build request ID is required.' });
  const uid = req.firebaseUser.uid;
  const now = Date.now();
  let denial = null, duplicateRecord = null, createdRecord = false;
  try {
    const tx = await database.ref(`users/${uid}`).transaction(current => {
      denial = null; duplicateRecord = null; createdRecord = false;
      current = current || {};
      current.buildAccounting = current.buildAccounting || {};
      current.buildAccounting.daily = current.buildAccounting.daily || {};
      current.buildAccounting.requests = current.buildAccounting.requests || {};
      const requests = current.buildAccounting.requests;
      if (requests[requestId]) { duplicateRecord = requests[requestId]; return current; }
      const policy = buildPolicy(current, now);
      if (!policy.canBuild) { denial = policy; return; }
      const mode = policy.dailyRemaining > 0 ? 'daily' : 'credit';
      if (mode === 'daily') {
        const oldEntry = current.buildAccounting.daily[policy.dayKey];
        const used = Math.max(0, Math.floor(Number(oldEntry && typeof oldEntry === 'object' ? oldEntry.used : oldEntry) || 0));
        current.buildAccounting.daily[policy.dayKey] = { used: used + 1, updatedAt: now };
      } else {
        current.credits = current.credits || {};
        const balance = Math.max(0, Math.floor(Number(current.credits.balance) || 0));
        if (balance <= 0) { denial = buildPolicy(current, now); return; }
        current.credits.balance = balance - 1;
        current.credits.transactions = current.credits.transactions || {};
        current.credits.transactions[`build_${requestId}`] = { type: 'build', credits: -1, created_at: now, request_id: requestId };
      }
      requests[requestId] = { requestId, status: 'reserved', mode, dayKey: policy.dayKey, dailyLimit: policy.dailyLimit, createdAt: now, cancelRequested: false };
      createdRecord = true;
      return current;
    }, undefined, false);
    const snapshot = tx.snapshot.val() || {};
    const stored = snapshot.buildAccounting && snapshot.buildAccounting.requests && snapshot.buildAccounting.requests[requestId];
    if (duplicateRecord || (!createdRecord && stored)) {
      const existing = stored || duplicateRecord;
      return res.status(409).json({ success: false, code: 'DUPLICATE_BUILD_REQUEST', message: existing && existing.status === 'cancelled' ? 'This build was canceled before starting.' : existing && existing.status === 'committed' ? 'This build request has already started.' : 'This build request has already been reserved or handled. Do not retry it with a new workflow.', request: existing || null });
    }
    if (!tx.committed) {
      if (denial) return res.status(402).json({ success: false, code: 'NO_BUILD_ENTITLEMENT', message: denial.dailyRemaining <= 0 ? 'Your daily build limit has been reached and no build credits remain.' : 'No build entitlement is available.', account: denial });
      return res.status(409).json({ success: false, message: 'Could not reserve the build entitlement atomically. Please retry with a new build request.' });
    }
    if (!stored) return res.status(409).json({ success: false, message: 'Build reservation was not persisted.' });
    res.status(201).json({ success: true, request: stored, account: buildPolicy(snapshot, now) });
  } catch (error) {
    console.error('Build entitlement reservation failed:', error.code || error.message);
    res.status(502).json({ success: false, message: 'Could not reserve a build entitlement in Firebase.' });
  }
});

app.post('/api/builds/commit', requireAuthenticatedUser, requireBuildBridgeSecret, async (req, res) => {
  if (!accountDatabaseReady(res)) return;
  const requestId = cleanRequestId(req.body && req.body.requestId);
  const runId = String(req.body && req.body.runId || '');
  const branch = String(req.body && req.body.branch || '');
  const serverId = String(req.body && req.body.serverId || '');
  const repoSlug = String(req.body && req.body.repoSlug || '');
  const runUrl = String(req.body && req.body.runUrl || '');
  if (!requestId || !/^\d+$/.test(runId) || !/^web-build-[A-Za-z0-9_-]+$/.test(branch) || !['server1', 'server2'].includes(serverId) || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repoSlug)) {
    return res.status(400).json({ success: false, message: 'Build commit metadata is invalid.' });
  }
  let recordError = null, duplicate = false;
  const now = Date.now();
  try {
    const tx = await database.ref(`users/${req.firebaseUser.uid}`).transaction(current => {
      recordError = null; duplicate = false;
      current = current || {};
      const record = current.buildAccounting && current.buildAccounting.requests && current.buildAccounting.requests[requestId];
      if (!record) { recordError = 'The build reservation was not found.'; return; }
      if (record.status === 'committed') {
        if (String(record.runId) === runId) { duplicate = true; return current; }
        recordError = 'This build request has already been committed to another workflow run.'; return;
      }
      if (record.status !== 'reserved') { recordError = `Cannot commit a build in state ${record.status || 'unknown'}.`; return; }
      record.status = 'committed'; record.runId = runId; record.runUrl = runUrl;
      record.branch = branch; record.serverId = serverId; record.repoSlug = repoSlug; record.committedAt = now;
      return current;
    }, undefined, false);
    if (recordError) return res.status(409).json({ success: false, message: recordError });
    if (!tx.committed) return res.status(409).json({ success: false, message: 'The build reservation could not be committed.' });
    const record = tx.snapshot.val()?.buildAccounting?.requests?.[requestId];
    if (!record || String(record.runId) !== runId) return res.status(409).json({ success: false, message: 'The committed build record does not match this workflow run.' });
    res.json({ success: true, duplicate, request: record, account: buildPolicy(tx.snapshot.val()) });
  } catch (error) {
    console.error('Build accounting commit failed:', error.code || error.message);
    res.status(502).json({ success: false, message: 'Could not save the GitHub workflow run to the account ledger.' });
  }
});

app.post('/api/builds/release', requireAuthenticatedUser, requireBuildBridgeSecret, async (req, res) => {
  if (!accountDatabaseReady(res)) return;
  const requestId = cleanRequestId(req.body && req.body.requestId);
  if (!requestId) return res.status(400).json({ success: false, message: 'A valid build request ID is required.' });
  const now = Date.now();
  let message = '', wasDuplicate = false;
  try {
    const tx = await database.ref(`users/${req.firebaseUser.uid}`).transaction(current => {
      message = ''; wasDuplicate = false;
      current = current || {};
      const accounting = current.buildAccounting || {};
      const record = accounting.requests && accounting.requests[requestId];
      if (!record) { message = 'Build reservation not found.'; return; }
      if (record.status === 'released' || record.status === 'cancelled') { wasDuplicate = true; return current; }
      if (record.status === 'committed') { message = 'An accepted GitHub build cannot be released by this endpoint.'; return; }
      if (record.status !== 'reserved') { message = `Cannot release a build in state ${record.status || 'unknown'}.`; return; }
      if (record.mode === 'daily') {
        const entry = accounting.daily && accounting.daily[record.dayKey];
        const used = Math.max(0, Math.floor(Number(entry && typeof entry === 'object' ? entry.used : entry) || 0));
        if (accounting.daily && record.dayKey) accounting.daily[record.dayKey] = { used: Math.max(0, used - 1), updatedAt: now };
      } else if (record.mode === 'credit') {
        current.credits = current.credits || {};
        current.credits.balance = Math.max(0, Math.floor(Number(current.credits.balance) || 0)) + 1;
        current.credits.transactions = current.credits.transactions || {};
        current.credits.transactions[`refund_${requestId}`] = { type: 'build_refund', credits: 1, created_at: now, request_id: requestId };
      }
      record.status = 'released'; record.releasedAt = now; record.releaseReason = String(req.body && req.body.reason || 'Build did not dispatch').slice(0, 120);
      return current;
    }, undefined, false);
    if (message) return res.status(message.includes('not found') ? 404 : 409).json({ success: false, message });
    if (!tx.committed) return res.status(409).json({ success: false, message: 'The build reservation could not be released.' });
    res.json({ success: true, duplicate: wasDuplicate, request: tx.snapshot.val()?.buildAccounting?.requests?.[requestId] || null, account: buildPolicy(tx.snapshot.val()) });
  } catch (error) {
    console.error('Build reservation release failed:', error.code || error.message);
    res.status(502).json({ success: false, message: 'Could not release the unstarted build reservation.' });
  }
});

app.post('/api/builds/cancel-request', requireAuthenticatedUser, requireBuildBridgeSecret, async (req, res) => {
  if (!accountDatabaseReady(res)) return;
  const requestId = cleanRequestId(req.body && req.body.requestId);
  if (!requestId) return res.status(400).json({ success: false, message: 'A valid build request ID is required.' });
  const now = Date.now();
  let createdCancelledRecord = false;
  try {
    const tx = await database.ref(`users/${req.firebaseUser.uid}`).transaction(current => {
      createdCancelledRecord = false;
      current = current || {};
      current.buildAccounting = current.buildAccounting || {};
      current.buildAccounting.requests = current.buildAccounting.requests || {};
      const records = current.buildAccounting.requests;
      if (!records[requestId]) {
        records[requestId] = { requestId, status: 'cancelled', mode: null, charge: 0, createdAt: now, cancelRequested: true, cancelRequestedAt: now };
        createdCancelledRecord = true;
      } else {
        records[requestId].cancelRequested = true;
        records[requestId].cancelRequestedAt = now;
      }
      return current;
    }, undefined, false);
    if (!tx.committed) return res.status(409).json({ success: false, message: 'Could not record the cancellation request.' });
    const record = tx.snapshot.val()?.buildAccounting?.requests?.[requestId] || null;
    res.json({ success: true, createdCancelledRecord, request: record, account: buildPolicy(tx.snapshot.val()) });
  } catch (error) {
    console.error('Build cancellation intent write failed:', error.code || error.message);
    res.status(502).json({ success: false, message: 'Could not record the build cancellation request.' });
  }
});

app.post('/api/builds/resolve', requireAuthenticatedUser, requireBuildBridgeSecret, async (req, res) => {
  if (!accountDatabaseReady(res)) return;
  const requestId = cleanRequestId(req.body && req.body.requestId);
  const expectedRunId = req.body && req.body.runId != null ? String(req.body.runId) : '';
  if (!requestId) return res.status(400).json({ success: false, message: 'A valid build request ID is required.' });
  try {
    const snapshot = await database.ref(`users/${req.firebaseUser.uid}/buildAccounting/requests/${requestId}`).once('value');
    const record = snapshot.val();
    if (!record) return res.status(404).json({ success: false, message: 'Build request was not found for this signed-in account.' });
    if (expectedRunId && String(record.runId || '') !== expectedRunId) return res.status(403).json({ success: false, message: 'This workflow run does not belong to the requested build.' });
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, request: record });
  } catch (error) {
    console.error('Build request lookup failed:', error.code || error.message);
    res.status(502).json({ success: false, message: 'Could not read the build request record.' });
  }
});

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
  console.log(`Health: http://localhost:${PORT}/api/health`);
  for (const ip of getLocalIpAddresses()) console.log(`Local network: http://${ip.address}:${PORT}`);
});

// // APK Creator Pro backend — local .env support + trusted Razorpay/Firebase flow.
// // Local: copy .env.example to .env and fill only the explicitly marked values.
// require('dotenv').config();
// const express = require('express');
// const path = require('path');
// const fs = require('fs');
// const os = require('os');
// const crypto = require('crypto');
// const cors = require('cors');
// const admin = require('firebase-admin');
// const Razorpay = require('razorpay');

// const app = express();
// const PORT = Number(process.env.PORT || 3000);
// const projectId = process.env.FIREBASE_PROJECT_ID || 'login-page-ea453';
// const databaseURL = (process.env.FIREBASE_DATABASE_URL || '').trim().replace(/\/$/, '');
// const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000,http://localhost:8787,http://127.0.0.1:8787,https://mayuresh-300.github.io,https://android-studio-web-version-coral.vercel.app,https://online-premium-website-for-app.onrender.com')
//   .split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
// const authBridgeAllowedOrigins = (process.env.AUTH_BRIDGE_ALLOWED_ORIGINS || 'https://mayuresh-300.github.io,https://android-studio-web-version-coral.vercel.app,http://localhost:3000,http://127.0.0.1:3000,http://localhost:8787,http://127.0.0.1:8787,https://online-premium-website-for-app.onrender.com')
//   .split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
// const configuredBuildBridgeSecret = (process.env.BUILD_BRIDGE_SHARED_SECRET || '').trim();
// const buildBridgeSecret = configuredBuildBridgeSecret.length >= 32 && !/^CHANGE_THIS/i.test(configuredBuildBridgeSecret) ? configuredBuildBridgeSecret : '';

// app.use(cors({
//   origin(origin, callback) {
//     // Requests from same-origin scripts and command-line health checks may have no Origin header.
//     if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
//     return callback(new Error('Origin not included in ALLOWED_ORIGINS'));
//   },
//   allowedHeaders: ['Content-Type', 'Authorization', 'X-Build-Bridge-Key'],
//   methods: ['GET', 'POST', 'OPTIONS']
// }));
// app.use(express.json({ limit: '100kb' }));
// app.use(express.static(path.join(__dirname, '.')));

// let database = null;
// let firebaseAdminError = null;
// let razorpay = null;
// let razorpayConfigError = null;
// const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
// const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();

// // Accept either a local service-account file or a hosting secret containing the full JSON.
// try {
//   if (!databaseURL) throw new Error('FIREBASE_DATABASE_URL is missing in .env/environment.');
//   let credential;
//   const serviceAccountJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
//   const serviceAccountPath = (process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim();
//   if (serviceAccountJson) {
//     let serviceAccount;
//     try { serviceAccount = JSON.parse(serviceAccountJson); }
//     catch (_) { throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON. Use the full service-account JSON or use FIREBASE_SERVICE_ACCOUNT_PATH locally.'); }
//     credential = admin.credential.cert(serviceAccount);
//   } else if (serviceAccountPath) {
//     const absolutePath = path.isAbsolute(serviceAccountPath) ? serviceAccountPath : path.resolve(__dirname, serviceAccountPath);
//     if (!fs.existsSync(absolutePath)) throw new Error(`Firebase service-account file not found at ${absolutePath}`);
//     credential = admin.credential.cert(require(absolutePath));
//   } else {
//     throw new Error('Missing Firebase Admin credentials. Set FIREBASE_SERVICE_ACCOUNT_PATH=./serviceAccountKey.json or FIREBASE_SERVICE_ACCOUNT_JSON.');
//   }
//   if (!admin.apps.length) admin.initializeApp({ credential, databaseURL, projectId });
//   database = admin.database();
//   console.log('[config] Firebase Admin initialized for project ' + projectId);
// } catch (error) {
//   firebaseAdminError = error.message;
//   console.error('[config] Firebase Admin is not configured: ' + firebaseAdminError);
// }

// if (keyId && keySecret) {
//   if (!keyId.startsWith('rzp_test_') && !keyId.startsWith('rzp_live_')) {
//     razorpayConfigError = 'RAZORPAY_KEY_ID format is invalid. Copy the Key ID (not the Key Secret) from Razorpay Dashboard > Account & Settings > API Keys. It normally starts with rzp_test_ or rzp_live_.';
//     console.error('[config] ' + razorpayConfigError);
//   } else {
//     try {
//       razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
//       console.log('[config] Razorpay SDK initialized. Key ID prefix indicates ' + (keyId.startsWith('rzp_test_') ? 'Test Mode' : 'Live Mode') + '. This does not independently prove the secret matches.');
//     } catch (error) {
//       razorpayConfigError = 'Could not initialize Razorpay SDK. Check RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.';
//       console.error('[config] ' + razorpayConfigError, error.message);
//     }
//   }
// } else {
//   razorpayConfigError = !keyId && !keySecret
//     ? 'Both RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are missing.'
//     : !keyId ? 'RAZORPAY_KEY_ID is missing. A secret alone cannot initialize Checkout or the Razorpay API.'
//       : 'RAZORPAY_KEY_SECRET is missing.';
//   console.error('[config] Razorpay is not configured: ' + razorpayConfigError);
// }

// // Prices are controlled only by this backend, never accepted from browser input.
// const PRODUCTS = {
//   gold_plan: { type: 'subscription', name: 'Gold Monthly', firstAmount: 1900, repeatAmount: 9900, dailyLimit: 10, durationDays: 30, currency: 'INR' },
//   gold_3month: { type: 'subscription', name: 'Gold Quarterly', amount: 29900, dailyLimit: 10, durationDays: 90, currency: 'INR' },
//   gold_yearly: { type: 'subscription', name: 'Gold Yearly', amount: 69900, dailyLimit: 10, durationDays: 365, currency: 'INR' },
//   pass_1day: { type: 'subscription', name: '1-Day Pass', amount: 900, dailyLimit: 200, durationDays: 1, currency: 'INR' },
//   monthly_unlimited: { type: 'subscription', name: 'Monthly Platinum', amount: 19900, dailyLimit: 200, durationDays: 30, currency: 'INR' },
//   yearly_pass: { type: 'subscription', name: 'Yearly Platinum', amount: 89900, dailyLimit: 200, durationDays: 365, currency: 'INR' },
//   lifetime_access: { type: 'subscription', name: 'Lifetime Access', amount: 499900, dailyLimit: 200, durationDays: 36500, currency: 'INR' },
//   credits_10: { type: 'credits', name: 'Starter Top-up', amount: 900, credits: 10, currency: 'INR' },
//   credits_30: { type: 'credits', name: 'Builder Pack', amount: 1990, credits: 30, currency: 'INR' },
//   credits_100: { type: 'credits', name: 'Power Pack', amount: 4990, credits: 100, currency: 'INR' },
//   credits_250: { type: 'credits', name: 'Studio Pack', amount: 9990, credits: 250, currency: 'INR' }
// };

// function healthState() {
//   const missing = [];
//   if (!databaseURL) missing.push('FIREBASE_DATABASE_URL');
//   if (!process.env.FIREBASE_SERVICE_ACCOUNT_PATH && !process.env.GOOGLE_APPLICATION_CREDENTIALS && !process.env.FIREBASE_SERVICE_ACCOUNT_JSON) missing.push('FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_SERVICE_ACCOUNT_JSON');
//   if (!keyId) missing.push('RAZORPAY_KEY_ID');
//   if (!keySecret) missing.push('RAZORPAY_KEY_SECRET');
//   return {
//     website: 'online',
//     firebaseAdmin: !!database,
//     firebaseProjectId: projectId,
//     firebaseDatabaseUrlConfigured: !!databaseURL,
//     razorpayConfigured: !!razorpay,
//     razorpayMode: !razorpay ? 'not-configured' : keyId.startsWith('rzp_test_') ? 'test' : keyId.startsWith('rzp_live_') ? 'live' : 'unknown-or-not-configured',
//     razorpayKeyIdPrefixValid: keyId.startsWith('rzp_test_') || keyId.startsWith('rzp_live_'),
//     razorpayKeyIdHint: keyId ? keyId.slice(0, Math.min(9, keyId.length)) + '…' : null,
//     buildBridgeConfigured: Boolean(buildBridgeSecret),
//     authBridgeConfigured: authBridgeAllowedOrigins.length > 0,
//     missingConfiguration: missing,
//     configurationErrors: [firebaseAdminError, razorpayConfigError].filter(Boolean)
//   };
// }

// app.get('/api/health', (_req, res) => {
//   const state = healthState();
//   res.status(state.firebaseAdmin && state.razorpayConfigured ? 200 : 503).json(state);
// });
// app.get('/api/info', (_req, res) => res.json({ status: 'online', server: 'APK Creator Pro secure backend', projectId, time: Date.now() }));

// async function requireAuthenticatedUser(req, res, next) {
//   if (!admin.apps.length) return res.status(503).json({ success: false, message: 'Firebase Admin is not configured. Check Firebase service-account and environment settings.' });
//   const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
//   if (!match) return res.status(401).json({ success: false, message: 'Sign in with your Google/Firebase account first.' });
//   try { req.firebaseUser = await admin.auth().verifyIdToken(match[1]); next(); }
//   catch (error) { console.warn('Invalid Firebase ID token:', error.code || error.message); res.status(401).json({ success: false, message: 'Firebase login token is invalid or expired. Sign out and sign in again.' }); }
// }
// function paymentReady(res) {
//   if (!database) { res.status(503).json({ success: false, message: 'Firebase Admin is unavailable. Check Firebase service-account credentials, FIREBASE_DATABASE_URL, and .env settings.' }); return false; }
//   if (!razorpay) { res.status(503).json({ success: false, message: razorpayConfigError || 'Razorpay is not configured. Set a matching Key ID and Key Secret.' }); return false; }
//   return true;
// }

// function accountDatabaseReady(res) {
//   if (!database || !admin.apps.length) {
//     res.status(503).json({ success: false, message: 'Firebase account service is unavailable. Check Firebase Admin credentials and FIREBASE_DATABASE_URL.' });
//     return false;
//   }
//   return true;
// }
// function requireBuildBridgeSecret(req, res, next) {
//   if (!buildBridgeSecret) return res.status(503).json({ success: false, message: 'Build accounting is not configured: set BUILD_BRIDGE_SHARED_SECRET on both backend services.' });
//   const supplied = String(req.get('X-Build-Bridge-Key') || '');
//   const a = Buffer.from(supplied), b = Buffer.from(buildBridgeSecret);
//   if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(403).json({ success: false, message: 'Build bridge authentication failed.' });
//   next();
// }
// function cleanRequestId(value) {
//   const id = String(value || '');
//   return /^[A-Za-z0-9_-]{20,128}$/.test(id) ? id : '';
// }
// function utcDayKey(time = Date.now()) { return new Date(time).toISOString().slice(0, 10); }
// function buildPolicy(userData, time = Date.now()) {
//   const account = userData || {};
//   const sub = account.subscription || null;
//   const planName = String(sub && sub.plan_type || 'free');
//   const expiry = Number(sub && sub.subscription_expires_at || 0);
//   const active = !!sub && planName.toLowerCase() !== 'free' && (/lifetime/i.test(planName) || (expiry > time));
//   const dailyLimit = active ? Math.max(1, Math.floor(Number(sub.daily_build_limit) || 3)) : 3;
//   const dayKey = utcDayKey(time);
//   const usageEntry = account.buildAccounting && account.buildAccounting.daily && account.buildAccounting.daily[dayKey];
//   const dailyUsed = Math.max(0, Math.floor(Number(usageEntry && typeof usageEntry === 'object' ? usageEntry.used : usageEntry) || 0));
//   const credits = Math.max(0, Math.floor(Number(account.credits && account.credits.balance) || 0));
//   const dailyRemaining = Math.max(0, dailyLimit - dailyUsed);
//   return {
//     plan: active ? planName : 'Free tier',
//     subscriptionActive: active,
//     subscriptionExpiresAt: active ? expiry || null : null,
//     dayKey, dailyLimit, dailyUsed, dailyRemaining,
//     credits, canBuild: dailyRemaining > 0 || credits > 0,
//     nextCharge: dailyRemaining > 0 ? 'daily' : credits > 0 ? 'credit' : null
//   };
// }
// async function readUserAccount(uid) {
//   const snapshot = await database.ref(`users/${uid}`).once('value');
//   return snapshot.val() || {};
// }
// function sendAccountPolicy(res, userData, status = 200) {
//   res.status(status).json({ success: true, account: buildPolicy(userData) });
// }

// // Cross-origin session coordination. Only the UID owner can publish an event because
// // the caller's Firebase ID token is verified above. The public signal contains no UID,
// // email, credentials, or subscription data; it lets a previously paired app origin
// // reconcile login/logout state without sharing Firebase local persistence.
// app.post('/api/auth/session', requireAuthenticatedUser, async (req, res) => {
//   if (!accountDatabaseReady(res)) return;
//   const action = String(req.body && req.body.action || '');
//   if (!['login', 'logout'].includes(action)) return res.status(400).json({ success: false, message: 'action must be login or logout.' });
//   const syncId = String(req.body && req.body.syncId || '');
//   if (!/^[a-f0-9]{64}$/i.test(syncId)) return res.status(400).json({ success: false, message: 'A valid browser sync ID is required.' });
//   const sourceOrigin = String(req.get('Origin') || '').replace(/\/$/, '');
//   if (!sourceOrigin || !allowedOrigins.includes(sourceOrigin) || !authBridgeAllowedOrigins.includes(sourceOrigin)) {
//     return res.status(403).json({ success: false, message: 'Origin is not approved for account synchronization.' });
//   }
//   const now = Date.now();
//   const eventId = crypto.randomBytes(16).toString('hex');
//   const active = action === 'login';
//   const session = { active, sourceOrigin, updatedAt: now, eventId };
//   const bridgeSession = { uid: req.firebaseUser.uid, active, sourceOrigin, updatedAt: now, eventId };
//   try {
//     // Multi-path update keeps the private per-user sign-out record, the private pair
//     // mapping, and the generic public change signal consistent as one atomic operation.
//     const updates = {};
//     updates[`users/${req.firebaseUser.uid}/authSessions/${syncId}`] = session;
//     updates[`authBridgeSessions/${syncId}`] = bridgeSession;
//     updates.authSyncSignal = { action, revision: eventId, at: now };
//     await database.ref().update(updates);
//     res.set('Cache-Control', 'no-store');
//     res.json({ success: true, action, updatedAt: now });
//   } catch (error) {
//     console.error('Account session sync failed:', error.code || error.message);
//     res.status(502).json({ success: false, message: 'Could not publish the cross-site account session event.' });
//   }
// });

// // A previously paired origin can reconcile the current Firebase session without
// // sharing browser storage. The caller must present the unguessable 256-bit pair ID,
// // an exact allowlisted origin and a fresh nonce. UID and token are derived server-side
// // from the Admin-only bridge-session record, never from a client-supplied UID.
// app.post('/api/auth/bridge-session', async (req, res) => {
//   if (!accountDatabaseReady(res)) return;
//   const callerOrigin = String(req.get('Origin') || '').replace(/\/$/, '');
//   const targetOrigin = String(req.body && req.body.targetOrigin || '');
//   const syncId = String(req.body && req.body.syncId || '');
//   const nonce = String(req.body && req.body.nonce || '');
//   if (!callerOrigin || callerOrigin !== targetOrigin || !allowedOrigins.includes(callerOrigin) || !authBridgeAllowedOrigins.includes(callerOrigin)) {
//     return res.status(403).json({ success: false, message: 'The account-sync origin is not approved.' });
//   }
//   if (!/^[a-f0-9]{64}$/i.test(syncId) || !/^[a-f0-9]{64}$/i.test(nonce)) {
//     return res.status(400).json({ success: false, message: 'A valid browser pair ID and nonce are required.' });
//   }
//   try {
//     const snapshot = await database.ref(`authBridgeSessions/${syncId}`).once('value');
//     const record = snapshot.val();
//     res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
//     res.set('Pragma', 'no-cache');
//     if (!record || record.active !== true || !record.uid) {
//       return res.json({ success: true, available: false, exists: Boolean(record), active: false, sourceOrigin: record && record.sourceOrigin || null, updatedAt: Number(record && record.updatedAt) || 0, eventId: record && record.eventId || null, nonce, targetOrigin });
//     }
//     if (!authBridgeAllowedOrigins.includes(String(record.sourceOrigin || ''))) {
//       return res.status(403).json({ success: false, message: 'The stored account-sync source origin is no longer allowed.' });
//     }
//     const customToken = await admin.auth().createCustomToken(String(record.uid));
//     res.json({ success: true, available: true, exists: true, active: true, uid: String(record.uid), sourceOrigin: record.sourceOrigin, updatedAt: Number(record.updatedAt) || 0, eventId: record.eventId || null, nonce, targetOrigin, customToken });
//   } catch (error) {
//     console.error('Paired Firebase session reconciliation failed:', error.code || error.message);
//     res.status(502).json({ success: false, message: 'Could not reconcile the paired Firebase session.' });
//   }
// });

// // A source site can mint a short-lived Firebase custom token only for the UID
// // represented by its own verified ID token. The target origin is allowlisted on the
// // server; the token is returned with no-store headers and is never placed in a URL.
// app.post('/api/auth/bridge-token', requireAuthenticatedUser, async (req, res) => {
//   if (!accountDatabaseReady(res)) return;
//   const sourceOrigin = String(req.get('Origin') || '').replace(/\/$/, '');
//   if (!sourceOrigin || !allowedOrigins.includes(sourceOrigin)) return res.status(403).json({ success: false, message: 'Source origin is not approved for account handoff.' });
//   const nonce = String(req.body && req.body.nonce || '');
//   if (!/^[A-Za-z0-9_-]{32,128}$/.test(nonce)) return res.status(400).json({ success: false, message: 'Invalid account handoff nonce.' });
//   let targetOrigin;
//   try {
//     const raw = String(req.body && req.body.targetOrigin || '');
//     const parsed = new URL(raw);
//     const secureOrigin = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname));
//     if (parsed.origin !== raw || !secureOrigin) throw new Error('Invalid origin');
//     targetOrigin = parsed.origin;
//   } catch (_) { return res.status(400).json({ success: false, message: 'targetOrigin must be an exact allowed origin.' }); }
//   if (!authBridgeAllowedOrigins.includes(targetOrigin)) return res.status(403).json({ success: false, message: 'The target website is not enabled for secure account handoff. Add its exact origin to AUTH_BRIDGE_ALLOWED_ORIGINS.' });
//   try {
//     const customToken = await admin.auth().createCustomToken(req.firebaseUser.uid);
//     res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
//     res.set('Pragma', 'no-cache');
//     res.json({ success: true, uid: req.firebaseUser.uid, nonce, customToken, targetOrigin });
//   } catch (error) {
//     console.error('Firebase custom token handoff failed:', error.code || error.message);
//     res.status(502).json({ success: false, message: 'Could not create the secure Firebase account handoff token.' });
//   }
// });

// app.get('/api/builds/status', requireAuthenticatedUser, async (req, res) => {
//   if (!accountDatabaseReady(res)) return;
//   res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
//   try { sendAccountPolicy(res, await readUserAccount(req.firebaseUser.uid)); }
//   catch (error) {
//     console.error('Build entitlement status read failed:', error.code || error.message);
//     res.status(502).json({ success: false, message: 'Could not read current subscription and build credits.' });
//   }
// });

// // Atomically account for a build before the build bridge uploads or dispatches anything.
// // The existing commercial policy is preserved: use the subscription/free daily allowance
// // first, then consume one purchased credit per accepted build. Failed/canceled builds that
// // were accepted by GitHub remain charged; only a build that never dispatches is released.
// app.post('/api/builds/reserve', requireAuthenticatedUser, requireBuildBridgeSecret, async (req, res) => {
//   if (!accountDatabaseReady(res)) return;
//   const requestId = cleanRequestId(req.body && req.body.requestId);
//   if (!requestId) return res.status(400).json({ success: false, message: 'A valid build request ID is required.' });
//   const uid = req.firebaseUser.uid;
//   const now = Date.now();
//   let denial = null, duplicateRecord = null, createdRecord = false;
//   try {
//     const tx = await database.ref(`users/${uid}`).transaction(current => {
//       denial = null; duplicateRecord = null; createdRecord = false;
//       current = current || {};
//       current.buildAccounting = current.buildAccounting || {};
//       current.buildAccounting.daily = current.buildAccounting.daily || {};
//       current.buildAccounting.requests = current.buildAccounting.requests || {};
//       const requests = current.buildAccounting.requests;
//       if (requests[requestId]) { duplicateRecord = requests[requestId]; return current; }
//       const policy = buildPolicy(current, now);
//       if (!policy.canBuild) { denial = policy; return; }
//       const mode = policy.dailyRemaining > 0 ? 'daily' : 'credit';
//       if (mode === 'daily') {
//         const oldEntry = current.buildAccounting.daily[policy.dayKey];
//         const used = Math.max(0, Math.floor(Number(oldEntry && typeof oldEntry === 'object' ? oldEntry.used : oldEntry) || 0));
//         current.buildAccounting.daily[policy.dayKey] = { used: used + 1, updatedAt: now };
//       } else {
//         current.credits = current.credits || {};
//         const balance = Math.max(0, Math.floor(Number(current.credits.balance) || 0));
//         if (balance <= 0) { denial = buildPolicy(current, now); return; }
//         current.credits.balance = balance - 1;
//         current.credits.transactions = current.credits.transactions || {};
//         current.credits.transactions[`build_${requestId}`] = { type: 'build', credits: -1, created_at: now, request_id: requestId };
//       }
//       requests[requestId] = { requestId, status: 'reserved', mode, dayKey: policy.dayKey, dailyLimit: policy.dailyLimit, createdAt: now, cancelRequested: false };
//       createdRecord = true;
//       return current;
//     }, undefined, false);
//     const snapshot = tx.snapshot.val() || {};
//     const stored = snapshot.buildAccounting && snapshot.buildAccounting.requests && snapshot.buildAccounting.requests[requestId];
//     if (duplicateRecord || (!createdRecord && stored)) {
//       const existing = stored || duplicateRecord;
//       return res.status(409).json({ success: false, code: 'DUPLICATE_BUILD_REQUEST', message: existing && existing.status === 'cancelled' ? 'This build was canceled before starting.' : existing && existing.status === 'committed' ? 'This build request has already started.' : 'This build request has already been reserved or handled. Do not retry it with a new workflow.', request: existing || null });
//     }
//     if (!tx.committed) {
//       if (denial) return res.status(402).json({ success: false, code: 'NO_BUILD_ENTITLEMENT', message: denial.dailyRemaining <= 0 ? 'Your daily build limit has been reached and no build credits remain.' : 'No build entitlement is available.', account: denial });
//       return res.status(409).json({ success: false, message: 'Could not reserve the build entitlement atomically. Please retry with a new build request.' });
//     }
//     if (!stored) return res.status(409).json({ success: false, message: 'Build reservation was not persisted.' });
//     res.status(201).json({ success: true, request: stored, account: buildPolicy(snapshot, now) });
//   } catch (error) {
//     console.error('Build entitlement reservation failed:', error.code || error.message);
//     res.status(502).json({ success: false, message: 'Could not reserve a build entitlement in Firebase.' });
//   }
// });

// app.post('/api/builds/commit', requireAuthenticatedUser, requireBuildBridgeSecret, async (req, res) => {
//   if (!accountDatabaseReady(res)) return;
//   const requestId = cleanRequestId(req.body && req.body.requestId);
//   const runId = String(req.body && req.body.runId || '');
//   const branch = String(req.body && req.body.branch || '');
//   const serverId = String(req.body && req.body.serverId || '');
//   const repoSlug = String(req.body && req.body.repoSlug || '');
//   const runUrl = String(req.body && req.body.runUrl || '');
//   if (!requestId || !/^\d+$/.test(runId) || !/^web-build-[A-Za-z0-9_-]+$/.test(branch) || !['server1', 'server2'].includes(serverId) || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repoSlug)) {
//     return res.status(400).json({ success: false, message: 'Build commit metadata is invalid.' });
//   }
//   let recordError = null, duplicate = false;
//   const now = Date.now();
//   try {
//     const tx = await database.ref(`users/${req.firebaseUser.uid}`).transaction(current => {
//       recordError = null; duplicate = false;
//       current = current || {};
//       const record = current.buildAccounting && current.buildAccounting.requests && current.buildAccounting.requests[requestId];
//       if (!record) { recordError = 'The build reservation was not found.'; return; }
//       if (record.status === 'committed') {
//         if (String(record.runId) === runId) { duplicate = true; return current; }
//         recordError = 'This build request has already been committed to another workflow run.'; return;
//       }
//       if (record.status !== 'reserved') { recordError = `Cannot commit a build in state ${record.status || 'unknown'}.`; return; }
//       record.status = 'committed'; record.runId = runId; record.runUrl = runUrl;
//       record.branch = branch; record.serverId = serverId; record.repoSlug = repoSlug; record.committedAt = now;
//       return current;
//     }, undefined, false);
//     if (recordError) return res.status(409).json({ success: false, message: recordError });
//     if (!tx.committed) return res.status(409).json({ success: false, message: 'The build reservation could not be committed.' });
//     const record = tx.snapshot.val()?.buildAccounting?.requests?.[requestId];
//     if (!record || String(record.runId) !== runId) return res.status(409).json({ success: false, message: 'The committed build record does not match this workflow run.' });
//     res.json({ success: true, duplicate, request: record, account: buildPolicy(tx.snapshot.val()) });
//   } catch (error) {
//     console.error('Build accounting commit failed:', error.code || error.message);
//     res.status(502).json({ success: false, message: 'Could not save the GitHub workflow run to the account ledger.' });
//   }
// });

// app.post('/api/builds/release', requireAuthenticatedUser, requireBuildBridgeSecret, async (req, res) => {
//   if (!accountDatabaseReady(res)) return;
//   const requestId = cleanRequestId(req.body && req.body.requestId);
//   if (!requestId) return res.status(400).json({ success: false, message: 'A valid build request ID is required.' });
//   const now = Date.now();
//   let message = '', wasDuplicate = false;
//   try {
//     const tx = await database.ref(`users/${req.firebaseUser.uid}`).transaction(current => {
//       message = ''; wasDuplicate = false;
//       current = current || {};
//       const accounting = current.buildAccounting || {};
//       const record = accounting.requests && accounting.requests[requestId];
//       if (!record) { message = 'Build reservation not found.'; return; }
//       if (record.status === 'released' || record.status === 'cancelled') { wasDuplicate = true; return current; }
//       if (record.status === 'committed') { message = 'An accepted GitHub build cannot be released by this endpoint.'; return; }
//       if (record.status !== 'reserved') { message = `Cannot release a build in state ${record.status || 'unknown'}.`; return; }
//       if (record.mode === 'daily') {
//         const entry = accounting.daily && accounting.daily[record.dayKey];
//         const used = Math.max(0, Math.floor(Number(entry && typeof entry === 'object' ? entry.used : entry) || 0));
//         if (accounting.daily && record.dayKey) accounting.daily[record.dayKey] = { used: Math.max(0, used - 1), updatedAt: now };
//       } else if (record.mode === 'credit') {
//         current.credits = current.credits || {};
//         current.credits.balance = Math.max(0, Math.floor(Number(current.credits.balance) || 0)) + 1;
//         current.credits.transactions = current.credits.transactions || {};
//         current.credits.transactions[`refund_${requestId}`] = { type: 'build_refund', credits: 1, created_at: now, request_id: requestId };
//       }
//       record.status = 'released'; record.releasedAt = now; record.releaseReason = String(req.body && req.body.reason || 'Build did not dispatch').slice(0, 120);
//       return current;
//     }, undefined, false);
//     if (message) return res.status(message.includes('not found') ? 404 : 409).json({ success: false, message });
//     if (!tx.committed) return res.status(409).json({ success: false, message: 'The build reservation could not be released.' });
//     res.json({ success: true, duplicate: wasDuplicate, request: tx.snapshot.val()?.buildAccounting?.requests?.[requestId] || null, account: buildPolicy(tx.snapshot.val()) });
//   } catch (error) {
//     console.error('Build reservation release failed:', error.code || error.message);
//     res.status(502).json({ success: false, message: 'Could not release the unstarted build reservation.' });
//   }
// });

// app.post('/api/builds/cancel-request', requireAuthenticatedUser, requireBuildBridgeSecret, async (req, res) => {
//   if (!accountDatabaseReady(res)) return;
//   const requestId = cleanRequestId(req.body && req.body.requestId);
//   if (!requestId) return res.status(400).json({ success: false, message: 'A valid build request ID is required.' });
//   const now = Date.now();
//   let createdCancelledRecord = false;
//   try {
//     const tx = await database.ref(`users/${req.firebaseUser.uid}`).transaction(current => {
//       createdCancelledRecord = false;
//       current = current || {};
//       current.buildAccounting = current.buildAccounting || {};
//       current.buildAccounting.requests = current.buildAccounting.requests || {};
//       const records = current.buildAccounting.requests;
//       if (!records[requestId]) {
//         records[requestId] = { requestId, status: 'cancelled', mode: null, charge: 0, createdAt: now, cancelRequested: true, cancelRequestedAt: now };
//         createdCancelledRecord = true;
//       } else {
//         records[requestId].cancelRequested = true;
//         records[requestId].cancelRequestedAt = now;
//       }
//       return current;
//     }, undefined, false);
//     if (!tx.committed) return res.status(409).json({ success: false, message: 'Could not record the cancellation request.' });
//     const record = tx.snapshot.val()?.buildAccounting?.requests?.[requestId] || null;
//     res.json({ success: true, createdCancelledRecord, request: record, account: buildPolicy(tx.snapshot.val()) });
//   } catch (error) {
//     console.error('Build cancellation intent write failed:', error.code || error.message);
//     res.status(502).json({ success: false, message: 'Could not record the build cancellation request.' });
//   }
// });

// app.post('/api/builds/resolve', requireAuthenticatedUser, requireBuildBridgeSecret, async (req, res) => {
//   if (!accountDatabaseReady(res)) return;
//   const requestId = cleanRequestId(req.body && req.body.requestId);
//   const expectedRunId = req.body && req.body.runId != null ? String(req.body.runId) : '';
//   if (!requestId) return res.status(400).json({ success: false, message: 'A valid build request ID is required.' });
//   try {
//     const snapshot = await database.ref(`users/${req.firebaseUser.uid}/buildAccounting/requests/${requestId}`).once('value');
//     const record = snapshot.val();
//     if (!record) return res.status(404).json({ success: false, message: 'Build request was not found for this signed-in account.' });
//     if (expectedRunId && String(record.runId || '') !== expectedRunId) return res.status(403).json({ success: false, message: 'This workflow run does not belong to the requested build.' });
//     res.set('Cache-Control', 'no-store');
//     res.json({ success: true, request: record });
//   } catch (error) {
//     console.error('Build request lookup failed:', error.code || error.message);
//     res.status(502).json({ success: false, message: 'Could not read the build request record.' });
//   }
// });

// app.post('/api/orders', requireAuthenticatedUser, async (req, res) => {
//   if (!paymentReady(res)) return;
//   try {
//     const productId = String(req.body.product_id || '');
//     const product = PRODUCTS[productId];
//     if (!product) return res.status(400).json({ success: false, message: 'Unknown product ID.' });
//     let amount = product.amount;
//     if (productId === 'gold_plan') {
//       const snap = await database.ref(`users/${req.firebaseUser.uid}/payments`).once('value');
//       const prior = Object.values(snap.val() || {}).filter(p => p && p.verified === true && p.status === 'paid' && p.product_id === 'gold_plan').length;
//       amount = prior === 0 ? product.firstAmount : product.repeatAmount;
//     }
//     const order = await razorpay.orders.create({
//       amount, currency: product.currency,
//       receipt: `${productId}_${req.firebaseUser.uid.slice(0, 8)}_${Date.now()}`.slice(0, 40),
//       notes: { uid: req.firebaseUser.uid, product_id: productId }
//     });
//     await database.ref(`paymentOrders/${order.id}`).set({
//       uid: req.firebaseUser.uid, product_id: productId, amount, currency: product.currency,
//       status: 'created', createdAt: admin.database.ServerValue.TIMESTAMP
//     });
//     res.json({ success: true, order_id: order.id, amount, currency: product.currency, key_id: keyId, product_id: productId });
//   } catch (error) {
//     console.error('Order creation failed:', { statusCode: error.statusCode || null, code: error.error && error.error.code || error.code || null, description: error.error && error.error.description || error.description || error.message || 'Unknown Razorpay error' });
//     const detail = error.error && error.error.description || error.description;
//     res.status(502).json({ success: false, message: detail ? `Razorpay rejected the order: ${detail}` : 'Razorpay rejected the order. Check server terminal for the safe error code, and confirm the Key ID and Key Secret are a matching pair from the same mode.' });
//   }
// });

// app.post('/api/payments/verify', requireAuthenticatedUser, async (req, res) => {
//   if (!paymentReady(res)) return;
//   const paymentId = String(req.body.razorpay_payment_id || '');
//   const orderId = String(req.body.razorpay_order_id || '');
//   const signature = String(req.body.razorpay_signature || '');
//   if (!paymentId || !orderId || !signature) return res.status(400).json({ success: false, message: 'Missing Razorpay verification fields.' });
//   const expected = crypto.createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex');
//   const left = Buffer.from(expected); const right = Buffer.from(signature);
//   if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return res.status(400).json({ success: false, message: 'Razorpay payment signature verification failed.' });
//   try {
//     const orderSnapshot = await database.ref(`paymentOrders/${orderId}`).once('value');
//     const orderRecord = orderSnapshot.val();
//     if (!orderRecord || orderRecord.uid !== req.firebaseUser.uid) return res.status(403).json({ success: false, message: 'Payment order does not belong to the signed-in account.' });
//     const product = PRODUCTS[orderRecord.product_id];
//     if (!product) return res.status(400).json({ success: false, message: 'Product configuration for this order is missing.' });
//     const payment = await razorpay.payments.fetch(paymentId);
//     if (payment.order_id !== orderId || Number(payment.amount) !== Number(orderRecord.amount) || payment.currency !== orderRecord.currency || payment.status !== 'captured') {
//       return res.status(409).json({ success: false, message: 'Payment is not captured or its order/amount/currency does not match. No account benefits were applied.' });
//     }
//     const userRef = database.ref(`users/${req.firebaseUser.uid}`);
//     let wasDuplicate = false;
//     const transaction = await userRef.transaction(current => {
//       current = current || {};
//       current.payments = current.payments || {};
//       if (current.payments[paymentId] && current.payments[paymentId].verified === true) { wasDuplicate = true; return current; }
//       const now = Date.now();
//       current.payments[paymentId] = { payment_id: paymentId, order_id: orderId, product_id: orderRecord.product_id, amount: Number(orderRecord.amount), currency: orderRecord.currency, status: 'paid', verified: true, created_at: now, user_email: req.firebaseUser.email || '' };
//       if (product.type === 'credits') {
//         current.credits = current.credits || {};
//         current.credits.balance = Math.max(0, Number(current.credits.balance) || 0) + Number(product.credits);
//         current.credits.transactions = current.credits.transactions || {};
//         current.credits.transactions[paymentId] = { type: 'purchase', credits: Number(product.credits), amount: Number(orderRecord.amount), created_at: now, payment_id: paymentId };
//       } else {
//         const oldSub = current.subscription || {};
//         const oldExpiry = Number(oldSub.subscription_expires_at) || 0;
//         const base = Math.max(now, oldExpiry);
//         current.subscription = {
//           plan_type: product.name,
//           subscription_expires_at: base + Number(product.durationDays) * 86400000,
//           daily_build_limit: Number(product.dailyLimit), payment_id: paymentId,
//           user_email: req.firebaseUser.email || '', product_id: orderRecord.product_id, updated_at: now
//         };
//       }
//       return current;
//     }, undefined, false);
//     if (!transaction.committed) return res.status(500).json({ success: false, message: 'Firebase did not commit the verified purchase. Contact support with your payment ID.' });
//     await database.ref(`paymentOrders/${orderId}`).update({ status: 'paid', payment_id: paymentId, verifiedAt: admin.database.ServerValue.TIMESTAMP });
//     const message = wasDuplicate ? 'This payment was already processed; it was not credited twice.' : product.type === 'credits' ? `${product.credits} verified build credits added to your Firebase account.` : `${product.name} verified and saved to your Firebase account.`;
//     res.json({ success: true, duplicate: wasDuplicate, message });
//   } catch (error) {
//     console.error('Payment verification/storage failed:', error.statusCode || error.message);
//     res.status(502).json({ success: false, message: 'Could not verify/store this payment. No success was reported; contact support with the payment ID.' });
//   }
// });

// app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));
// function getLocalIpAddresses() {
//   const interfaces = os.networkInterfaces(), addresses = [];
//   for (const name of Object.keys(interfaces)) for (const net of interfaces[name] || []) if (net.family === 'IPv4' && !net.internal) addresses.push({ name, address: net.address });
//   return addresses;
// }
// app.listen(PORT, '0.0.0.0', () => {
//   console.log(`APK Creator Pro backend listening on ${PORT}`);
//   console.log(`Health: http://localhost:${PORT}/api/health`);
//   for (const ip of getLocalIpAddresses()) console.log(`Local network: http://${ip.address}:${PORT}`);
// });
