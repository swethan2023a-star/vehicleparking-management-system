const express = require("express");
const router = express.Router();
const Vehicle = require("../models/Vehicle");

// ✅ ADD VEHICLE
router.post("/", async (req, res) => {
  try {
    console.log("Incoming Data:", req.body); // 👈 DEBUG

    const { vehicleNumber, ownerName, vehicleType } = req.body;

    // ✅ Check if vehicleNumber exists
    if (!vehicleNumber) {
      return res.status(400).json({ message: "Vehicle Number is required ❌" });
    }

    const newVehicle = new Vehicle({
      vehicleNumber,
      ownerName,
      vehicleType
    });

    await newVehicle.save();

    res.json({
      message: "Vehicle added successfully ✅"
    });

  } catch (err) {
    console.log("ERROR:", err); // 👈 VERY IMPORTANT
    res.status(500).json({
      message: "Error saving vehicle ❌"
    });
  }
});

module.exports = router;