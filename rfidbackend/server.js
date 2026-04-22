require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const twilio = require('twilio');
const crypto = require('crypto');
const QRCode = require('qrcode');
const path = require('path');

// --- 1. IMPORT MODELS ---
const Vehicle = require('./models/Vehicle');
const User = require('./models/user');

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const FRONTEND_DIR = path.resolve(__dirname, '../vehfrontend - Copy');

// --- 2. MIDDLEWARE ---
app.use(cors());
app.use(express.json());
app.use(express.static(FRONTEND_DIR));

// Initialize Twilio
function isValidTwilioConfig() {
    const sid = String(process.env.TWILIO_SID || '').trim();
    const token = String(process.env.TWILIO_AUTH_TOKEN || '').trim();
    const phone = String(process.env.TWILIO_PHONE || '').trim();
    if (!sid || !token || !phone) return false;
    if (sid.includes('your_actual') || token.includes('your_actual') || phone.includes('your_twilio')) return false;
    if (!sid.startsWith('AC')) return false;
    if (!phone.startsWith('+')) return false;
    return true;
}

const hasTwilioCreds = isValidTwilioConfig();
const client = hasTwilioCreds ? twilio(process.env.TWILIO_SID, process.env.TWILIO_AUTH_TOKEN) : null;
const upiId = process.env.UPI_ID || "smartpark@upi";
const otpStore = new Map();

function normalizePhone(phone) {
    let value = String(phone || '').trim().replace(/\s+/g, '').replace(/-/g, '');
    if (!value) return '';
    if (!value.startsWith('+') && /^\d{10}$/.test(value)) {
        // Default to India country code when a 10-digit local number is provided.
        value = `+91${value}`;
    }
    return value;
}

function getDateRange(query) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (query.dateFrom) {
        const from = new Date(`${query.dateFrom}T00:00:00`);
        if (!Number.isNaN(from.getTime())) start.setTime(from.getTime());
    }
    if (query.dateTo) {
        const to = new Date(`${query.dateTo}T23:59:59.999`);
        if (!Number.isNaN(to.getTime())) end.setTime(to.getTime());
    }
    return { start, end };
}

function buildLocationFilter(location) {
    if (!location) return {};
    return { location };
}

function computeVehicleFee(vehicle) {
    if (vehicle.feeCharged && vehicle.feeCharged > 0) return vehicle.feeCharged;
    if (vehicle.amountPaid && vehicle.amountPaid > 0) return vehicle.amountPaid;
    if (!vehicle.entryTime || !vehicle.exitTime) return 0;
    const durationHrs = Math.max(1, Math.ceil((new Date(vehicle.exitTime) - new Date(vehicle.entryTime)) / (1000 * 60 * 60)));
    return durationHrs * 50;
}

function buildUpiString(amount) {
    return `upi://pay?pa=${upiId}&pn=SmartPark&am=${amount}&cu=INR&tn=Parking%20Fee`;
}

function buildReceiptPayload(vehicle) {
    return {
        receiptNo: vehicle.receiptNo,
        exitSessionId: vehicle.exitSessionId,
        vehicleNumber: vehicle.vehicleNumber,
        ownerName: vehicle.ownerName,
        location: vehicle.location,
        slot: vehicle.slot,
        vehicleType: vehicle.vehicleType,
        entryTime: vehicle.entryTime,
        exitTime: vehicle.exitTime,
        paymentStatus: vehicle.paymentStatus,
        paymentMethod: vehicle.paymentMethod,
        paymentRef: vehicle.paymentRef || '',
        feeCharged: computeVehicleFee(vehicle),
        paidAt: vehicle.paidAt
    };
}

function escapeCsvValue(value) {
    const raw = value === undefined || value === null ? '' : String(value);
    return `"${raw.replace(/"/g, '""')}"`;
}

// --- 3. AUTHENTICATION ---
app.post('/api/register', async (req, res) => {
    try {
        const { username, password } = req.body;
        const phoneNumber = normalizePhone(req.body.phoneNumber);
        if (!username || !password || !phoneNumber) {
            return res.status(400).json({ message: "username, password and phoneNumber are required" });
        }
        const newUser = new User({ username, password, phoneNumber });
        await newUser.save();
        res.json({ message: "Registration Successful!" });
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ message: "Username or phone already registered" });
        res.status(500).json({ message: "Server Error" });
    }
});

