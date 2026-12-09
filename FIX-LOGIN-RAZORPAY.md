# Fix Google login panel and Razorpay key diagnostics

## Google login
The login panel now opens when a user selects any plan or credit pack while signed out. After Google sign-in succeeds, the selected purchase resumes.

Before login can work, fill the actual Firebase Web App config in BOTH `firebase-auth.js` and `docs/firebase-auth.js`. The `YOUR_...` values are placeholders and intentionally cannot authenticate. Get values from Firebase Console → Project settings → Your apps → Web app. Also enable Google provider under Authentication → Sign-in method and add `mayuresh-300.github.io`, `localhost`, and `127.0.0.1` to Authorized domains as needed.

## Razorpay key pair
`RAZORPAY_KEY_ID` is not the secret. It normally starts with `rzp_test_` or `rzp_live_`. `RAZORPAY_KEY_SECRET` must be the matching secret from the same pair and same mode. The health endpoint now reports `razorpayKeyIdPrefixValid` and a sanitized `razorpayKeyIdHint` (never the secret). If the mode is `not-configured`, read `configurationErrors`.

If the key ID starts `rzp_test_`, use its matching test secret; if it starts `rzp_live_`, use its matching live secret. Never switch to live mode just to remove the error. Restart `npm start` after every `.env` edit.

## Validation
Run `node --check server.js`, `node --check app.js`, and `node --check docs/app.js`. Confirm `/api/health` and test Google login before attempting a Razorpay test payment.
