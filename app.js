/** APK Creator Pro plan and build-credit portal. Production payments must be verified server-side. */
const PLANS = [
  { id:"gold_plan", name:"Gold Plan", priceText:"₹19 / month", amountInPaise:1900, dailyLimit:10, durationDays:30, badge:"GOLD MEMBERSHIP", isHighlighted:true, buttonText:"Upgrade to Gold · ₹19", features:["10 cloud builds per day for 30 days","Custom GitHub server configuration","Firebase subscription verification support","Dual-server round-robin workflow","Priority build queue"] },
  { id:"pass_1day", name:"1-Day Pass", priceText:"₹9 / 1 day", amountInPaise:900, dailyLimit:200, durationDays:1, badge:"QUICK BOOST", isHighlighted:false, buttonText:"Get 1-Day Pass · ₹9", features:["Up to 200 builds per day","Valid for 24 hours","One pass per month per account","High-speed build runner allowance"] },
  { id:"monthly_unlimited", name:"Monthly Platinum", priceText:"₹199 / first month", subtitle:"₹399/month upon renewal", amountInPaise:19900, dailyLimit:200, durationDays:30, badge:"MOST POPULAR", isHighlighted:true, buttonText:"Choose Monthly · ₹199", features:["Up to 200 builds per day","Valid for 30 days","Introductory first-month price","Priority support and higher limits"] },
  { id:"yearly_pass", name:"Yearly Platinum", priceText:"₹899 / first year", subtitle:"₹1,499/year upon renewal", amountInPaise:89900, dailyLimit:200, durationDays:365, badge:"BEST VALUE", isHighlighted:false, buttonText:"Choose Yearly · ₹899", features:["Up to 200 builds per day for 365 days","High-memory runner support where available","Custom GitHub Actions workflows","Priority support and updates"] },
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

function initApp(){ renderUserStatus(); renderPlans(); renderCreditPacks(); }
if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", initApp, {once:true}); else initApp();

function getActiveUserEmail(){
  try { const params=new URLSearchParams(window.location.search); const fromUrl=params.get("email"); if(fromUrl)return fromUrl; if(window.AndroidBridge&&typeof window.AndroidBridge.getUserEmail==="function")return window.AndroidBridge.getUserEmail()||""; } catch(e){console.warn("Could not read account email",e);} return "";
}
function getCreditBalance(){ return Math.max(0, Number(localStorage.getItem("apk_build_credits")||0)); }
function renderUserStatus(){
  const email=getActiveUserEmail()||"Guest User";
  const emailEl=document.getElementById("user-email"); if(emailEl)emailEl.textContent=email;
  let planName=localStorage.getItem("apk_active_plan")||"Free Tier";
  const expiry=Number(localStorage.getItem("apk_plan_expires_at")||0);
  if(expiry && expiry<Date.now() && planName!=="Lifetime Access") planName="Free Tier";
  const limit=Number(localStorage.getItem("apk_plan_daily_limit")||3);
  const status=document.getElementById("user-status"); if(status)status.textContent=planName==="Free Tier"?"Free Tier · 3 builds/day":`${planName} · ${limit} builds/day`;
  const credits=document.getElementById("user-credits"); if(credits)credits.textContent=`${getCreditBalance()} ${getCreditBalance()===1?"build":"builds"}`;
}
function renderPlans(){
  const featured=document.getElementById("featured-plan-container"), grid=document.getElementById("plans-grid-container"); if(!featured||!grid)return;
  featured.replaceChildren(); grid.replaceChildren();
  const gold=PLANS.find(p=>p.id==="gold_plan"); if(gold)featured.appendChild(createPlanCardElement(gold,true));
  PLANS.filter(p=>p.id!=="gold_plan").forEach(p=>grid.appendChild(createPlanCardElement(p,false)));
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
function onSelectPlan(planId){const plan=PLANS.find(p=>p.id===planId);if(!plan)return;selectedPurchase={...plan,purchaseType:"plan"};
  if(window.AndroidBridge&&typeof window.AndroidBridge.startRazorpayPayment==="function"){
    window.AndroidBridge.startRazorpayPayment(plan.name,plan.amountInPaise,plan.dailyLimit,plan.durationDays);return;
  }
  beginCheckout(selectedPurchase);
}
function onSelectCreditPack(packId){const pack=CREDIT_PACKS.find(p=>p.id===packId);if(!pack)return;selectedPurchase={...pack,name:pack.name,priceText:pack.priceText,purchaseType:"credits",dailyLimit:0,durationDays:0};
  if(window.AndroidBridge&&typeof window.AndroidBridge.startCreditPurchase==="function"){
    window.AndroidBridge.startCreditPurchase(pack.id,pack.credits,pack.amountInPaise);return;
  }
  beginCheckout(selectedPurchase);
}
function beginCheckout(item){
  if(typeof window.Razorpay!=="undefined"){
    const options={key:"rzp_test_U4fzjDQVLPkzcX",amount:item.amountInPaise,currency:"INR",name:"APK Creator Pro",description:item.purchaseType==="credits"?`${item.credits} additional build credits`:`${item.name} subscription`,theme:{color:"#e8c56f"},prefill:{email:getActiveUserEmail()},handler:function(response){onPaymentSuccess(item,response.razorpay_payment_id);},modal:{ondismiss:function(){selectedPurchase=null;}}};
    try{new Razorpay(options).open();return;}catch(err){console.warn("Checkout could not be opened",err);}
  }
  openFallbackModal(item);
}
function openFallbackModal(item){const modal=document.getElementById("payment-modal");const name=document.getElementById("modal-plan-name"),price=document.getElementById("modal-plan-price"),message=document.querySelector(".modal-text"),confirm=document.querySelector(".modal-confirm");
  if(name)name.textContent=item.purchaseType==="credits"?`${item.credits} Build Credits`:item.name;if(price)price.textContent=item.priceText;
  if(message)message.textContent="Razorpay checkout is unavailable. You can simulate activation for local UI testing only; this does not collect or verify a real payment.";if(confirm)confirm.textContent="Simulate activation";if(modal)modal.classList.add("active");
}
function closeModal(){const modal=document.getElementById("payment-modal");if(modal)modal.classList.remove("active");selectedPurchase=null;}
function confirmPayment(){if(!selectedPurchase)return;const item=selectedPurchase;const mockId="test_only_"+Math.random().toString(36).slice(2,10);closeModal();onPaymentSuccess(item,mockId,true);}
async function onPaymentSuccess(item,paymentId,isSimulation=false){
  if(!item||!paymentId)return;
  if(item.purchaseType==="credits"){
    const newBalance=getCreditBalance()+Number(item.credits||0);localStorage.setItem("apk_build_credits",String(newBalance));
    if(window.AndroidBridge&&typeof window.AndroidBridge.onCreditsPurchased==="function"){
      window.AndroidBridge.onCreditsPurchased(Number(item.credits),newBalance,paymentId);
    } else {
      try{await fetch('/api/buy-credits',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pack_id:item.id,credits:Number(item.credits),payment_id:paymentId,simulation:!!isSimulation,email:getActiveUserEmail()})});}catch(err){console.warn('Credit balance API sync unavailable',err);}
    }
    renderUserStatus();showToast(isSimulation?`Preview only: ${item.credits} credits added locally. No real payment was made.`:`${item.credits} build credits added.`);return;
  }
  const expiresAt=Date.now()+(Number(item.durationDays)*86400000);
  localStorage.setItem("apk_active_plan",item.name);localStorage.setItem("apk_plan_expires_at",String(expiresAt));localStorage.setItem("apk_plan_daily_limit",String(item.dailyLimit));
  if(window.AndroidBridge&&typeof window.AndroidBridge.onPremiumPurchased==="function")window.AndroidBridge.onPremiumPurchased(item.name,item.dailyLimit,expiresAt,paymentId);
  else {try{await fetch('/api/buy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan_name:item.name,daily_limit:item.dailyLimit,duration_days:item.durationDays,payment_id:paymentId,simulation:!!isSimulation,email:getActiveUserEmail()})});}catch(err){console.warn('Subscription API sync unavailable',err);}}
  renderUserStatus();showToast(isSimulation?`Preview only: ${item.name} activated locally. No real payment was made.`:`${item.name} purchase received.`);
}
function showToast(message){const toast=document.getElementById("toast");if(!toast)return;toast.textContent=message;toast.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove("show"),4500);}