app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        const user = await User.findOne({ username, password });
        if (!user) return res.status(401).json({ message: "Invalid credentials" });
        res.json({ message: "Login Successful!" });
    } catch (err) { res.status(500).json({ message: "Server Error" }); }
});

app.post('/api/auth/send-otp', async (req, res) => {
    try {
        const { username, password } = req.body;
        const phoneNumber = normalizePhone(req.body.phoneNumber);
        if (!username || !password || !phoneNumber) {
            return res.status(400).json({ message: "username, password and phoneNumber are required" });
        }

        const user = await User.findOne({ username, password });
        if (!user) return res.status(401).json({ message: "Invalid credentials" });

        const savedPhone = normalizePhone(user.phoneNumber);
        if (savedPhone && savedPhone !== phoneNumber) {
            return res.status(401).json({ message: "Phone number does not match registered account" });
        }
        if (!savedPhone) {
            user.phoneNumber = phoneNumber;
            await user.save();
        }

        const otp = String(Math.floor(100000 + Math.random() * 900000));
        const expiresAt = Date.now() + 5 * 60 * 1000;
        otpStore.set(username, { otp, phoneNumber, expiresAt, attempts: 0 });

        if (client) {
            await client.messages.create({
                body: `SmartPark OTP: ${otp}. Valid for 5 minutes.`,
                from: process.env.TWILIO_PHONE,
                to: phoneNumber
            });
            res.json({ message: "OTP sent successfully" });
        } else {
            console.log(`OTP for ${username} (${phoneNumber}): ${otp}`);
            res.json({ message: "OTP generated in server console (Twilio not configured)" });
        }
    } catch (err) {
        res.status(500).json({ message: "Failed to send OTP", error: err.message });
    }
});

app.post('/api/auth/verify-otp', async (req, res) => {
    try {
        const { username, otp } = req.body;
        if (!username || !otp) return res.status(400).json({ message: "username and otp are required" });

        const session = otpStore.get(username);
        if (!session) return res.status(400).json({ message: "No OTP session found. Request a new OTP." });
        if (Date.now() > session.expiresAt) {
            otpStore.delete(username);
            return res.status(400).json({ message: "OTP expired. Request a new OTP." });
        }

        session.attempts += 1;
        if (session.attempts > 5) {
            otpStore.delete(username);
            return res.status(429).json({ message: "Too many invalid attempts. Request a new OTP." });
        }

        if (String(otp).trim() !== session.otp) {
            return res.status(401).json({ message: "Invalid OTP" });
        }

        otpStore.delete(username);
        return res.json({ message: "OTP verification successful" });
    } catch (err) {
        return res.status(500).json({ message: "Failed to verify OTP", error: err.message });
    }
});

// --- 4. PARKING LOGIC ---

// Pre-booking (Online Service)
app.post('/api/prebook', async (req, res) => {
    try {
        const { vehicleNumber, location, entryTime, exitTime, phoneNumber } = req.body;
        const ownerName = (req.body.ownerName || req.body.owner || req.body.ownername || '').trim();
        if (!vehicleNumber || !ownerName || !location || !entryTime || !exitTime) {
            return res.status(400).json({ message: "vehicleNumber, ownerName, location, entryTime and exitTime are required" });
        }
        const vNum = vehicleNumber.toUpperCase();
        const bookingID = crypto.randomBytes(4).toString('hex').toUpperCase(); 

        const duration = Math.ceil((new Date(exitTime) - new Date(entryTime)) / (1000 * 60 * 60));
        const amount = duration * 50;

        const totalCount = await Vehicle.countDocuments({ location });
        const slot = `P-${totalCount + 1}`;

        const newPreBooking = new Vehicle({
            vehicleNumber: vNum, ownerName, location, entryTime, exitTime,
            slot, phoneNumber, bookingID, amountPaid: amount,
            paymentStatus: 'Paid', isParked: false 
        });

        await newPreBooking.save();

        if (client && phoneNumber) {
            try {
                await client.messages.create({
                    body: `SmartPark: Confirmed! Slot: ${slot}, Booking ID: ${bookingID}, Paid: Rs ${amount}.`,
                    from: process.env.TWILIO_PHONE,
                    to: phoneNumber
                });
            } catch (smsErr) { console.log("SMS Error:", smsErr.message); }
        }

        res.json({ message: "Pre-booking Successful!", amount, slot, bookingID });
    } catch (err) { res.status(500).json({ message: "Error", error: err.message }); }
});

