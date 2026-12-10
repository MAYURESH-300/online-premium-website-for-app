/** APK Creator Pro plan and build-credit portal. Production payments must be verified server-side. */
const PLANS = [
  { id:"gold_plan", name:"Gold Monthly", priceText:"₹19 first purchase", subtitle:"₹99 for each later monthly purchase", amountInPaise:1900, dailyLimit:10, durationDays:30, badge:"GOLD · MONTHLY", isHighlighted:true, buttonText:"Start Gold · ₹19", features:["10 cloud builds per day for 30 days","First purchase offer: ₹19","Later monthly renewals: ₹99","Custom GitHub server configuration","Priority build queue"] },
  { id:"gold_3month", name:"Gold Quarterly", priceText:"₹299 / quarterly", amountInPaise:29900, dailyLimit:10, durationDays:90, badge:"GOLD · QUARTERLY", isHighlighted:false, buttonText:"Choose Quarterly · ₹299", features:["10 cloud builds per day","Valid for 90 days","One payment for the full 3-month period","Custom GitHub server configuration","Priority build queue"] },
  { id:"gold_yearly", name:"Gold Yearly", priceText:"₹699 / year", amountInPaise:69900, dailyLimit:10, durationDays:365, badge:"GOLD · BEST VALUE", isHighlighted:false, buttonText:"Choose Yearly · ₹699", features:["10 cloud builds per day","Valid for 365 days","One payment for the full year","Custom GitHub server configuration","Priority build queue"] },
  { id:"pass_1day", name:"1-Day Pass", priceText:"₹9 / 1 day", amountInPaise:900, dailyLimit:200, durationDays:1, badge:"QUICK BOOST", isHighlighted:false, buttonText:"Get 1-Day Pass · ₹9", features:["Up to 200 builds per day","Valid for 24 hours","One pass per month per account","High-speed build runner allowance"] },
  { id:"monthly_unlimited", name:"Monthly Platinum", priceText:"₹199 / first month", subtitle:"₹399/month upon renewal", amountInPaise:19900, dailyLimit:200, durationDays:30, badge:"MOST POPULAR", isHighlighted:true, buttonText:"Choose Monthly · ₹199", features:["Up to 200 builds per day","Valid for 30 days","Introductory first-month price","Priority support and higher limits"] },
  { id:"yearly_pass", name:"Yearly Platinum", priceText:"₹899 / first year", subtitle:"₹1,499/year upon renewal", amountInPaise:89900, dailyLimit:200, durationDays:365, badge:"PREMIUM SUBSCRIPTION", isHighlighted:false, buttonText:"Choose Yearly · ₹899", features:["Up to 200 builds per day for 365 days","High-memory runner support where available","Custom GitHub Actions workflows","Priority support and updates"] },
  { id:"lifetime_access", name:"Lifetime Access", priceText:"₹4,999 one-time", amountInPaise:499900, dailyLimit:200, durationDays:36500, badge:"ONE-TIME PURCHASE", isHighlighted:false, buttonText:"Get Lifetime · ₹4,999", features:["Up to 200 builds per day while supported","One-time purchase","Use across devices with account sync","Future features as supported"] }
];
const CREDIT_PACKS = [
  { id:"credits_10", name:"Starter Top-up", credits:10, amountInPaise:900, priceText:"₹9", badge:"QUICK TOP-UP", detail:"For a few extra builds", best:false },
  { id:"credits_30", name:"Builder Pack", credits:30, amountInPaise:1990, priceText:"₹19.90", badge:"POPULAR", detail:"A little more room to build", best:true },
  { id:"credits_100", name:"Power Pack", credits:100, amountInPaise:4990, priceText:"₹49.90", badge:"BEST PER BUILD", detail:"For bigger build sessions", best:false },
  { id:"credits_250", name:"Studio Pack", credits:250, amountInPaise:9990, priceText:"₹99.90", badge:"HEAVY USE", detail:"Stock up for active projects", best:false }
];
let selectedPurchase = null;
let toastTimer = null;
let waitingForLogin = false;
window.showLoginPanel = function () {
  const modal = document.getElementById("login-modal");
  const error = document.getElementById("login-modal-error");
  if (error) error.textContent = "";
  if (modal) modal.classList.add("active");
};
window.closeLoginPanel = function (preservePendingPurchase = false) {
  const modal = document.getElementById("login-modal");
  if (modal) modal.classList.remove("active");
  if (!preservePendingPurchase) waitingForLogin = false;
};

