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
