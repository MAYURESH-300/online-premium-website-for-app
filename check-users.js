const admin = require("firebase-admin");
const serviceAccount = require("./serviceAccountKey.json");

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    databaseURL: "https://login-page-ea453-default-rtdb.asia-southeast1.firebasedatabase.app"
  });
}

const db = admin.database();

async function checkAllUsers() {
  console.log("\n==========================================================================================");
  console.log("   FIREBASE REALTIME DATABASE - USER CREDITS & SUBSCRIPTIONS REPORT");
  console.log("==========================================================================================\n");

  try {
    const snapshot = await db.ref("users").once("value");
    const users = snapshot.val() || {};

    const userList = Object.keys(users);
    if (userList.length === 0) {
      console.log("No users found in Realtime Database.");
      process.exit(0);
    }

    console.log(`Total Registered Users: ${userList.length}\n`);

    const now = Date.now();

    userList.forEach((uid, index) => {
      const u = users[uid];
      const profile = u.profile || {};
      const sub = u.subscription || {};
      const creditsObj = u.credits || {};

      const email = profile.email || sub.user_email || "N/A";
      const displayName = profile.displayName || "N/A";
      const credits = typeof creditsObj.balance === "number" ? creditsObj.balance : (typeof creditsObj === "number" ? creditsObj : 0);

      const planType = sub.plan_type || "Free Tier";
      const dailyLimit = sub.daily_build_limit || 3;
      const expiresAt = Number(sub.subscription_expires_at || 0);

      let durationText = "No expiration (Free)";
      if (planType.toLowerCase().includes("lifetime")) {
        durationText = "Lifetime (Permanent Access)";
      } else if (expiresAt > 0) {
        if (expiresAt > now) {
          const remainingMs = expiresAt - now;
          const days = Math.floor(remainingMs / (1000 * 60 * 60 * 24));
          const hours = Math.floor((remainingMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
          durationText = `Active (${days}d ${hours}h remaining — Expires: ${new Date(expiresAt).toISOString().split('T')[0]})`;
        } else {
          durationText = `Expired on ${new Date(expiresAt).toISOString().split('T')[0]}`;
        }
      }

      console.log(`[User #${index + 1}] UID: ${uid}`);
      console.log(`  • Email:             ${email}`);
      console.log(`  • Name:              ${displayName}`);
      console.log(`  • Credit Balance:    ${credits} builds`);
      console.log(`  • Plan:              ${planType}`);
      console.log(`  • Daily Limit:       ${dailyLimit} builds/day`);
      console.log(`  • Subscription Status: ${durationText}`);
      console.log("------------------------------------------------------------------------------------------");
    });

  } catch (error) {
    console.error("Error reading users from Firebase Database:", error);
  }
  process.exit(0);
}

checkAllUsers();
