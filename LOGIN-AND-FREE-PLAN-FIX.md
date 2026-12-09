# Login panel and Free-plan status fix

- The login panel opens when a plan or credit pack is selected while signed out. After Firebase confirms Google sign-in, it closes automatically and resumes that selected purchase.
- When subscription read succeeds but no active subscription exists, the account shows `You are on the Free plan · 3 builds/day`, even if the account has credits. A real subscription-read permission error is still shown as an error rather than being misreported as Free.
- Credits are read separately from `users/{uid}/credits/balance`.
- Fill the real Firebase Web App configuration in both `firebase-auth.js` files. The uploaded source has placeholders and cannot authenticate until configured.
- The browser checkout expects your existing trusted backend endpoints `/api/orders` and `/api/payments/verify`. Keep `.env`, service-account JSON, and server files out of this frontend patch ZIP.
- Set `build-api-base` in `docs/index.html` to your deployed backend HTTPS URL before publishing. Root `index.html` is configured for `http://localhost:3000`.
