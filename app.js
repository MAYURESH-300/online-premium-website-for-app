/**
 * APK Creator Pro - Premium Plans & Payment Management Script
 * Integrated with Native Android Razorpay SDK & Web Razorpay JS SDK
 */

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
            "Dual-Server Auto Round-Robin Switching",
            "Priority Build Queue & High Speed Cloud Runners"
        ]
    },
    {
        id: "pass_1day",
        name: "1-Day Pass",
        priceText: "₹9 / 1 day",
        amountInPaise: 900,
        dailyLimit: 200,
        durationDays: 1,
        badge: "ONCE A MONTH",
        isHighlighted: false,
        buttonText: "Get 1-Day Pass (₹9)",
        features: [
            "200 Builds/Day Allowance",
            "Valid for 24 Hours",
            "Allowed Once Per Month Per Account",
            "Ultra High-Speed Build Runners"
        ]
    },
    {
        id: "monthly_unlimited",
        name: "Monthly Unlimited",
        priceText: "₹199 / first month",
        subtitle: "₹399/month upon renewal",
        amountInPaise: 19900,
        dailyLimit: 200,
        durationDays: 30,
        badge: "POPULAR - SAVE 50%",
        isHighlighted: true,
        buttonText: "Subscribe Monthly (₹199)",
        features: [
            "200 Builds/Day Allowance",
            "Valid for 30 Days",
            "Introductory First Month Discount",
            "Priority Support & Zero Rate Limits"
        ]
    },
    {
        id: "yearly_pass",
        name: "Yearly Pass",
        priceText: "₹899 / first year",
        subtitle: "₹1,499/year upon renewal",
        amountInPaise: 89900,
        dailyLimit: 200,
        durationDays: 365,
        badge: "BEST VALUE - SAVE 40%",
        isHighlighted: false,
        buttonText: "Subscribe Yearly (₹899)",
        features: [
            "200 Builds/Day Allowance for 365 Days",
            "Dedicated High-Speed 16GB RAM Runners",
            "Custom GitHub Action Workflows",
            "Priority Support & Full Updates"
        ]
    },
    {
        id: "lifetime_access",
        name: "Lifetime Access",
        priceText: "₹4999 / one-time",
        amountInPaise: 499900,
        dailyLimit: 200,
        durationDays: 3650,
        badge: "PERMANENT UNLOCK",
        isHighlighted: false,
        buttonText: "Get Lifetime Access (₹4999)",
        features: [
            "200 Builds/Day Allowance Permanent",
            "Pay Once, Use Forever Across All Devices",
            "All Future Features & Updates Included"
        ]
    }
];

let selectedPlanForCheckout = null;

// Reliable Initialization across all DOM states & WebViews
if (document.readyState === "complete" || document.readyState === "interactive") {
    setTimeout(initApp, 1);
} else {
    document.addEventListener("DOMContentLoaded", initApp);
    window.addEventListener("load", initApp);
}

function initApp() {
    renderUserStatus();
    renderPlans();
}

function getActiveUserEmail() {
    try {
        const urlParams = new URLSearchParams(window.location.search);
        const emailFromUrl = urlParams.get("email");

        if (emailFromUrl) {
            return emailFromUrl;
        } else if (window.AndroidBridge && window.AndroidBridge.getUserEmail) {
            return window.AndroidBridge.getUserEmail() || "";
        }
    } catch (e) {
        console.error("Error reading user email:", e);
    }
    return "";
}

function renderUserStatus() {
    const userEmailSpan = document.getElementById("user-email");
    const userStatusBadge = document.getElementById("user-status");

    const email = getActiveUserEmail() || "Guest User";

    if (userEmailSpan) {
        userEmailSpan.textContent = email;
    }

    const activePlanName = localStorage.getItem("apk_active_plan") || "Free Tier";
    if (userStatusBadge) {
        userStatusBadge.textContent = "Status: " + activePlanName;
    }
}

function renderPlans() {
    const featuredContainer = document.getElementById("featured-plan-container");
    const gridContainer = document.getElementById("plans-grid-container");

    if (!featuredContainer || !gridContainer) return;

    featuredContainer.innerHTML = "";
    gridContainer.innerHTML = "";

    const goldPlan = PLANS.find(p => p.id === "gold_plan");
    if (goldPlan) {
        featuredContainer.appendChild(createPlanCardElement(goldPlan, true));
    }

    PLANS.filter(p => p.id !== "gold_plan").forEach(plan => {
        gridContainer.appendChild(createPlanCardElement(plan, false));
    });
}

