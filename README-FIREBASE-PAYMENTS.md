# Firebase profile + verified Razorpay payments

## Required before deployment
1. In both `firebase-auth.js` and `docs/firebase-auth.js`, fill in the real Firebase Web App `apiKey`, `messagingSenderId`, `appId`, and the exact Realtime Database URL. The project ID is set to `login-page-ea453`.
2. Add your GitHub Pages domain to Firebase Authentication > Settings > Authorized domains.
3. Configure Realtime Database rules from `FIREBASE_REALTIME_DATABASE_RULES.json`. These rules allow profile writes by the authenticated owner only; the backend Admin SDK writes verified payment/subscription/credit data. They intentionally block client subscription/credit writes, so migrate/stop old direct Android writes before relying on them.
4. Deploy the Node backend to a server such as Render. GitHub Pages cannot run `server.js`. Set environment variables from `.env.example` in the host dashboard; never commit `.env` or service-account JSON. `FIREBASE_SERVICE_ACCOUNT_JSON` must be the full service account JSON as a secret environment variable; `FIREBASE_DATABASE_URL` is the RTDB URL. Use a Razorpay test key ID and matching test secret first.
5. In `index.html` and `docs/index.html`, set `<meta name="build-api-base" content="https://YOUR-DEPLOYED-BACKEND">` to the backend's actual HTTPS URL.
6. Set `ALLOWED_ORIGINS` to the exact website origins, comma-separated.
7. Run `npm install` and `npm start`; verify `/api/health` reports `firebaseAdmin:true` and `razorpayConfigured:true`.

## Payment data model
- `users/{uid}/profile`: identity profile (client can write its own validated profile).
- `users/{uid}/subscription`: server-written active plan.
- `users/{uid}/credits/balance`: server-written current credits.
- `users/{uid}/credits/transactions/{paymentId}`: server-written credit purchase history.
- `users/{uid}/payments/{paymentId}`: server-written verified payment record.
- `paymentOrders/{orderId}`: server-only pending order record.

The browser sends a Firebase ID token. The server verifies the token, creates a Razorpay order using a server-controlled catalog, verifies checkout signature, fetches payment from Razorpay, checks captured status/amount/order/currency, and updates the user's data idempotently. Client-side simulation no longer grants benefits.

## Important compatibility note
The Android WebView's existing native Razorpay bridge still follows its own native flow. This web backend does not secure native payments automatically. To make Android purchases authoritative too, route native payment verification through the same backend and stop directly trusting `onPremiumPurchased` callbacks. Do not publish the restrictive rules until this migration is handled.
