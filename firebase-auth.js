/*
 * Reusable Google/Firebase account widget for APK Creator Pro.
 *
 * Setup:
 * 1. Register a Web App in Firebase project login-page-ea453.
 * 2. Put its Web SDK config in window.APK_CREATOR_FIREBASE_CONFIG
 *    before loading this file, or fill the config object below.
 * 3. Enable Google in Firebase Authentication and authorize each site's domain.
 *
 * Reuse on another site by including Firebase compat app/auth scripts,
 * defining window.APK_CREATOR_FIREBASE_CONFIG, then loading this file.
 */
(function () {
  "use strict";

  const defaultConfig = {
    apiKey: "AIzaSyAbvwg6v6my1yuBlHerehZ0Lc1TC26HQ3k",
    authDomain: "login-page-ea453.firebaseapp.com",
    databaseURL: "https://login-page-ea453-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "login-page-ea453",
    appId: "1:1006256283474:web:f8075b3b309006a997e48b",
    messagingSenderId: "1006256283474"
  };

  const config = Object.assign({}, defaultConfig, window.APK_CREATOR_FIREBASE_CONFIG || {});
  const requiredConfig = ["apiKey", "authDomain", "projectId", "appId"];
  const configured = requiredConfig.every(key =>
    typeof config[key] === "string" &&
    config[key].trim() &&
    !config[key].startsWith("YOUR_")
  );

  let auth = null;
  let currentUser = null;
  let loginOverlay = null;
  let initialized = false;
  let guestDismissed = false;
  let accountLoadGeneration = 0;

  function byId(id) {
    return document.getElementById(id);
  }

  function setEmail(email) {
    const el = byId("user-email");
    if (el) el.textContent = email || "Guest User";
  }

  function showMessage(message, isError) {
    const el = byId("firebase-login-message");
    if (!el) return;
    el.textContent = message;
    el.classList.toggle("is-error", !!isError);
  }

  function ensureStyles() {
    if (byId("apk-firebase-auth-styles")) return;
    const style = document.createElement("style");
    style.id = "apk-firebase-auth-styles";
    style.textContent = `
      #apk-login-gate{position:fixed;inset:0;z-index:99999;display:none;align-items:center;justify-content:center;padding:24px;background:radial-gradient(ellipse at 50% 0%,rgba(224,143,63,.14),transparent 55%),#090909;color:#f8f4ed;font-family:Manrope,"DM Sans",system-ui,sans-serif}
      #apk-login-gate.is-open{display:flex}
      #apk-login-gate .apk-login-card{width:min(100%,460px);padding:clamp(28px,6vw,48px);border:1px solid rgba(231,163,87,.28);border-radius:28px;background:linear-gradient(145deg,rgba(30,23,17,.98),rgba(12,12,12,.99));box-shadow:0 24px 100px rgba(0,0,0,.58);text-align:center}
      #apk-login-gate .apk-login-mark{display:grid;place-items:center;width:58px;height:58px;margin:0 auto 24px;border:1px solid rgba(235,158,79,.4);border-radius:19px;color:#f5a04f;background:rgba(235,158,79,.1);font-size:28px}
      #apk-login-gate .apk-login-eyebrow{font-size:11px;font-weight:800;letter-spacing:.2em;color:#e8a15b}
      #apk-login-gate h2{margin:12px 0;font-size:clamp(26px,5vw,34px);letter-spacing:-.04em}
      #apk-login-gate p{margin:0 auto 25px;max-width:330px;color:#b8b0a6;line-height:1.65;font-size:14px}
      #apk-login-gate .apk-google-button{display:flex;align-items:center;justify-content:center;gap:12px;width:100%;min-height:52px;border:0;border-radius:14px;background:#f5a04f;color:#17100a;font:800 15px Manrope,system-ui,sans-serif;cursor:pointer}
      #apk-login-gate .apk-google-button:disabled{opacity:.65;cursor:wait}
      #apk-login-gate .apk-google-g{display:grid;place-items:center;width:23px;height:23px;border-radius:50%;background:white;color:#4285f4;font:bold 16px Arial}
      #apk-login-gate .apk-guest-button{margin-top:14px;padding:10px 14px;border:0;background:transparent;color:#b8b0a6;font:600 13px Manrope,system-ui,sans-serif;cursor:pointer}
      #apk-login-gate .apk-login-message{min-height:20px;margin:14px 0 0;color:#d7c8b5;font-size:12px;overflow-wrap:anywhere}
      #apk-login-gate .apk-login-message.is-error{color:#ff8c82}
      #firebase-account-button{margin-top:8px;padding:9px 15px;border:1px solid rgba(235,158,79,.42);border-radius:12px;background:rgba(235,158,79,.09);color:#f4a45b;font:700 13px Manrope,system-ui,sans-serif;cursor:pointer}
      #firebase-account-button:hover{background:rgba(235,158,79,.17)}
      @media(max-width:620px){#apk-login-gate{padding:16px}#apk-login-gate .apk-login-card{border-radius:22px}}
    `;
    document.head.appendChild(style);
  }

  function createGate() {
    if (loginOverlay) return loginOverlay;
    ensureStyles();
    const overlay = document.createElement("div");
    overlay.id = "apk-login-gate";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "apk-login-title");
    overlay.innerHTML = `
      <section class="apk-login-card">
        <div class="apk-login-mark" aria-hidden="true">✦</div>
        <div class="apk-login-eyebrow">YOUR DEVELOPER ACCOUNT</div>
        <h2 id="apk-login-title">Welcome back.</h2>
        <p id="apk-login-description">Choose your Google account to continue. Your membership and build credits can follow your account across supported apps.</p>
        <button type="button" class="apk-google-button" id="apk-google-signin">
          <span class="apk-google-g" aria-hidden="true">G</span>
          <span>Select Google account</span>
        </button>
        <button type="button" class="apk-guest-button" id="apk-continue-guest">Continue as guest</button>
        <div id="firebase-login-message" class="apk-login-message" role="status" aria-live="polite"></div>
      </section>`;
    document.body.appendChild(overlay);
    overlay.querySelector("#apk-google-signin").addEventListener("click", signIn);
    overlay.querySelector("#apk-continue-guest").addEventListener("click", function () {
      guestDismissed = true;
      overlay.classList.remove("is-open");
    });
    loginOverlay = overlay;
    return overlay;
  }

  function openLogin() {
    const gate = createGate();
    gate.classList.add("is-open");
    guestDismissed = false;
    const button = byId("apk-google-signin");
    if (button) button.focus();
    if (!configured) {
      showMessage("Firebase setup is incomplete. Add the Web App configuration to enable Google Sign-In.", true);
    } else {
      showMessage("Select the Google account you want to use.", false);
    }
  }

  async function signIn() {
    if (!configured || !window.firebase || !auth) {
      showMessage("Google Sign-In is not configured yet. Add the Firebase Web App config and reload.", true);
      return;
    }

    // In an Android WebView, use the native app's existing sign-in flow.
    if (window.AndroidBridge) {
      if (typeof window.AndroidBridge.requestGoogleSignIn === "function") {
        try {
          window.AndroidBridge.requestGoogleSignIn();
          showMessage("Complete Google Sign-In in the Android app.", false);
        } catch (error) {
          showMessage("Could not open Android sign-in. " + error.message, true);
        }
      } else {
        showMessage("Sign in through the Android app's Settings first. The native bridge needs a sign-in callback to share the authenticated user here.", true);
      }
      return;
    }

    const button = byId("apk-google-signin");
    if (button) button.disabled = true;
    showMessage("Opening Google account selection…", false);
    try {
      const provider = new firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await auth.signInWithPopup(provider);
    } catch (error) {
      console.error("Google Sign-In failed:", error);
      if (error && ["auth/popup-blocked", "auth/operation-not-supported-in-this-environment"].includes(error.code)) {
        try {
          await auth.signInWithRedirect(new firebase.auth.GoogleAuthProvider());
          return;
        } catch (redirectError) {
          error = redirectError;
        }
      }
      showMessage(
        error && error.code === "auth/unauthorized-domain"
          ? "This domain is not authorized in Firebase Authentication settings."
          : (error.message || "Google Sign-In failed. Please try again."),
        true
      );
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function signOut() {
    if (window.AndroidBridge) {
      if (typeof window.AndroidBridge.requestGoogleSignOut === "function") {
        window.AndroidBridge.requestGoogleSignOut();
      } else {
        alert("Sign out using Settings in the Android app.");
      }
      return;
    }
    if (auth) {
      try { await auth.signOut(); }
      catch (error) { console.error("Sign-out failed:", error); }
    }
  }

  function ensureAccountButton() {
    const emailElement = byId("user-email");
    if (!emailElement) return null;
    let button = byId("firebase-account-button");
    if (!button) {
      button = document.createElement("button");
      button.id = "firebase-account-button";
      button.type = "button";
      button.className = "firebase-account-button";
      emailElement.insertAdjacentElement("afterend", button);
    }
    return button;
  }

  function renderUser(user) {
    const email = user && user.email ? user.email : "";
    setEmail(email || (window.AndroidBridge && getAndroidEmail()) || "Guest User");
    const button = ensureAccountButton();
    if (button) {
      button.textContent = user || (window.AndroidBridge && getAndroidEmail()) ? "Sign out" : "Sign in with Google";
      button.onclick = user || window.AndroidBridge ? signOut : openLogin;
    }

    if (typeof window.renderUserStatus === "function") {
      window.renderUserStatus();
      // Re-apply Firebase identity after app.js has rendered its account panel.
      setEmail(email || (window.AndroidBridge && getAndroidEmail()) || "Guest User");
    }

    if (user) {
      if (loginOverlay) loginOverlay.classList.remove("is-open");
      window.apkRemoteAccountState = { uid: user.uid, loading: true, credits: 0, subscription: null, error: null };
      if (typeof window.renderUserStatus === "function") window.renderUserStatus();
      loadRemoteAccount(user.uid);
    } else {
      // Never show a previous account's cached membership or credits after sign-out.
      accountLoadGeneration++;
      window.apkRemoteAccountState = { uid: null, loading: false, credits: 0, subscription: null, error: null };
      if (typeof window.renderUserStatus === "function") window.renderUserStatus();
      if (window.AndroidBridge && getAndroidEmail()) {
        if (loginOverlay) loginOverlay.classList.remove("is-open");
      } else if (!guestDismissed) {
        openLogin();
      }
    }

    window.dispatchEvent(new CustomEvent("apkcreator-auth-changed", {
      detail: { user: user ? { uid: user.uid, email: user.email, displayName: user.displayName } : null }
    }));
  }

  function getAndroidEmail() {
    try {
      return window.AndroidBridge && typeof window.AndroidBridge.getUserEmail === "function"
        ? (window.AndroidBridge.getUserEmail() || "")
        : "";
    } catch (_) { return ""; }
  }

  async function loadRemoteAccount(uid) {
    const generation = ++accountLoadGeneration;
    const state = { uid, loading: true, credits: 0, subscription: null, error: null };
    window.apkRemoteAccountState = state;
    if (typeof window.renderUserStatus === "function") window.renderUserStatus();

    const db = window.apkFirebase && window.apkFirebase.database;
    if (!db) {
      if (window.apkFirebaseUser && window.apkFirebaseUser.uid === uid) {
        window.apkRemoteAccountState = { uid, loading: false, credits: 0, subscription: null, error: "database-not-configured" };
        if (typeof window.renderUserStatus === "function") window.renderUserStatus();
        const status = byId("user-status");
        if (status) status.textContent = "Free Tier · database not configured";
      }
      return;
    }

    try {
      // Canonical shared schema: users/{uid}/subscription and
      // users/{uid}/credits/balance. These are reads only; payment grants
      // must be written by a trusted, payment-verifying backend.
      const results = await Promise.all([
        db.ref("users/" + uid + "/subscription").once("value"),
        db.ref("users/" + uid + "/credits/balance").once("value")
      ]);
      if (generation !== accountLoadGeneration || !window.apkFirebaseUser || window.apkFirebaseUser.uid !== uid) return;

      const subscription = results[0].val();
      const rawCredits = results[1].val();
      const credits = Math.max(0, Math.floor(Number(rawCredits || 0)));
      window.apkRemoteAccountState = { uid, loading: false, credits, subscription: subscription || null, error: null };
      if (typeof window.renderUserStatus === "function") window.renderUserStatus();

      const status = byId("user-status");
      if (status) {
        const plan = String((subscription && subscription.plan_type) || "free");
        const expiresAt = Number((subscription && subscription.subscription_expires_at) || 0);
        const limit = Number((subscription && subscription.daily_build_limit) || 3);
        status.textContent = plan.toLowerCase() !== "free" && expiresAt > Date.now()
          ? `${plan} · ${limit} builds/day`
          : "Free Tier · 3 builds/day";
      }
    } catch (error) {
      console.error("Remote account data read failed:", error);
      if (generation !== accountLoadGeneration || !window.apkFirebaseUser || window.apkFirebaseUser.uid !== uid) return;
      window.apkRemoteAccountState = { uid, loading: false, credits: 0, subscription: null, error: "read-failed" };
      if (typeof window.renderUserStatus === "function") window.renderUserStatus();
      const status = byId("user-status");
      if (status) status.textContent = "Unable to load account data · check database rules";
    }
  }

  function init() {
    createGate();
    if (!window.firebase) {
      showMessage("Firebase SDK did not load. Check your internet connection and script tags.", true);
      renderUser(null);
      return;
    }

    if (!configured) {
      renderUser(null);
      openLogin();
      return;
    }

    try {
      if (!firebase.apps.length) firebase.initializeApp(config);
      auth = firebase.auth();
      let database = null;
      if (typeof firebase.database === "function") {
        try {
          // Authentication can work before Realtime Database is configured.
          // Subscription reads remain unavailable until databaseURL is supplied.
          if (config.databaseURL && !config.databaseURL.startsWith("YOUR_")) {
            database = firebase.database();
          }
        } catch (databaseError) {
          console.warn("Realtime Database is not configured yet:", databaseError);
        }
      }
      window.apkFirebase = { auth, database };
      window.apkFirebaseUser = null;
      window.apkRemoteAccountState = { uid: null, loading: false, credits: 0, subscription: null, error: null };
      initialized = true;

      auth.getRedirectResult().catch(error => {
        console.warn("Google redirect sign-in result:", error);
        showMessage(error.message || "Google sign-in could not be completed.", true);
      });

      auth.onAuthStateChanged(user => {
        currentUser = user;
        window.apkFirebaseUser = user;
        renderUser(user);
      }, error => {
        console.error("Firebase auth state error:", error);
        showMessage("Unable to read sign-in state. " + error.message, true);
      });
    } catch (error) {
      console.error("Firebase initialization failed:", error);
      renderUser(null);
      openLogin();
      showMessage("Firebase initialization failed. Check the Web App configuration.", true);
    }
  }

  // Public API for other websites: APKCreatorAuth.openLogin(),
  // APKCreatorAuth.signIn(), APKCreatorAuth.signOut(), and requireSignIn().
  window.APKCreatorAuth = {
    openLogin,
    signIn,
    signOut,
    requireSignIn: function () {
      if (currentUser || (window.AndroidBridge && getAndroidEmail())) return true;
      openLogin();
      showMessage("Please sign in with Google before continuing.", false);
      return false;
    },
    getCurrentUser: function () { return currentUser; },
    getFirebaseAuth: function () { return auth; },
    mount: function (options) {
      const opts = options || {};
      if (opts.emailSelector) {
        const el = document.querySelector(opts.emailSelector);
        if (el && currentUser) el.textContent = currentUser.email || "";
      }
      return window.APKCreatorAuth;
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
