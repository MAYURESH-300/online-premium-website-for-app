/* Firebase Web authentication and account synchronization.
 * Shared across APK Creator Android Application & Web Portal.
 */
const firebaseConfig = {
  apiKey: "AIzaSyAbvwg6v6my1yuBlHerehZ0Lc1TC26HQ3k",
  authDomain: "login-page-ea453.firebaseapp.com",
  databaseURL: "https://login-page-ea453-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "login-page-ea453",
  storageBucket: "login-page-ea453.firebasestorage.app",
  messagingSenderId: "1006256283474",
  appId: "1:1006256283474:web:f8075b3b309006a997e48b",
  measurementId: "G-JR643CKXL0"
};

(function () {
  "use strict";
  const required = ["apiKey", "authDomain", "databaseURL", "projectId", "appId", "messagingSenderId"];
  const configured = required.every(key => typeof firebaseConfig[key] === "string" && firebaseConfig[key].trim() && !firebaseConfig[key].startsWith("YOUR_"));
  window.apkFirebaseReady = false;
  window.apkFirebase = null;
  window.apkFirebaseUser = null;
  window.apkRemoteAccountState = { uid: null, loading: false, credits: 0, subscription: null, subscriptionError: null, creditsError: null, error: null };
  window.apkProfileSyncState = { uid: null, status: "not-configured", error: null };

  function loginError(message) {
    const errorEl = document.getElementById("login-modal-error");
    if (errorEl) errorEl.textContent = message;
    console.warn(message);
  }

  function getAndroidUser() {
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.getFirebaseUserJson === "function") {
        const raw = window.AndroidBridge.getFirebaseUserJson();
        if (raw && raw.indexOf("{") !== -1) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.uid) return parsed;
        }
      }
    } catch (_) {}
    return null;
  }

  function androidEmail() {
    const androidUser = getAndroidUser();
    if (androidUser && androidUser.email) return androidUser.email;
    try {
      return window.AndroidBridge && typeof window.AndroidBridge.getUserEmail === "function"
        ? (window.AndroidBridge.getUserEmail() || "") : "";
    } catch (_) { return ""; }
  }

  function renderAccountButton(user) {
    const emailEl = document.getElementById("user-email");
    let button = document.getElementById("firebase-account-button");
    if (emailEl && !button) {
      button = document.createElement("button");
      button.id = "firebase-account-button";
      button.type = "button";
      button.className = "buy-btn account-auth-button";
      emailEl.insertAdjacentElement("afterend", button);
    }
    const currentEmail = (user && user.email) || androidEmail() || "Guest User";
    if (emailEl) emailEl.textContent = currentEmail;
    if (button) {
      button.textContent = (user || androidEmail()) ? "Sign out" : "Sign in with Google";
      button.onclick = (user || androidEmail()) ? window.signOutFromWebsite : () => window.showLoginPanel ? window.showLoginPanel() : window.signInWithGoogle();
    }
  }

  window.signInWithGoogle = async function () {
    if (window.AndroidBridge) {
      const email = androidEmail();
      if (email) {
        if (window.closeLoginPanel) window.closeLoginPanel();
        return;
      }
      if (typeof window.AndroidBridge.requestGoogleSignIn === "function") {
        try { window.AndroidBridge.requestGoogleSignIn(); }
        catch (error) { loginError("Could not open Android Google Sign-In: " + (error.message || error)); }
      } else {
        loginError("Sign in through Settings in the Android app, then reopen this page.");
      }
      return;
    }
    if (!configured || !window.apkFirebase) {
      loginError("Firebase Web configuration is incomplete.");
      return;
    }
    try {
      const provider = new firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await window.apkFirebase.auth.signInWithPopup(provider);
    } catch (error) {
      console.error("Google Sign-In failed:", error);
      loginError(error && error.code === "auth/unauthorized-domain"
        ? "This domain is not authorized in Firebase Authentication."
        : (error.message || "Google Sign-In failed. Please try again."));
    }
  };

  window.signOutFromWebsite = async function () {
    if (window.AndroidBridge && typeof window.AndroidBridge.onSignOutRequested === "function") {
      try { window.AndroidBridge.onSignOutRequested(); } catch (_) {}
      return;
    }
    if (window.apkFirebase && window.apkFirebase.auth) {
      try { await window.apkFirebase.auth.signOut(); }
      catch (error) { loginError("Sign-out failed: " + (error.message || error)); }
    }
  };

  async function syncProfile(user) {
    if (!window.apkFirebase || !window.apkFirebase.database) return;
    const ref = window.apkFirebase.database.ref("users/" + user.uid + "/profile");
    const snapshot = await ref.once("value");
    const existing = snapshot.val() || {};
    const provider = (user.providerData || []).find(item => item.providerId === "google.com");
    const stamp = firebase.database.ServerValue.TIMESTAMP;
    const updates = {
      uid: user.uid,
      email: user.email || "",
      displayName: user.displayName || "",
      photoURL: user.photoURL || "",
      providerId: provider ? provider.providerId : "google.com",
      lastLoginAt: stamp,
      updatedAt: stamp
    };
    if (!existing.createdAt) updates.createdAt = stamp;
    await ref.update(updates);
    window.apkProfileSyncState = { uid: user.uid, status: "saved", error: null };
  }

  let accountLoadGeneration = 0;
  async function loadRemoteAccount(user) {
    if (!window.apkFirebase || !window.apkFirebase.database) return;
    const uid = user.uid;
    const generation = ++accountLoadGeneration;
    window.apkRemoteAccountState = { uid, loading: true, credits: 0, subscription: null, subscriptionError: null, creditsError: null, error: null };
    if (typeof window.renderUserStatus === "function") window.renderUserStatus();
    const db = window.apkFirebase.database;
    const results = await Promise.allSettled([
      db.ref("users/" + uid + "/subscription").once("value"),
      db.ref("users/" + uid + "/credits/balance").once("value")
    ]);
    if (generation !== accountLoadGeneration || !window.apkFirebaseUser || window.apkFirebaseUser.uid !== uid) return;

    let subscription = null;
    let credits = 0;
    let subscriptionError = null;
    let creditsError = null;
    if (results[0].status === "fulfilled") subscription = results[0].value.val() || null;
    else subscriptionError = results[0].reason && (results[0].reason.code || results[0].reason.message) || "subscription-read-failed";
    if (results[1].status === "fulfilled") credits = Math.max(0, Math.floor(Number(results[1].value.val() || 0)));
    else creditsError = results[1].reason && (results[1].reason.code || results[1].reason.message) || "credits-read-failed";

    const expiry = Number(subscription && subscription.subscription_expires_at || 0);
    const planName = String(subscription && subscription.plan_type || "free");
    if (!subscription || planName.toLowerCase() === "free" || (!/lifetime/i.test(planName) && (!expiry || expiry <= Date.now()))) subscription = null;

    window.apkRemoteAccountState = { uid, loading: false, credits, subscription, subscriptionError, creditsError, error: subscriptionError || creditsError };
    if (typeof window.renderUserStatus === "function") window.renderUserStatus();
  }

  if (!configured) {
    console.error("Firebase config contains placeholders. Database reads are not initialized.");
    document.addEventListener("DOMContentLoaded", () => {
      renderAccountButton(null);
      if (typeof window.renderUserStatus === "function") window.renderUserStatus();
    });
    return;
  }
  try {
    if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
    window.apkFirebase = { auth: firebase.auth(), database: firebase.database() };
    window.apkFirebaseReady = true;
  } catch (error) {
    console.error("Firebase initialization failed:", error);
    loginError("Firebase initialization failed. Check Web App configuration.");
    return;
  }

  // Check Android Bridge User
  const androidUser = getAndroidUser();
  if (androidUser) {
    window.apkFirebaseUser = androidUser;
    renderAccountButton(androidUser);
    loadRemoteAccount(androidUser);
  }

  window.apkFirebase.auth.onAuthStateChanged(async user => {
    const activeUser = user || getAndroidUser();
    window.apkFirebaseUser = activeUser;
    if (activeUser) {
      window.apkRemoteAccountState = { uid: activeUser.uid, loading: true, credits: 0, subscription: null, subscriptionError: null, creditsError: null, error: null };
      renderAccountButton(activeUser);
      if (window.closeLoginPanel) window.closeLoginPanel(true);
      if (typeof window.renderUserStatus === "function") window.renderUserStatus();
      window.dispatchEvent(new CustomEvent("apkcreator-auth-changed", { detail: { user: { uid: activeUser.uid, email: activeUser.email, displayName: activeUser.displayName } } }));
      try { await syncProfile(activeUser); } catch (_) {}
      await loadRemoteAccount(activeUser);
    } else {
      accountLoadGeneration++;
      window.apkRemoteAccountState = { uid: null, loading: false, credits: 0, subscription: null, subscriptionError: null, creditsError: null, error: null };
      window.apkProfileSyncState = { uid: null, status: "signed-out", error: null };
      renderAccountButton(null);
      if (typeof window.renderUserStatus === "function") window.renderUserStatus();
      window.dispatchEvent(new CustomEvent("apkcreator-auth-changed", { detail: { user: null } }));
    }
  }, error => {
    console.error("Firebase auth state listener failed:", error);
    loginError(error.message || "Unable to read Firebase sign-in state.");
  });
})();