function initApp(){ renderUserStatus(); renderPlans(); renderCreditPacks(); }
if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", initApp, {once:true}); else initApp();

function getActiveUserEmail(){
  try {
    if(window.apkFirebaseUser && window.apkFirebaseUser.email) return window.apkFirebaseUser.email;
    if(window.AndroidBridge && typeof window.AndroidBridge.getUserEmail === "function") return window.AndroidBridge.getUserEmail() || "";
  } catch(error){ console.warn("Unable to read authenticated account", error); }
  return "";
}
function getCreditBalance(){
  const state = window.apkRemoteAccountState;
  if (!state || !state.uid || state.loading || state.creditsError) return 0;
  return Math.max(0, Number(state.credits || 0));
}
function renderUserStatus(){
  const user = window.apkFirebaseUser || null;
  const state = window.apkRemoteAccountState || {uid:null,loading:false,credits:0,subscription:null,subscriptionError:null,creditsError:null,error:null};
  const email = getActiveUserEmail() || "Guest User";
  const emailEl = document.getElementById("user-email");
  if (emailEl) emailEl.textContent = email;
  let planText = "You are on the Free plan · 3 builds/day";
  if (user && state.uid === user.uid) {
    if (state.loading) planText = "Loading account data…";
    else if (state.subscriptionError) planText = "Unable to load subscription · check database rules";
    else if (state.subscription) {
      const sub = state.subscription;
      const plan = String(sub.plan_type || "Premium");
      const limit = Number(sub.daily_build_limit || 3);
      planText = `${plan} · ${limit} builds/day`;
    }
    // Credits alone do not count as a subscription: credit-only accounts remain on Free.
  }
  const status = document.getElementById("user-status");
  if (status) status.textContent = planText;
  const creditEl = document.getElementById("user-credits");
  if (creditEl) {
    if (!user) creditEl.textContent = "0 builds";
    else if (state.uid !== user.uid || state.loading) creditEl.textContent = "Loading…";
    else if (state.creditsError) creditEl.textContent = "Unable to load";
    else creditEl.textContent = `${getCreditBalance()} ${getCreditBalance() === 1 ? "build" : "builds"}`;
  }
}
window.addEventListener("apkcreator-auth-changed", function (event) {
  renderUserStatus();
  const user = event.detail && event.detail.user;
  if (user && waitingForLogin && selectedPurchase) {
    const purchase = selectedPurchase;
    waitingForLogin = false;
    window.closeLoginPanel();
    beginCheckout(purchase);
  }
});
function renderPlans(){
  const featured=document.getElementById("featured-plan-container"), grid=document.getElementById("plans-grid-container"); if(!featured||!grid)return;
  featured.replaceChildren(); grid.replaceChildren();
  const goldIds=new Set(["gold_plan","gold_3month","gold_yearly"]);
  PLANS.filter(p=>goldIds.has(p.id)).forEach(p=>featured.appendChild(createPlanCardElement(p,false)));
  PLANS.filter(p=>!goldIds.has(p.id)).forEach(p=>grid.appendChild(createPlanCardElement(p,false)));
}
function createPlanCardElement(plan,isFeatured){
  const card=document.createElement("article"); card.className=`plan-card ${plan.isHighlighted?'highlighted':''}`;
  const badge=document.createElement("div"); badge.className="badge"; badge.textContent=plan.badge; card.appendChild(badge);
  const name=document.createElement("div"); name.className="plan-name"; name.textContent=plan.name; card.appendChild(name);
  const price=document.createElement("div"); price.className="plan-price"; price.textContent=plan.priceText; card.appendChild(price);
  if(plan.subtitle){const sub=document.createElement("div");sub.className="plan-subtitle";sub.textContent=plan.subtitle;card.appendChild(sub);}
  const list=document.createElement("ul");list.className="features-list";plan.features.forEach(feature=>{const li=document.createElement("li");li.textContent=feature;list.appendChild(li);});card.appendChild(list);
  const button=document.createElement("button");button.className=`buy-btn ${plan.isHighlighted?'highlight-btn':''}`;button.textContent=plan.buttonText;button.addEventListener("click",()=>onSelectPlan(plan.id));card.appendChild(button);
  return card;
}
function renderCreditPacks(){
  const container=document.getElementById("credits-grid-container"); if(!container)return; container.replaceChildren();
  CREDIT_PACKS.forEach(pack=>{
    const card=document.createElement("article");card.className=`credit-card ${pack.best?'best-credit':''}`;
    const badge=document.createElement("span");badge.className="credit-badge";badge.textContent=pack.badge;card.appendChild(badge);
    const name=document.createElement("h3");name.textContent=pack.name;card.appendChild(name);
    const amount=document.createElement("div");amount.className="credit-amount";amount.textContent=String(pack.credits);const unit=document.createElement("small");unit.textContent=" builds";amount.appendChild(unit);card.appendChild(amount);
    const price=document.createElement("div");price.className="credit-price";price.textContent=pack.priceText;card.appendChild(price);
    const detail=document.createElement("p");detail.className="credit-detail";detail.textContent=pack.detail;card.appendChild(detail);
    const button=document.createElement("button");button.className=`buy-btn credit-buy ${pack.best?'highlight-btn':''}`;button.textContent="Buy credits";button.addEventListener("click",()=>onSelectCreditPack(pack.id));card.appendChild(button);
    container.appendChild(card);
  });
}
function isSignedInForPurchase(){
  if (window.apkFirebaseUser && window.apkFirebaseUser.uid) return true;
  try { return !!(window.AndroidBridge && typeof window.AndroidBridge.getUserEmail === "function" && window.AndroidBridge.getUserEmail()); }
  catch (_) { return false; }
}
function requestLoginForPurchase(item){
  selectedPurchase = item;
  waitingForLogin = true;
  if (window.showLoginPanel) window.showLoginPanel();
  else showToast("Sign in with Google before purchasing.");
}
function showCheckoutLoader(title, message) {
  const modal = document.getElementById("checkout-loader");
  const titleEl = document.getElementById("checkout-loader-title");
  const textEl = document.getElementById("checkout-loader-text");
  if (titleEl) titleEl.textContent = title || "Connecting to Server...";
  if (textEl) textEl.textContent = message || "Waking up payment server (may take 15-30s on cold start)...";
  if (modal) modal.classList.add("active");
}

