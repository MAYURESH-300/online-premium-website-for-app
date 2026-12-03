const express = require('express');
const path = require('path');
const cors = require('cors');
const os = require('os');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '.')));

// Server Info API
app.get('/api/info', (req, res) => {
    res.json({
        status: 'online',
        server: 'APK Creator Premium Server',
        time: Date.now()
    });
});

// Build-credit endpoint. This logs/synchronizes a request only; production must verify the payment
// signature with Razorpay before granting credits, and enforce balances in the build backend.
app.post('/api/buy-credits', (req, res) => {
    const { pack_id, credits, payment_id, simulation, email } = req.body;
    const count = Number(credits);
    if (!Number.isInteger(count) || count < 1 || count > 10000 || !payment_id) {
        return res.status(400).json({ success: false, message: 'Invalid credit purchase request' });
    }
    console.log(`[BUILD CREDITS REQUEST] Pack: ${pack_id}, Credits: ${count}, Payment ID: ${payment_id}, Simulation: ${!!simulation}, Account: ${email || 'guest'}`);
    res.json({
        success: true,
        verified: false,
        message: 'Purchase request received. Verify payment before granting production credits.',
        pack_id,
        credits: count,
        payment_id
    });
});

// Mock Subscription Endpoint
app.post('/api/buy', (req, res) => {
    const { plan_name, daily_limit, duration_days, payment_id } = req.body;
    console.log(`[SUBSCRIPTION PURCHASED] Plan: ${plan_name}, Daily Limit: ${daily_limit}, Payment ID: ${payment_id}`);

    res.json({
        success: true,
        message: `Plan ${plan_name} activated successfully`,
        subscription: {
            plan_name,
            daily_limit,
            payment_id,
            expires_at: Date.now() + (duration_days * 24 * 60 * 60 * 1000)
        }
    });
});

app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Detect all local Wi-Fi / Network IPv4 addresses
function getLocalIpAddresses() {
    const interfaces = os.networkInterfaces();
    const addresses = [];
    for (const name of Object.keys(interfaces)) {
        for (const net of interfaces[name]) {
            if (net.family === 'IPv4' && !net.internal) {
                addresses.push({ name, address: net.address });
            }
        }
    }
    return addresses;
}

app.listen(PORT, '0.0.0.0', () => {
    const localIps = getLocalIpAddresses();
    console.log(`\n==================================================`);
    console.log(`  APK Creator Premium Web Server running on port ${PORT}`);
    console.log(`  Local PC URL:        http://localhost:${PORT}`);
    console.log(`  Android Emulator:    http://10.0.2.2:${PORT}`);
    if (localIps.length > 0) {
        console.log(`\n  📱 Wi-Fi Physical Device URLs (Enter in Android App):`);
        localIps.forEach(ip => {
            console.log(`   -> http://${ip.address}:${PORT}  (${ip.name})`);
        });
    }
    console.log(`==================================================\n`);
});