// Vehicle Entry (FIXED & CONSOLIDATED)
app.post('/api/entry', async (req, res) => {
    try {
        const { vehicleNumber, vehicleType, bookingID, location = "Vellore" } = req.body;
        const ownerName = (req.body.ownerName || req.body.owner || req.body.ownername || '').trim();
        const vNum = vehicleNumber ? vehicleNumber.toUpperCase() : null;
        
        // 1. Check if this is a Pre-booked vehicle arriving
        let vehicle = await Vehicle.findOne({ 
            $or: [{ vehicleNumber: vNum }, { bookingID: bookingID }],
            location, 
            isParked: false 
        });

        if (vehicle) {
            vehicle.isParked = true; 
            vehicle.entryTime = new Date(); 
            // Update ownerName and Type if they were changed/provided at the gate
            if (ownerName) vehicle.ownerName = ownerName;
            if (!vehicle.ownerName) vehicle.ownerName = 'Guest';
            if (vehicleType) vehicle.vehicleType = vehicleType;

            await vehicle.save();
            console.log(`🚗 PRE-BOOKED ARRIVAL: ${vehicle.vehicleNumber}`);
            return res.json({ message: "Pre-booked Entry Recognized!", slot: vehicle.slot });
        }

        // 2. Standard Offline Entry (Manual Entry)
        // Check if ownerName exists for new entry to prevent validation error
        if (!ownerName) {
            return res.status(400).json({ message: "ownerName is required for local entry" });
        }

        const activeCount = await Vehicle.countDocuments({ location, isParked: true });
        const slot = (location === "Vellore") ? `V-${activeCount + 1}` : `S-${activeCount + 1}`;

        const newEntry = new Vehicle({
            vehicleNumber: vNum, 
            ownerName: ownerName, 
            vehicleType: vehicleType,
            location: location, 
            slot: slot, 
            isParked: true, 
            entryTime: new Date(),
            paymentStatus: 'Pending'
        });

        await newEntry.save();
        console.log(`🚗 LOCAL ENTRY: ${vNum}`);
        res.json({ message: "Local Entry Success", slot });
    } catch (err) {
        console.log("❌ Entry Error:", err.message);
        res.status(500).json({ message: "Entry Error", details: err.message });
    }
});

// Vehicle Exit Logic
app.post('/api/exit', async (req, res) => {
    try {
        const { vehicleNumber } = req.body;
        if (!vehicleNumber) return res.status(400).json({ message: "Vehicle number required" });

        const vNum = vehicleNumber.toUpperCase();
        const vehicle = await Vehicle.findOne({ vehicleNumber: vNum, isParked: true });

        if (!vehicle) {
            return res.status(404).json({ message: "Vehicle not found in parking." });
        }

        const now = new Date();
        const durationHrs = Math.max(1, Math.ceil((now - new Date(vehicle.entryTime)) / (1000 * 60 * 60)));
        const finalFee = vehicle.amountPaid > 0 ? vehicle.amountPaid : (durationHrs * 50);
        const upiString = buildUpiString(finalFee);
        const exitSessionId = vehicle.exitSessionId || crypto.randomBytes(6).toString('hex').toUpperCase();
        const qrUrl = `https://quickchart.io/qr?size=220&text=${encodeURIComponent(upiString)}`;
        let qrDataUrl = '';
        try {
            qrDataUrl = await QRCode.toDataURL(upiString, { width: 220, margin: 1 });
        } catch (qrErr) {
            console.log("QR generation warning:", qrErr.message);
        }

        vehicle.exitSessionId = exitSessionId;
        vehicle.feeCharged = finalFee;
        vehicle.paymentStatus = 'Pending';
        vehicle.exitTime = now;
        await vehicle.save();

        res.json({
            message: "Exit fee calculated. Complete payment to close exit.",
            vehicleNumber: vehicle.vehicleNumber,
            fee: finalFee,
            duration: durationHrs,
            upiString,
            qrDataUrl,
            qrUrl,
            exitSessionId,
            paymentModes: ['UPI', 'CARD', 'CASH'],
            paymentStatus: vehicle.paymentStatus
        });
    } catch (err) {
        res.status(500).json({ message: "Exit Error", error: err.message });
    }
});