function hideCheckoutLoader() {
  const modal = document.getElementById("checkout-loader");
  if (modal) modal.classList.remove("active");
}

function onSelectPlan(planId){
  const plan = PLANS.find(item => item.id === planId);
  if (!plan) return;
  selectedPurchase = {...plan, purchaseType:"plan"};

  const bridge = window.AndroidBridge || window.Android || window.MobileBridge;
  if (bridge && typeof bridge.startRazorpayPayment === "function") {
    bridge.startRazorpayPayment(plan.name, plan.amountInPaise, plan.dailyLimit, plan.durationDays);
    return;
  }

  if (!isSignedInForPurchase()) { requestLoginForPurchase(selectedPurchase); return; }
  beginCheckout(selectedPurchase);
}

function onSelectCreditPack(packId){
  const pack = CREDIT_PACKS.find(item => item.id === packId);
  if (!pack) return;
  selectedPurchase = {...pack, name:pack.name, priceText:pack.priceText, purchaseType:"credits", dailyLimit:0, durationDays:0};

  const bridge = window.AndroidBridge || window.Android || window.MobileBridge;
  if (bridge) {
    if (typeof bridge.startCreditPurchase === "function") {
      bridge.startCreditPurchase(pack.id, pack.credits, pack.amountInPaise);
      return;
    }
    if (typeof bridge.startRazorpayPayment === "function") {
      bridge.startRazorpayPayment("Credit Pack (" + pack.credits + " builds)", pack.amountInPaise, pack.credits, 3650);
      return;
    }
  }

  if (!isSignedInForPurchase()) { requestLoginForPurchase(selectedPurchase); return; }
  beginCheckout(selectedPurchase);
}

function getBuildApiBase(){
  const meta = document.querySelector('meta[name="build-api-base"]');
  const value = meta && meta.content ? meta.content.trim() : "";
  if (value && !value.includes("YOUR-BACKEND-URL")) return value.replace(/\/$/, "");
  if (["localhost", "127.0.0.1"].includes(window.location.hostname)) return window.location.origin;
  throw new Error("Payment backend URL is not configured. Set the build-api-base meta tag to your deployed Node backend HTTPS URL.");
}

