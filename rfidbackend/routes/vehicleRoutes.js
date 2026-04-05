const express = require('express');
const router = express.Router();
const Vehicle = require('../models/Vehicle'); // ✅ renamed
const QRCode = require('qrcode');

const TOTAL_SLOTS = 50;


// ================== ENTRY API ==================
router.post('/entry', async (req, res) => {
  try {

    // ✅ Prevent duplicate entry
    const existing = await Vehicle.findOne({
      vehicleNumber: req.body.vehicleNumber,
      slotStatus: "Occupied"
    });

    if (existing) {
      return res.status(400).json({ message: "Vehicle already inside" });
    }

    // ✅ Get occupied slots
    const occupied = await Vehicle.find({ slotStatus: "Occupied" }).select("slotNumber");
    const occupiedNumbers = occupied.map(v => v.slotNumber);

    // ✅ Find first free slot
    let slotNumber = 1;
    while (occupiedNumbers.includes(slotNumber)) {
      slotNumber++;
    }

    if (slotNumber > TOTAL_SLOTS) {
      return res.status(400).json({ message: "Parking Full" });
    }

    // ✅ Create vehicle
    const vehicle = new Vehicle({
      vehicleId: req.body.vehicleNumber,
      vehicleNumber: req.body.vehicleNumber,
      ownerName: req.body.ownerName,
      ownerEmail: req.body.ownerEmail,
      vehicleType: req.body.vehicleType,
      slotNumber,
      slotStatus: "Occupied"
    });

    await vehicle.save();

    const freeSlots = TOTAL_SLOTS - (occupiedNumbers.length + 1);

    res.status(201).json({
      message: "Vehicle Parked Successfully",
      freeSlots,
      vehicle
    });

  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});


// ================== EXIT API ==================
router.put('/exit/:vehicleNumber', async (req, res) => {
  try {

    const vehicle = await Vehicle.findOne({
      vehicleNumber: req.params.vehicleNumber,
      slotStatus: "Occupied"
    });

    if (!vehicle) {
      return res.status(404).json({ message: "Vehicle not found or already exited" });
    }

    vehicle.exitTime = new Date();

    const hours = Math.ceil(
      (vehicle.exitTime - vehicle.entryTime) / (1000 * 60 * 60)
    );

    vehicle.totalHours = hours;

    // ✅ Pricing
    let baseRate = vehicle.vehicleType === "2W" ? 20 : 40;
    let baseFee = hours * baseRate;

    let penalty = hours > 1 ? (hours - 1) * 10 : 0;

    vehicle.penalty = penalty;
    vehicle.fee = baseFee + penalty;

    vehicle.slotStatus = "Free";

    // ✅ QR generation
    const paymentData = `Vehicle: ${vehicle.vehicleNumber}\nAmount: ₹${vehicle.fee}`;
    const qrImage = await QRCode.toDataURL(paymentData);

    vehicle.paymentQR = qrImage;

    await vehicle.save();

    const occupiedSlots = await Vehicle.countDocuments({ slotStatus: "Occupied" });
    const freeSlots = TOTAL_SLOTS - occupiedSlots;

    res.status(200).json({
      message: "Exit Updated Successfully",
      freeSlots,
      vehicle
    });

  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});


// ================== GET ALL VEHICLES ==================
router.get('/', async (req, res) => {
  try {
    const vehicles = await Vehicle.find().sort({ createdAt: -1 });
    res.json(vehicles);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});


// ================== SLOT STATUS API ==================
router.get('/slots/status', async (req, res) => {
  try {

    const occupiedSlots = await Vehicle.countDocuments({ slotStatus: "Occupied" });
    const freeSlots = TOTAL_SLOTS - occupiedSlots;

    res.json({
      totalSlots: TOTAL_SLOTS,
      occupiedSlots,
      freeSlots
    });

  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;