function createPlanCardElement(plan, isFeatured) {
    const card = document.createElement("div");
    card.className = `plan-card ${plan.isHighlighted ? 'highlighted' : ''}`;

    let badgeHtml = plan.badge ? `<div class="badge">${plan.badge}</div>` : '';
    let subtitleHtml = plan.subtitle ? `<div class="plan-subtitle">${plan.subtitle}</div>` : '';

    let featuresHtml = plan.features.map(f => `<li>${f}</li>`).join('');

    card.innerHTML = `
        ${badgeHtml}
        <div class="plan-name">${plan.name}</div>
        <div class="plan-price">${plan.priceText}</div>
        ${subtitleHtml}
        <ul class="features-list">
            ${featuresHtml}
        </ul>
        <button class="buy-btn ${plan.isHighlighted ? 'highlight-btn' : ''}" onclick="onSelectPlan('${plan.id}')">
            ${plan.buttonText}
        </button>
    `;

    return card;
}

function onSelectPlan(planId) {
    const plan = PLANS.find(p => p.id === planId);
    if (!plan) return;

    selectedPlanForCheckout = plan;

    // 1. If running inside Android WebView, launch Native Razorpay Activity (Full Cards, UPI, Netbanking, Wallets)
    if (window.AndroidBridge && window.AndroidBridge.startRazorpayPayment) {
        window.AndroidBridge.startRazorpayPayment(
            plan.name,
            plan.amountInPaise,
            plan.dailyLimit,
            plan.durationDays
        );
    } else if (typeof Razorpay !== "undefined") {
        // 2. If running in external Web Browser, open Razorpay JS SDK
        startRazorpayCheckout(plan);
    } else {
        // 3. Fallback simulation modal if offline browser
        openFallbackModal(plan);
    }
}

function startRazorpayCheckout(plan) {
    const email = getActiveUserEmail() || "user@example.com";

    const options = {
        "key": "rzp_test_U4fzjDQVLPkzcX", // Official Razorpay Test Key ID
        "amount": plan.amountInPaise,
        "currency": "INR",
        "name": "APK Creator Pro",
        "description": `${plan.name} (${plan.dailyLimit} Builds/Day)`,
        "image": "https://s3.amazonaws.com/rzp-mobile/images/rzp.png",
        "theme": {
            "color": "#007acc"
        },
        "prefill": {
            "email": email,
            "contact": "9999999999"
        },
        "handler": function (response) {
            const paymentId = response.razorpay_payment_id || ("pay_rzp_" + Math.random().toString(36).substring(2, 10));
            onPaymentSuccess(plan, paymentId);
        },
        "modal": {
            "ondismiss": function() {
                console.log('Razorpay checkout modal closed by user');
            }
        }
    };

    try {
        const rzp = new Razorpay(options);
        rzp.open();
    } catch (err) {
        console.warn('Razorpay SDK init error, falling back to modal:', err);
        openFallbackModal(plan);
    }
}

function openFallbackModal(plan) {
    const modal = document.getElementById("payment-modal");
    const modalPlanName = document.getElementById("modal-plan-name");
    const modalPlanPrice = document.getElementById("modal-plan-price");

    if (modalPlanName) modalPlanName.textContent = plan.name;
    if (modalPlanPrice) modalPlanPrice.textContent = plan.priceText;

    if (modal) modal.classList.add("active");
}

function closeModal() {
    const modal = document.getElementById("payment-modal");
    if (modal) modal.classList.remove("active");
    selectedPlanForCheckout = null;
}

function confirmPayment() {
    if (!selectedPlanForCheckout) return;
    const plan = selectedPlanForCheckout;
    const mockPaymentId = "pay_web_" + Math.random().toString(36).substring(2, 10);
    closeModal();
    onPaymentSuccess(plan, mockPaymentId);
}

function onPaymentSuccess(plan, paymentId) {
    const expiresAt = Date.now() + (plan.durationDays * 24 * 60 * 60 * 1000);

    // 1. Save to browser localStorage
    localStorage.setItem("apk_active_plan", plan.name);
    localStorage.setItem("apk_plan_expires_at", expiresAt.toString());
    localStorage.setItem("apk_plan_daily_limit", plan.dailyLimit.toString());

    // 2. Call Native Android JavaScript Bridge if running inside Android WebView
    if (window.AndroidBridge && window.AndroidBridge.onPremiumPurchased) {
        window.AndroidBridge.onPremiumPurchased(
            plan.name,
            plan.dailyLimit,
            expiresAt,
            paymentId
        );
    } else {
        fetch('/api/buy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                plan_name: plan.name,
                daily_limit: plan.dailyLimit,
                duration_days: plan.durationDays,
                payment_id: paymentId
            })
        }).catch(err => console.log('Local API sync fallback:', err));
    }

    alert(`Payment Successful! Activated ${plan.name} (${plan.dailyLimit} Builds/Day).`);
    renderUserStatus();
}