async function apiRequest(path, payload){
  const user = window.apkFirebaseUser;
  if (!user) throw new Error("Sign in with Google before purchasing.");
  const token = await user.getIdToken();
  const response = await fetch(getBuildApiBase() + path, {
    method:"POST", headers:{"Content-Type":"application/json", "Authorization":"Bearer " + token}, body:JSON.stringify(payload)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || `Backend request failed (${response.status}). Check /api/health.`);
  return data;
}

async function beginCheckout(item){
  if (!window.apkFirebaseUser) { requestLoginForPurchase(item); return; }
  if (typeof window.Razorpay !== "function") { showToast("Razorpay Checkout did not load. Refresh and try again."); return; }

  showCheckoutLoader("Preparing Payment...", "Connecting to Render payment server (may take 15-30s)...");

  let loaderTimeout = setTimeout(() => {
    const textEl = document.getElementById("checkout-loader-text");
    if (textEl) textEl.textContent = "Server is waking up from idle state. Almost ready...";
  }, 6000);

  try {
    const order = await apiRequest("/api/orders", {product_id:item.id});
    clearTimeout(loaderTimeout);
    hideCheckoutLoader();

    const options = {
      key:order.key_id, order_id:order.order_id, amount:order.amount, currency:order.currency || "INR",
      name:"APK Creator Pro", description:item.purchaseType === "credits" ? `${item.credits} additional build credits` : `${item.name} subscription`,
      theme:{color:"#ff9b45"}, prefill:{email:window.apkFirebaseUser.email || ""},
      handler:async function(response){
        try {
          showCheckoutLoader("Verifying Payment...", "Confirming order with server...");
          const verified = await apiRequest("/api/payments/verify", {
            razorpay_payment_id:response.razorpay_payment_id,
            razorpay_order_id:response.razorpay_order_id,
            razorpay_signature:response.razorpay_signature
          });
          hideCheckoutLoader();
          showToast(verified.message || "Payment verified and account updated.");
          await refreshRemoteAccount();
        } catch(error) {
          hideCheckoutLoader();
          console.error("Payment verification failed", error);
          showToast("Payment is not yet confirmed in your account: " + error.message);
        }
      },
      modal:{ondismiss:function(){selectedPurchase=null;}}
    };
    new window.Razorpay(options).open();
  } catch(error) {
    clearTimeout(loaderTimeout);
    hideCheckoutLoader();
    console.error("Checkout setup failed", error);
    showToast(error.message || "Unable to start checkout. Payment server is starting up, please try again in a few seconds.");
  }
}
async function refreshRemoteAccount(){
  const user = window.apkFirebaseUser;
  if (!user || !window.apkFirebase || !window.apkFirebase.database) return;
  window.apkRemoteAccountState = {uid:user.uid,loading:true,credits:0,subscription:null,subscriptionError:null,creditsError:null,error:null};
  renderUserStatus();
  const results = await Promise.allSettled([
    window.apkFirebase.database.ref("users/" + user.uid + "/subscription").once("value"),
    window.apkFirebase.database.ref("users/" + user.uid + "/credits/balance").once("value")
  ]);
  if (!window.apkFirebaseUser || window.apkFirebaseUser.uid !== user.uid) return;
  let sub = null, credits = 0, subscriptionError = null, creditsError = null;
  if (results[0].status === "fulfilled") sub = results[0].value.val() || null;
  else subscriptionError = results[0].reason && (results[0].reason.code || results[0].reason.message) || "subscription-read-failed";
  if (results[1].status === "fulfilled") credits = Math.max(0, Number(results[1].value.val() || 0));
  else creditsError = results[1].reason && (results[1].reason.code || results[1].reason.message) || "credits-read-failed";
  const expires = Number(sub && sub.subscription_expires_at || 0);
  const name = String(sub && sub.plan_type || "free");
  if (!sub || name.toLowerCase() === "free" || (!/lifetime/i.test(name) && (!expires || expires <= Date.now()))) sub = null;
  window.apkRemoteAccountState = {uid:user.uid,loading:false,credits,subscription:sub,subscriptionError,creditsError,error:subscriptionError||creditsError};
  renderUserStatus();
}
function openFallbackModal(item){requestLoginForPurchase(item);}
function closeModal(){const modal=document.getElementById("payment-modal");if(modal)modal.classList.remove("active");selectedPurchase=null;}
function confirmPayment(){closeModal();showToast("Simulated payment is disabled. No subscription or credits were added.");}
async function onPaymentSuccess(item,paymentId,isSimulation=false){
  // Benefits must be applied only by the trusted backend after payment verification.
  if (isSimulation) { showToast("Simulation cannot add credits or activate a subscription."); return; }
  showToast("The backend must verify the payment before your account is updated.");
}
function showToast(message){const toast=document.getElementById("toast");if(!toast)return;toast.textContent=message;toast.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove("show"),4500);}