app.post('/api/payment/confirm', async (req, res) => {
    try {
        const { exitSessionId, method, paymentRef = '' } = req.body;
        if (!exitSessionId || !method) {
            return res.status(400).json({ message: "exitSessionId and method are required" });
        }

        const normalizedMethod = String(method).toUpperCase();
        const validMethods = ['UPI', 'CARD', 'CASH'];
        if (!validMethods.includes(normalizedMethod)) {
            return res.status(400).json({ message: "Invalid payment method. Use UPI, CARD, or CASH." });
        }

        const vehicle = await Vehicle.findOne({ exitSessionId, isParked: true });
        if (!vehicle) {
            return res.status(404).json({ message: "Exit session not found or already closed." });
        }

        const fee = computeVehicleFee(vehicle);
        vehicle.paymentMethod = normalizedMethod;
        vehicle.paymentRef = String(paymentRef || '').trim();
        vehicle.paymentStatus = 'Paid';
        vehicle.paidAt = new Date();
        vehicle.amountPaid = fee;
        vehicle.feeCharged = fee;
        vehicle.isParked = false;
        if (!vehicle.exitTime) vehicle.exitTime = new Date();
        if (!vehicle.receiptNo) {
            vehicle.receiptNo = `RCP-${Date.now().toString().slice(-8)}-${Math.floor(Math.random() * 90 + 10)}`;
        }
        await vehicle.save();

        const receipt = buildReceiptPayload(vehicle);
        res.json({
            message: "Payment confirmed. Exit completed.",
            paymentStatus: vehicle.paymentStatus,
            receipt,
            receiptDownloadUrl: `/api/payment/receipt/${vehicle.exitSessionId}/download`
        });
    } catch (err) {
        res.status(500).json({ message: "Payment confirmation error", error: err.message });
    }
});

app.get('/api/payment/status/:exitSessionId', async (req, res) => {
    try {
        const vehicle = await Vehicle.findOne({ exitSessionId: req.params.exitSessionId })
            .select('vehicleNumber paymentStatus paymentMethod paymentRef feeCharged amountPaid paidAt receiptNo isParked');
        if (!vehicle) return res.status(404).json({ message: "Payment session not found" });
        res.json({
            vehicleNumber: vehicle.vehicleNumber,
            paymentStatus: vehicle.paymentStatus,
            paymentMethod: vehicle.paymentMethod,
            paymentRef: vehicle.paymentRef,
            amount: computeVehicleFee(vehicle),
            paidAt: vehicle.paidAt,
            receiptNo: vehicle.receiptNo,
            isParked: vehicle.isParked
        });
    } catch (err) {
        res.status(500).json({ message: "Payment status error", error: err.message });
    }
});

app.get('/api/payment/receipt/:exitSessionId', async (req, res) => {
    try {
        const vehicle = await Vehicle.findOne({ exitSessionId: req.params.exitSessionId });
        if (!vehicle) return res.status(404).json({ message: "Receipt not found" });
        res.json(buildReceiptPayload(vehicle));
    } catch (err) {
        res.status(500).json({ message: "Receipt error", error: err.message });
    }
});

