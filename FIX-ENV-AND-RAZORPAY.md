# Fix `.env`, Firebase Admin, and Razorpay setup

## A. Important: Razorpay needs TWO matching values
- `RAZORPAY_KEY_ID` is the public Key ID, usually starts `rzp_test_` or `rzp_live_`.
- `RAZORPAY_KEY_SECRET` is the private secret.
A secret by itself is not enough to initialize Razorpay Checkout or create orders. Razorpay documents that an API-key pair comprises both values, and the dashboard shows the Key ID while the secret is only shown when generated. See: https://razorpay.com/docs/payments/dashboard/settings/api-keys/

If you only have the secret and no Key ID visible in Dashboard, go to Razorpay Dashboard > make sure Test Mode is selected > Account & Settings > API Keys > Generate Key. Save BOTH values together. If regenerating a key, replace both old values with the new pair. Do not paste the secret into chat or commit it to GitHub.

## B. Local setup (VS Code / PowerShell)
1. Extract this project into your real repo folder.
2. In that folder, make `.env` by copying `.env.example`.
3. Edit `.env`: replace ONLY these three placeholder values:
   - `CHANGE_THIS_TO_YOUR_EXACT_REALTIME_DATABASE_URL`: the exact database URL from Firebase Console > Realtime Database.
   - `CHANGE_THIS_TO_YOUR_RAZORPAY_KEY_ID`: the matching Key ID from the Razorpay dashboard, usually begins `rzp_test_` while in test mode.
   - `CHANGE_THIS_TO_YOUR_RAZORPAY_KEY_SECRET`: the matching private Key Secret.
   Keep `PORT=3000`, `FIREBASE_PROJECT_ID=login-page-ea453`, `FIREBASE_SERVICE_ACCOUNT_PATH=./serviceAccountKey.json`, and `ALLOWED_ORIGINS=...` unchanged unless you know you need different settings.
4. Firebase service account: open Firebase Console > Project settings > Service accounts > Generate new private key. Save the downloaded JSON as `serviceAccountKey.json` in the same folder as `server.js`. This file is secret and `.gitignore` excludes it. Never upload it to GitHub or send it in chat.
5. Run these commands:
   ```powershell
   npm install
   npm start
   ```
6. Open `http://localhost:3000/api/health`. Correct config reports `firebaseAdmin: true`, `razorpayConfigured: true`, and missing configuration as an empty array. The `razorpayMode` should say `test` while using `rzp_test_...`.

## C. Exact Razorpay key ID location
In Razorpay Dashboard, select **Test Mode** (not Live) > Account & Settings > API Keys > Generate Key. The modal shows Key ID and Key Secret. Key ID is not the secret. Save both. Razorpay only shows the secret at generation, so keep it safe.

## D. If health says something is off
- `FIREBASE_DATABASE_URL` missing: `.env` not created/loaded or exact database URL not filled in.
- Firebase service-account file not found: ensure `serviceAccountKey.json` is beside `server.js`, with spelling exactly as in `.env`.
- `RAZORPAY_KEY_ID` missing: secret-only is insufficient; get the matching Key ID from dashboard.
- `RAZORPAY_KEY_SECRET` missing: add secret into `.env`, without quotes unless required by the value.
- `razorpayMode: test`: expected during development. Test Mode does not charge real money.
- Health endpoint returns 503 while configuration is incomplete; `/api/info` only means the website server is running.

## E. Why plans could not be paid
Previous code directly opened Checkout with a hardcoded key and the backend had only fake `/api/buy` / `/api/buy-credits` log endpoints. This project now uses `/api/orders` and `/api/payments/verify`; the browser sends the signed-in Firebase ID token, the backend creates a server-priced order, verifies Razorpay's signature and captured payment, then writes to `users/{uid}/payments`, `users/{uid}/subscription` or `users/{uid}/credits`.

The GitHub Pages version cannot run Node.js itself. Deploy `server.js` to Render or another Node host, set the same environment variables in that provider's Environment settings, then change the `build-api-base` meta tag in `docs/index.html` from `https://YOUR-BACKEND-URL` to the real HTTPS backend URL. Root `index.html` is set to local `http://localhost:3000` for local testing. `ALLOWED_ORIGINS` must contain `https://mayuresh-300.github.io` and any local origin you actually use.

## F. Security and Android compatibility
`.env` and `serviceAccountKey.json` are excluded from Git. Do not expose the Razorpay secret in browser code. The web purchase flow is server-verified. The existing Android WebView/native `startRazorpayPayment` branch still uses the native payment callback and needs a separate change to send native purchases through this same verification backend before those purchases become authoritative/synchronized. Do not publish Firebase rules that block Android writes until that migration is handled.
