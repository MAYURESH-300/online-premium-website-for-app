/* Firebase Authentication, account reads, and secure cross-site session handoff. */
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
  const API_BASE = (document.querySelector('meta[name="build-api-base"]')?.content || location.origin).trim().replace(/\/$/, "");
  const WEB_APP_URL = (document.querySelector('meta[name="apk-creator-web-url"]')?.content || "https://android-studio-web-version-coral.vercel.app/").trim();
  const params = new URLSearchParams(location.search);
  const bridgeNonce = params.get("apkAuthBridgeNonce") || "";
  const bridgeTargetOrigin = params.get("apkAuthBridgeTarget") || "";
  const pendingBridge = params.get("apkAuthBridge") === "1" && /^[A-Za-z0-9_-]{32,128}$/.test(bridgeNonce) && bridgeTargetOrigin;
  const bridgeSyncId = params.get("apkAuthBridgeSyncId") || "";
  const BROWSER_SYNC_ID_KEY = "apkcreator.browser-sync-id.v1";
  function validSyncId(value) { return /^[a-f0-9]{64}$/i.test(String(value || "")); }
  function saveBrowserSyncId(value) {
    if (!validSyncId(value)) return false;
    try { localStorage.setItem(BROWSER_SYNC_ID_KEY, value.toLowerCase()); return true; } catch (_) { return false; }
  }
  function getBrowserSyncId() {
    try {
      const existing = localStorage.getItem(BROWSER_SYNC_ID_KEY) || "";
      if (validSyncId(existing)) return existing.toLowerCase();
      const bytes = new Uint8Array(32); crypto.getRandomValues(bytes);
      const created = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
      localStorage.setItem(BROWSER_SYNC_ID_KEY, created);
      return created;
    } catch (_) {
      const bytes = new Uint8Array(32); crypto.getRandomValues(bytes);
      return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    }
  }
  if (pendingBridge && window.opener && validSyncId(bridgeSyncId)) saveBrowserSyncId(bridgeSyncId);
  const required = ["apiKey", "authDomain", "databaseURL", "projectId", "appId", "messagingSenderId"];
  const configured = required.every(key => typeof firebaseConfig[key] === "string" && firebaseConfig[key].trim() && !firebaseConfig[key].startsWith("YOUR_"));
  window.apkFirebaseReady = false;
  window.apkFirebase = null;
  window.apkFirebaseUser = null;
  window.apkRemoteAccountState = { uid: null, loading: false, credits: 0, subscription: null, subscriptionError: null, creditsError: null, error: null };
  window.apkProfileSyncState = { uid: null, status: "not-configured", error: null };
  let sessionRef = null;
  let signalRevision = "";
  let bridgeFinished = false;
  let pendingExplicitSignIn = false;
  let pairReconcilePromise = null;
  let pairReconcileUid = "";

  function loginError(message) {
    const errorEl = document.getElementById("login-modal-error");
    if (errorEl) errorEl.textContent = message;
    console.warn(message);
  }
  function androidEmail() {
    try { return window.AndroidBridge && typeof window.AndroidBridge.getUserEmail === "function" ? (window.AndroidBridge.getUserEmail() || "") : ""; }
    catch (_) { return ""; }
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
    if (emailEl) emailEl.textContent = (user && user.email) || androidEmail() || "Guest User";
    if (button) {
      button.textContent = user || androidEmail() ? "Sign out" : "Sign in with Google";
      button.onclick = user ? window.signOutFromWebsite : () => window.showLoginPanel ? window.showLoginPanel() : window.signInWithGoogle();
    }
    const syncButton = document.getElementById("sync-from-web-button");
    if (syncButton) syncButton.style.display = !user && !androidEmail() ? "inline-flex" : "none";
  }
  function apiUrl(path) { return `${API_BASE}${path}`; }
  async function callAccountApi(path, user, body) {
    const token = await user.getIdToken();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let response;
    try {
      response = await fetch(apiUrl(path), {
        method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body)
      });
    } finally { clearTimeout(timeout); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || `Account API returned HTTP ${response.status}.`);
    return data;
  }
  async function publishSessionEvent(action, user) {
    if (!user || window.AndroidBridge) return;
    return callAccountApi("/api/auth/session", user, { action, syncId: getBrowserSyncId() });
  }
  async function requestPairedSession() {
    const nonce = newNonce();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let response;
    try {
      response = await fetch(apiUrl("/api/auth/bridge-session"), {
        method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ syncId: getBrowserSyncId(), nonce, targetOrigin: location.origin })
      });
    } finally { clearTimeout(timeout); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || `Paired account sync returned HTTP ${response.status}.`);
    if (data.nonce !== nonce || data.targetOrigin !== location.origin) throw new Error("Paired account sync response did not match this browser request.");
    return data;
  }
  async function reconcileAuthenticatedSession(user) {
    if (!user || window.AndroidBridge || !window.apkFirebase) return;
    if (pairReconcilePromise && pairReconcileUid === user.uid) return pairReconcilePromise;
    pairReconcileUid = user.uid;
    pairReconcilePromise = (async () => {
      const signedInAt = Date.parse(user.metadata && user.metadata.lastSignInTime || "") || 0;
      const pair = await requestPairedSession();
      if (!window.apkFirebaseUser || window.apkFirebaseUser.uid !== user.uid) return;
      if (pair.exists) {
        const updatedAt = Number(pair.updatedAt) || 0;
        if (pair.active === false && updatedAt > signedInAt) {
          await window.apkFirebase.auth.signOut();
          return;
        }
        if (pair.active === true && pair.uid && String(pair.uid) !== user.uid) {
          if (updatedAt > signedInAt) {
            if (typeof pair.customToken !== "string") throw new Error("The current browser pair is signed in as a different account, but no valid handoff token was returned.");
            const result = await window.apkFirebase.auth.signInWithCustomToken(pair.customToken);
            if (!result.user || result.user.uid !== String(pair.uid)) {
              await window.apkFirebase.auth.signOut();
              throw new Error("The paired account UID did not match the signed Firebase token.");
            }
            return;
          }
          await publishSessionEvent("login", user);
          return;
        }
        if (pair.active === true && String(pair.uid || "") === user.uid) return;
      }
      // Migration safety: an earlier version stored logout state only beneath users/{uid}.
      const legacySnapshot = await window.apkFirebase.database.ref(`users/${user.uid}/authSessions/${getBrowserSyncId()}`).once("value");
      const legacy = legacySnapshot.val();
      if (legacy && legacy.active === false && Number(legacy.updatedAt || 0) > signedInAt) {
        await window.apkFirebase.auth.signOut();
        return;
      }
      await publishSessionEvent("login", user);
    })().catch(error => {
      console.warn("Paired account session reconciliation failed:", error.message || error);
    }).finally(() => {
      if (pairReconcileUid === user.uid) { pairReconcilePromise = null; pairReconcileUid = ""; }
    });
    return pairReconcilePromise;
  }
  async function resumePairedSessionIfNeeded() {
    if (window.AndroidBridge || !window.apkFirebase || window.apkFirebase.auth.currentUser) return;
    try {
      const pair = await requestPairedSession();
      if (!pair.active || typeof pair.customToken !== "string" || window.apkFirebase.auth.currentUser) return;
      const result = await window.apkFirebase.auth.signInWithCustomToken(pair.customToken);
      if (!result.user || result.user.uid !== String(pair.uid)) {
        await window.apkFirebase.auth.signOut();
        throw new Error("The paired account UID did not match the signed Firebase token.");
      }
    } catch (error) { console.warn("Automatic sign-in for the paired browser was unavailable:", error.message || error); }
  }
  function detachSessionListener() {
    if (sessionRef) { try { sessionRef.off("value", sessionRef._apkSessionCallback); } catch (_) {} }
    sessionRef = null;
  }
  function attachSessionListener(user) {
    detachSessionListener();
    if (!user || !window.apkFirebase) return;
    const baseline = Date.parse(user.metadata && user.metadata.lastSignInTime || "") || 0;
    const ref = window.apkFirebase.database.ref(`users/${user.uid}/authSessions/${getBrowserSyncId()}`);
    const callback = snapshot => {
      const value = snapshot.val();
      if (!value || value.active !== false || !value.sourceOrigin || value.sourceOrigin === location.origin) return;
      if (Number(value.updatedAt || 0) <= baseline) return;
      if (!window.apkFirebaseUser || window.apkFirebaseUser.uid !== user.uid) return;
      // Do not echo a logout event: the originating website has already published it.
      window.apkFirebase.auth.signOut().catch(error => console.warn("Cross-site sign-out could not be applied:", error.message || error));
    };
    ref._apkSessionCallback = callback;
    ref.on("value", callback, error => console.warn("Cross-site session listener failed:", error.code || error.message));
    sessionRef = ref;
  }
  function cleanBridgeQuery() {
    const next = new URL(location.href);
    ["apkAuthBridge", "apkAuthBridgeNonce", "apkAuthBridgeTarget", "apkAuthBridgeSyncId"].forEach(key => next.searchParams.delete(key));
    history.replaceState(history.state, "", next.pathname + next.search + next.hash);
  }
  async function completePendingBridge(user) {
    if (!pendingBridge || bridgeFinished || !window.opener || !user) return;
    bridgeFinished = true;
    try {
      const result = await callAccountApi("/api/auth/bridge-token", user, { targetOrigin: bridgeTargetOrigin, nonce: bridgeNonce });
      if (result.nonce !== bridgeNonce || result.targetOrigin !== bridgeTargetOrigin || result.uid !== user.uid || typeof result.customToken !== "string") {
        throw new Error("The account handoff response did not match this popup request.");
      }
      window.opener.postMessage({ type: "apkcreator-auth-bridge", nonce: bridgeNonce, uid: result.uid, customToken: result.customToken }, bridgeTargetOrigin);
      cleanBridgeQuery();
      window.setTimeout(() => window.close(), 250);
    } catch (error) {
      bridgeFinished = false;
      loginError(`Secure account synchronization failed: ${error.message || error}`);
    }
  }

  window.signInWithGoogle = async function () {
    if (window.AndroidBridge) {
      const email = androidEmail();
      if (email) { if (window.closeLoginPanel) window.closeLoginPanel(); return; }
      if (typeof window.AndroidBridge.requestGoogleSignIn === "function") {
        try { window.AndroidBridge.requestGoogleSignIn(); }
        catch (error) { loginError("Could not open Android Google Sign-In: " + (error.message || error)); }
      } else loginError("Sign in through Settings in the Android app, then reopen this page. The current Android bridge does not expose a sign-in launcher.");
      return;
    }
    if (!configured || !window.apkFirebase) { loginError("Firebase Web configuration is incomplete. Check firebase-auth.js and reload."); return; }
    try {
      const provider = new firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      pendingExplicitSignIn = true;
      await window.apkFirebase.auth.signInWithPopup(provider);
    } catch (error) {
      pendingExplicitSignIn = false;
      console.error("Google Sign-In failed:", error);
      loginError(error && error.code === "auth/unauthorized-domain"
        ? "This domain is not authorized in Firebase Authentication > Settings > Authorized domains."
        : (error.message || "Google Sign-In failed. Please try again."));
    }
  };

  window.signOutFromWebsite = async function () {
    if (window.AndroidBridge) { loginError("Sign out using the Android app's Settings."); return; }
    const current = window.apkFirebase && window.apkFirebase.auth.currentUser;
    if (!current) return;
    // Start the server-authenticated logout signal, then sign out locally without
    // making the UI wait for a cold-start backend request.
    const syncPromise = publishSessionEvent("logout", current);
    try {
      await window.apkFirebase.auth.signOut();
      syncPromise.then(() => {}).catch(error => {
        console.warn("Could not publish cross-site sign-out:", error.message || error);
        loginError("Signed out here. The other website may need a refresh because cross-site session sync was unavailable.");
      });
    } catch (error) {
      await syncPromise.catch(() => {});
      loginError("Sign-out failed: " + (error.message || error));
    }
  };

  function newNonce() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  }
  window.syncFromAndroidStudioWeb = function () {
    let source;
    try { source = new URL(WEB_APP_URL); } catch (_) { loginError("APK Creator Web URL is invalid. Update the apk-creator-web-url meta tag."); return; }
    const nonce = newNonce();
    const syncId = getBrowserSyncId();
    source.searchParams.set("apkAuthBridge", "1");
    source.searchParams.set("apkAuthBridgeNonce", nonce);
    source.searchParams.set("apkAuthBridgeTarget", location.origin);
    source.searchParams.set("apkAuthBridgeSyncId", syncId);
    let popup = null;
    let timeout = null;
    const stop = () => { window.removeEventListener("message", onMessage); if (timeout) clearTimeout(timeout); };
    const onMessage = async event => {
      if (!popup || event.source !== popup || event.origin !== source.origin) return;
      const data = event.data || {};
      if (data.type !== "apkcreator-auth-bridge" || data.nonce !== nonce || typeof data.customToken !== "string") return;
      stop();
      try {
        const result = await window.apkFirebase.auth.signInWithCustomToken(data.customToken);
        if (!result.user || result.user.uid !== data.uid) { await window.apkFirebase.auth.signOut(); throw new Error("The linked account UID did not match the handoff."); }
        loginError("Signed in using your APK Creator Web session.");
      } catch (error) { loginError(`Could not accept the synchronized account: ${error.message || error}`); }
    };
    window.addEventListener("message", onMessage);
    popup = window.open(source.toString(), "apkCreatorWebAuthBridge", "popup,width=520,height=680");
    if (!popup) { stop(); loginError("The sign-in popup was blocked. Allow popups and click Sync from APK Creator Web again."); return; }
    loginError("Waiting for APK Creator Web to confirm the signed-in account…");
    timeout = window.setTimeout(() => { stop(); loginError("Account sync timed out. Check that the other site is signed in and that both origins are allowlisted on the backend."); }, 120000);
  };

  async function syncProfile(user) {
    const ref = window.apkFirebase.database.ref("users/" + user.uid + "/profile");
    const snapshot = await ref.once("value");
    const existing = snapshot.val() || {};
    const provider = (user.providerData || []).find(item => item.providerId === "google.com");
    const stamp = firebase.database.ServerValue.TIMESTAMP;
    const updates = { uid: user.uid, email: user.email || "", displayName: user.displayName || "", photoURL: user.photoURL || "", providerId: provider ? provider.providerId : "google.com", lastLoginAt: stamp, updatedAt: stamp };
    if (!existing.createdAt) updates.createdAt = stamp;
    await ref.update(updates);
    window.apkProfileSyncState = { uid: user.uid, status: "saved", error: null };
  }
  let accountLoadGeneration = 0;
  let accountDataListeners = [];
  let accountRefreshTimer = null;
  function detachAccountDataListeners() {
    for (const item of accountDataListeners) { try { item.ref.off('value', item.callback); } catch (_) {} }
    accountDataListeners = [];
    if (accountRefreshTimer) clearTimeout(accountRefreshTimer);
    accountRefreshTimer = null;
  }
  async function loadBuildPolicy(user) {
    const token = await user.getIdToken();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let response;
    try {
      response = await fetch(apiUrl('/api/builds/status'), { method: 'GET', cache: 'no-store', signal: controller.signal, headers: { Authorization: `Bearer ${token}` } });
    } finally { clearTimeout(timeout); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.account) throw new Error(data.message || `Build quota service returned HTTP ${response.status}.`);
    return data.account;
  }
  async function loadRemoteAccount(user) {
    const uid = user.uid, generation = ++accountLoadGeneration;
    window.apkRemoteAccountState = { uid, loading: true, credits: 0, subscription: null, subscriptionError: null, creditsError: null, policyError: null, dailyLimit: null, dailyUsed: null, dailyRemaining: null, error: null };
    if (typeof window.renderUserStatus === 'function') window.renderUserStatus();
    const db = window.apkFirebase.database;
    const results = await Promise.allSettled([
      db.ref(`users/${uid}/subscription`).once('value'),
      db.ref(`users/${uid}/credits/balance`).once('value'),
      loadBuildPolicy(user)
    ]);
    if (generation !== accountLoadGeneration || !window.apkFirebaseUser || window.apkFirebaseUser.uid !== uid) return;
    let subscription = null, credits = 0, subscriptionError = null, creditsError = null, policy = null, policyError = null;
    if (results[0].status === 'fulfilled') subscription = results[0].value.val() || null;
    else subscriptionError = results[0].reason && (results[0].reason.code || results[0].reason.message) || 'subscription-read-failed';
    if (results[1].status === 'fulfilled') credits = Math.max(0, Math.floor(Number(results[1].value.val() || 0)));
    else creditsError = results[1].reason && (results[1].reason.code || results[1].reason.message) || 'credits-read-failed';
    if (results[2].status === 'fulfilled') policy = results[2].value;
    else policyError = results[2].reason && (results[2].reason.code || results[2].reason.message) || 'build-policy-read-failed';
    const expires = Number(subscription && subscription.subscription_expires_at || 0);
    const planName = String(subscription && subscription.plan_type || 'free');
    if (!subscription || planName.toLowerCase() === 'free' || (!/lifetime/i.test(planName) && (!expires || expires <= Date.now()))) subscription = null;
    // When user-facing direct database reads are unavailable, use the verified backend
    // account policy only for fields that the backend actually returned.
    if (policy) {
      if (subscriptionError && policy.subscriptionActive) subscription = { plan_type: policy.plan, subscription_expires_at: policy.subscriptionExpiresAt || null, daily_build_limit: policy.dailyLimit };
      if (creditsError) credits = Math.max(0, Math.floor(Number(policy.credits) || 0));
      if (subscriptionError && !policy.subscriptionActive) subscriptionError = null;
      if (creditsError && Number.isFinite(Number(policy.credits))) creditsError = null;
    }
    window.apkRemoteAccountState = {
      uid, loading: false, credits, subscription, subscriptionError, creditsError,
      policyError, dailyLimit: policy ? policy.dailyLimit : (subscription ? Number(subscription.daily_build_limit || 3) : 3),
      dailyUsed: policy ? policy.dailyUsed : null, dailyRemaining: policy ? policy.dailyRemaining : null,
      subscriptionActive: policy ? !!policy.subscriptionActive : !!subscription,
      subscriptionExpiresAt: policy ? policy.subscriptionExpiresAt : (subscription ? Number(subscription.subscription_expires_at || 0) || null : null),
      canBuild: policy ? !!policy.canBuild : null,
      error: subscriptionError || creditsError || policyError
    };
    if (typeof window.renderUserStatus === 'function') window.renderUserStatus();
  }
  function scheduleRemoteAccountRefresh(user) {
    if (accountRefreshTimer) clearTimeout(accountRefreshTimer);
    accountRefreshTimer = setTimeout(() => {
      accountRefreshTimer = null;
      if (window.apkFirebaseUser && window.apkFirebaseUser.uid === user.uid) void loadRemoteAccount(user);
    }, 150);
  }
  function attachAccountDataListeners(user) {
    detachAccountDataListeners();
    const uid = user.uid;
    const dayKey = new Date().toISOString().slice(0, 10);
    const refs = [
      window.apkFirebase.database.ref(`users/${uid}/subscription`),
      window.apkFirebase.database.ref(`users/${uid}/credits/balance`),
      window.apkFirebase.database.ref(`users/${uid}/buildAccounting/daily/${dayKey}`)
    ];
    for (const ref of refs) {
      let initialized = false;
      const callback = () => {
        if (!initialized) { initialized = true; return; }
        if (window.apkFirebaseUser && window.apkFirebaseUser.uid === uid) scheduleRemoteAccountRefresh(user);
      };
      ref.on('value', callback, error => {
        console.warn('Live account value listener failed:', error.code || error.message);
        if (window.apkFirebaseUser && window.apkFirebaseUser.uid === uid) scheduleRemoteAccountRefresh(user);
      });
      accountDataListeners.push({ ref, callback });
    }
  }
  window.refreshApkRemoteAccount = async function () {
    const current = window.apkFirebaseUser;
    if (current) await loadRemoteAccount(current);
  };
  function bindSyncSignal() {
    window.apkFirebase.database.ref("authSyncSignal").on("value", snapshot => {
      const value = snapshot.val();
      if (!value || !value.revision || value.revision === signalRevision) return;
      signalRevision = String(value.revision);
      window.apkAuthSyncSignal = value;
      renderAccountButton(window.apkFirebaseUser || null);
      if (value.action === "login" || value.action === "logout") {
        const current = window.apkFirebaseUser;
        if (current) void reconcileAuthenticatedSession(current);
        else if (value.action === "login") void resumePairedSessionIfNeeded();
      }
      window.dispatchEvent(new CustomEvent("apkcreator-auth-sync-signal", { detail: { action: value.action, at: value.at } }));
    }, error => console.warn("Public auth-change signal listener failed:", error.code || error.message));
  }

  if (!configured) {
    console.error("Firebase config contains placeholders. Google Sign-In and database reads are not initialized.");
    document.addEventListener("DOMContentLoaded", () => { renderAccountButton(null); if (typeof window.renderUserStatus === "function") window.renderUserStatus(); });
    return;
  }
  try {
    if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
    window.apkFirebase = { auth: firebase.auth(), database: firebase.database() };
    window.apkFirebaseReady = true;
    window.apkFirebase.auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(error => console.warn("Could not set local Firebase auth persistence:", error.message || error));
  } catch (error) {
    console.error("Firebase initialization failed:", error);
    loginError("Firebase initialization failed. Check the Web App configuration and Realtime Database URL.");
    return;
  }

  if (pendingBridge && window.opener) {
    const target = (() => { try { const u = new URL(bridgeTargetOrigin); return u.origin === bridgeTargetOrigin ? u : null; } catch (_) { return null; } })();
    if (!target) loginError("Invalid account handoff target origin.");
    else if (!window.apkFirebaseUser) window.showLoginPanel && window.showLoginPanel();
  }
  if (pendingBridge && window.opener && !/^(https:|http:\/\/localhost|http:\/\/127\.0\.0\.1)/.test(bridgeTargetOrigin)) loginError("Invalid account handoff target origin.");

  window.apkFirebase.auth.onAuthStateChanged(async user => {
    window.apkFirebaseUser = user || null;
    if (user) {
      window.apkRemoteAccountState = { uid: user.uid, loading: true, credits: 0, subscription: null, subscriptionError: null, creditsError: null, error: null };
      renderAccountButton(user);
      if (window.closeLoginPanel) window.closeLoginPanel(true);
      if (typeof window.renderUserStatus === "function") window.renderUserStatus();
      window.dispatchEvent(new CustomEvent("apkcreator-auth-changed", { detail: { user: { uid: user.uid, email: user.email, displayName: user.displayName } } }));
      // Do not block the user-gesture authentication handoff on profile writes,
      // account listeners, or a cold-start API request to the Pro backend.
      if (pendingExplicitSignIn) {
        pendingExplicitSignIn = false;
        void publishSessionEvent("login", user).catch(error => console.warn("Cross-site sign-in sync is unavailable:", error.message || error));
      } else {
        void reconcileAuthenticatedSession(user);
      }
      if (!window.apkFirebaseUser || window.apkFirebaseUser.uid !== user.uid) return;
      attachSessionListener(user);
      void completePendingBridge(user);
      void syncProfile(user).catch(error => {
        window.apkProfileSyncState = { uid: user.uid, status: "write-failed", error: error && (error.code || error.message) };
        console.error("Profile save failed. Check the Realtime Database URL and profile rules.", error);
      });
      void loadRemoteAccount(user).then(() => {
        if (window.apkFirebaseUser && window.apkFirebaseUser.uid === user.uid) attachAccountDataListeners(user);
      });
    } else {
      accountLoadGeneration++;
      detachSessionListener();
      detachAccountDataListeners();
      window.apkRemoteAccountState = { uid: null, loading: false, credits: 0, subscription: null, subscriptionError: null, creditsError: null, error: null };
      window.apkProfileSyncState = { uid: null, status: "signed-out", error: null };
      renderAccountButton(null);
      if (typeof window.renderUserStatus === "function") window.renderUserStatus();
      window.dispatchEvent(new CustomEvent("apkcreator-auth-changed", { detail: { user: null } }));
      if (pendingBridge && window.opener && window.showLoginPanel) window.showLoginPanel();
    }
  }, error => { console.error("Firebase auth state listener failed:", error); loginError(error.message || "Unable to read Firebase sign-in state."); });
  bindSyncSignal();
  document.getElementById("sync-from-web-button")?.addEventListener("click", () => window.syncFromAndroidStudioWeb());
})();