app.get('/api/payment/receipt/:exitSessionId/download', async (req, res) => {
    try {
        const vehicle = await Vehicle.findOne({ exitSessionId: req.params.exitSessionId });
        if (!vehicle) return res.status(404).send("Receipt not found");
        const receipt = buildReceiptPayload(vehicle);
        const html = `
<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>SmartPark Receipt ${receipt.receiptNo || ''}</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 24px; color: #123; }
    .card { max-width: 600px; margin: 0 auto; border: 1px solid #ccd; border-radius: 10px; padding: 20px; }
    h2 { margin-top: 0; }
    .row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px dashed #e0e6ef; }
    .footer { margin-top: 18px; font-size: 12px; color: #667; }
  </style>
</head>
<body>
  <div class="card">
    <h2>SmartPark Payment Receipt</h2>
    <div class="row"><span>Receipt No</span><strong>${receipt.receiptNo || ''}</strong></div>
    <div class="row"><span>Vehicle Number</span><strong>${receipt.vehicleNumber || ''}</strong></div>
    <div class="row"><span>Owner Name</span><strong>${receipt.ownerName || ''}</strong></div>
    <div class="row"><span>Location</span><strong>${receipt.location || ''}</strong></div>
    <div class="row"><span>Slot</span><strong>${receipt.slot || ''}</strong></div>
    <div class="row"><span>Entry Time</span><strong>${receipt.entryTime ? new Date(receipt.entryTime).toLocaleString() : ''}</strong></div>
    <div class="row"><span>Exit Time</span><strong>${receipt.exitTime ? new Date(receipt.exitTime).toLocaleString() : ''}</strong></div>
    <div class="row"><span>Payment Method</span><strong>${receipt.paymentMethod || ''}</strong></div>
    <div class="row"><span>Payment Ref</span><strong>${receipt.paymentRef || '-'}</strong></div>
    <div class="row"><span>Amount Paid</span><strong>Rs ${receipt.feeCharged || 0}</strong></div>
    <div class="row"><span>Payment Status</span><strong>${receipt.paymentStatus || ''}</strong></div>
    <div class="row"><span>Paid At</span><strong>${receipt.paidAt ? new Date(receipt.paidAt).toLocaleString() : ''}</strong></div>
    <p class="footer">Generated by SmartPark System</p>
  </div>
</body>
</html>`;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="receipt_${receipt.receiptNo || req.params.exitSessionId}.html"`);
        res.send(html);
    } catch (err) {
        res.status(500).send(`Receipt generation error: ${err.message}`);
    }
});

app.get('/api/vehicles', async (req, res) => {
    try {
        const { location } = req.query;
        const query = { isParked: true };
        if (location) query.location = location;

        const vehicles = await Vehicle.find(query)
            .sort({ entryTime: -1 })
            .select('vehicleNumber ownerName vehicleType location slot entryTime');

        res.json(vehicles);
    } catch (err) {
        res.status(500).json({ message: "Vehicle list error", error: err.message });
    }
});

// Dashboard Stats
app.get('/api/dashboard-stats', async (req, res) => {
    try {
        let { location = "Vellore" } = req.query;
        const totalSlots = 50; 
        const occupied = await Vehicle.countDocuments({ location, isParked: true });
        const reserved = await Vehicle.countDocuments({ location, isParked: false, paymentStatus: 'Paid', paymentMethod: null });

        res.json({ occupied, prebooked: reserved, available: totalSlots - occupied - reserved });
    } catch (err) { res.status(500).json({ message: "Stats Error" }); }
});

app.get('/api/reports/summary', async (req, res) => {
    try {
        const { location } = req.query;
        const { start, end } = getDateRange(req.query);
        const locationFilter = buildLocationFilter(location);

        const entryMatch = { ...locationFilter, entryTime: { $gte: start, $lte: end } };
        const exitMatch = { ...locationFilter, exitTime: { $gte: start, $lte: end } };

        const [totalEntries, totalExits, currentlyParked, prebooked, exitedVehicles, typeBreakdownRaw, hourlyRaw] = await Promise.all([
            Vehicle.countDocuments(entryMatch),
            Vehicle.countDocuments(exitMatch),
            Vehicle.countDocuments({ ...locationFilter, isParked: true }),
            Vehicle.countDocuments({ ...locationFilter, isParked: false, paymentStatus: 'Paid', paymentMethod: null }),
            Vehicle.find(exitMatch).select('entryTime exitTime amountPaid').lean(),
            Vehicle.aggregate([
                { $match: entryMatch },
                { $group: { _id: { $ifNull: ['$vehicleType', 'Unknown'] }, count: { $sum: 1 } } },
                { $sort: { count: -1 } }
            ]),
            Vehicle.aggregate([
                { $match: entryMatch },
                { $group: { _id: { $hour: '$entryTime' }, count: { $sum: 1 } } },
                { $sort: { _id: 1 } }
            ])
        ]);

        const totalRevenue = exitedVehicles.reduce((sum, v) => sum + computeVehicleFee(v), 0);

        const hourlyDistribution = Array.from({ length: 24 }, (_, hour) => {
            const match = hourlyRaw.find((h) => h._id === hour);
            return { hour, count: match ? match.count : 0 };
        });
        const peak = hourlyDistribution.reduce((best, current) => (current.count > best.count ? current : best), { hour: 0, count: 0 });

        res.json({
            range: { start, end },
            location: location || 'All',
            metrics: {
                totalEntries,
                totalExits,
                currentlyParked,
                prebooked,
                totalRevenue,
                peakHour: `${String(peak.hour).padStart(2, '0')}:00 - ${String((peak.hour + 1) % 24).padStart(2, '0')}:00`,
                peakCount: peak.count
            },
            typeBreakdown: typeBreakdownRaw.map((item) => ({ type: item._id, count: item.count })),
            hourlyDistribution
        });
    } catch (err) {
        res.status(500).json({ message: "Report summary error", error: err.message });
    }
});

app.get('/api/reports/export.csv', async (req, res) => {
    try {
        const { location } = req.query;
        const { start, end } = getDateRange(req.query);
        const locationFilter = buildLocationFilter(location);
        const match = { ...locationFilter, entryTime: { $gte: start, $lte: end } };

        const rows = await Vehicle.find(match)
            .sort({ entryTime: -1 })
            .select('vehicleNumber ownerName vehicleType location slot entryTime exitTime isParked paymentStatus paymentMethod paymentRef amountPaid feeCharged paidAt receiptNo bookingID')
            .lean();

        const headers = [
            'Vehicle Number',
            'Owner Name',
            'Vehicle Type',
            'Location',
            'Slot',
            'Entry Time',
            'Exit Time',
            'Is Parked',
            'Payment Status',
            'Payment Method',
            'Payment Ref',
            'Amount Paid',
            'Computed Fee',
            'Paid At',
            'Receipt No',
            'Booking ID'
        ];

        const csvLines = [headers.map(escapeCsvValue).join(',')];
        for (const row of rows) {
            csvLines.push([
                row.vehicleNumber,
                row.ownerName,
                row.vehicleType,
                row.location,
                row.slot,
                row.entryTime ? new Date(row.entryTime).toISOString() : '',
                row.exitTime ? new Date(row.exitTime).toISOString() : '',
                row.isParked,
                row.paymentStatus,
                row.paymentMethod,
                row.paymentRef,
                row.amountPaid,
                computeVehicleFee(row),
                row.paidAt ? new Date(row.paidAt).toISOString() : '',
                row.receiptNo,
                row.bookingID
            ].map(escapeCsvValue).join(','));
        }

        const fileDate = new Date().toISOString().slice(0, 10);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="parking_report_${fileDate}.csv"`);
        res.send(csvLines.join('\n'));
    } catch (err) {
        res.status(500).json({ message: "CSV export error", error: err.message });
    }
});

// Clear Database Route
app.get('/api/clear-db', async (req, res) => {
    await Vehicle.deleteMany({});
    console.log("🗑️ Database Cleared");
    res.send("Database Cleared Successfully!");
});

app.get('/', (req, res) => {
    res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
});

// --- 5. CONNECTION ---
mongoose.connect(process.env.MONGO_URI || "mongodb://localhost:27017/parkingDB")
    .then(() => {
        console.log("✅ Database Connected");
        app.listen(PORT, () => console.log(`🚀 Server running on http://localhost:${PORT}`));
    });
