# APK Creator Premium Web Server & Subscription Portal

This directory contains the web-based Premium portal for **APK Creator Pro**. It provides a modern interface where users can view premium subscription options, select plans, and purchase subscriptions that sync back to the APK Creator Android application.

---

## 🌐 How to Deploy Live on GitHub Pages or Vercel

### Deploy to GitHub Pages
1. Push the contents of `website/` (`index.html`, `styles.css`, `app.js`, `.nojekyll`) to your GitHub repository.
2. Go to your repository settings on GitHub -> **Settings** -> **Pages**.
3. Under **Build and deployment**, select **Source**: `Deploy from a branch` -> **Branch**: `main` (or `master`) and `/ (root)`.
4. Click **Save**. Your site will be published at `https://<username>.github.io/<repo>/`.

---

## 🚀 How to Run the Website Locally

### Option 1: Using Node.js (Recommended)
1. Open a terminal / command prompt in this `website/` directory:
   ```bash
   cd website
   ```
2. Install dependencies (if running for the first time):
   ```bash
   npm install
   ```
3. Start the server:
   ```bash
   npm start
   ```
   The server will run on **http://localhost:3000** (Accessible in Android Emulator at **http://10.0.2.2:3000**).

---

### Option 2: Using Python HTTP Server (No Node required)
If you just want to serve the static HTML/CSS/JS without Node:
```bash
python -m http.server 3000
```

---

## 💰 How to Add New Plans or Change Prices

All plan configurations are managed in a single, clean JavaScript file: **`website/app.js`**.

Open `website/app.js` and locate the `PLANS` array at the top of the file:

```javascript
const PLANS = [
    {
        id: "gold_plan",
        name: "Gold Plan",
        priceText: "₹19 / month",
        amountInPaise: 1900,
        dailyLimit: 10,
        durationDays: 30,
        badge: "FEATURED (10 BUILDS / DAY)",
        isHighlighted: true,
        buttonText: "Subscribe Gold Plan (₹19)",
        features: [
            "10 Cloud Builds Per Day for 30 Days",
            "Custom GitHub Server (GITHUB_REPO_2 & TOKEN)",
            "Firebase Subscription Online Verification",
            "Dual-Server Auto Round-Robin Switching"
        ]
    },
    ...
];
```

### 1. Changing an Existing Plan Price
To update a plan price, simply change its `priceText`, `amountInPaise` (1 INR = 100 paise), and `buttonText`:
```javascript
// Example: Changing Gold Plan price to ₹19
priceText: "₹19 / month",
amountInPaise: 1900,
buttonText: "Subscribe Gold Plan (₹19)",
```

---

## 📱 Android Synchronization

When opened inside the Android app's `WebsiteActivity`:
1. The app injects a native `window.AndroidBridge` object into the web page.
2. When a user purchases a plan, `confirmPayment()` or native Razorpay triggers `window.AndroidBridge.onPremiumPurchased(...)`.
3. Native Android stores the user's plan in SharedPreferences (`persistent_daily_quota_store`) and Firebase Realtime Database (`users/{uid}/subscription`), instantly upgrading the user's daily build quota.

## Build credits and Android integration

The portal now includes horizontally scrollable build-credit packs above Gold and Platinum memberships. The browser preview stores its displayed credit balance in `localStorage` (`apk_build_credits`). This is for UI/demo continuity only and is not secure quota enforcement.

For native Android integration, implement these optional JavaScript bridge methods in the app's WebView bridge:

- `startCreditPurchase(packId, credits, amountInPaise)` — start the native payment flow for a credit pack.
- `onCreditsPurchased(creditsAdded, newBalance, paymentId)` — send a verified purchase to the app and persist it against the signed-in account.

The existing membership bridge methods remain supported: `startRazorpayPayment(...)` and `onPremiumPurchased(...)`.

**Production requirement:** the Razorpay handler in a website is not proof of payment. Verify the Razorpay payment signature on a trusted server before adding credits or changing a quota. `/api/buy-credits` currently validates request shape and logs the request, but intentionally returns `verified: false`; it does not grant authoritative server-side credits. The build service must deduct one credit when a build is accepted after the user's daily allowance is exhausted.


## APK Creator Web authentication and build entitlement bridge

APK Creator Web and APK Creator Pro use the existing Firebase project (`login-page-ea453`) and the same user records under `users/{uid}`. Because different website origins do not share browser-local Firebase persistence automatically, the account panel provides a user-initiated popup handoff: **Sync from APK Creator Pro** on Web, or **Sync from APK Creator Web** on Pro. The backend validates the current Firebase ID token, restricts both origins, mints a Firebase custom token server-side, and returns it only to the exact allowed popup origin. After the first secure popup pairing, both origins retain the same random 256-bit browser-pair ID. Later login/logout events are published through the Pro backend and reconciled by the other open site. When a paired site needs to sign in, the backend verifies the server-stored pair record and mints a short-lived Firebase custom token on demand; the token is returned only in a no-store API response, never in the URL. The receiving site checks the nonce, target origin, and resulting Firebase UID. First-time pairing still requires the user-initiated popup handoff because browser storage and Firebase local persistence are origin-scoped.

### Required Render environment settings

Keep the existing payment and Firebase variables in place. In addition configure:

- `ALLOWED_ORIGINS`: exact allowed frontend origins, comma-separated (for the current setup include `https://mayuresh-300.github.io`, `https://android-studio-web-version-coral.vercel.app`, `https://online-premium-website-for-app.onrender.com` if the Pro site is opened on Render, and only the local origins you use).
- `AUTH_BRIDGE_ALLOWED_ORIGINS`: exact allowed popup target origins, including the Web Vercel origin and Pro GitHub Pages origin.
- `BUILD_BRIDGE_SHARED_SECRET`: a long random secret, identical to the `BUILD_BRIDGE_SHARED_SECRET` configured on the Web build backend. Replace the example placeholder. Never put it in browser code or commit it.
- Existing `FIREBASE_PROJECT_ID=login-page-ea453`, the exact existing `FIREBASE_DATABASE_URL`, and valid Firebase Admin credentials must remain correctly configured.

Deploy `FIREBASE_REALTIME_DATABASE_RULES.json` to the existing Realtime Database Rules after reviewing it with any extra paths used by your project. It keeps client writes to subscription, credit, payment, and build-accounting records disabled; Firebase Admin on the backend can still update them. Do not remove existing Razorpay test/live configuration when deploying this change.

### How the Web build quota is enforced

The Web build backend calls `/api/builds/reserve` before creating or dispatching the GitHub Actions workflow. APK Creator Pro validates the Firebase ID token server-side, derives the UID from that verified token, and uses a Realtime Database transaction to consume the daily allowance first and one purchased credit after the daily allowance is exhausted. The request ledger is stored under `users/{uid}/buildAccounting/requests/{requestId}`. Direct browser calls cannot choose another UID or set their own credit/plan values. Only a reservation that did not dispatch to GitHub can be released/refunded. This ZIP's source had no explicit failed/canceled-build refund policy; accepted GitHub runs therefore remain charged even when the workflow later fails or is canceled.

### Deployment checks

After deployment, open `https://online-premium-website-for-app.onrender.com/api/health` and verify `firebaseAdmin: true`; preserve all current Razorpay values. Open the Web backend's `/api/health` and confirm `entitlementConfigured: true` plus the expected configured GitHub server. Then test login handoff, remote sign-out, allowed build, no-entitlement rejection, Stop/cancel, and the resulting credit/quota count using a test user. Static code checks do not prove live Firebase, GitHub Actions, or Razorpay operation.
