const mongoose = require('mongoose');

const vehicleSchema = new mongoose.Schema({

  // 🔥 Replace RFID with vehicleId (auto-filled)
  vehicleId: { 
    type: String, 
    required: true 
  },

  ownerName: { 
    type: String, 
    required: true 
  },

  // ✅ Make optional (not always needed)
  ownerEmail: { 
    type: String 
  },

  vehicleNumber: { 
    type: String, 
    required: true 
  },

  vehicleType: { 
    type: String,
    enum: ['2W', '4W'],
    required: true
  },

  slotNumber: { 
    type: Number,
    required: true
  },

  slotStatus: { 
    type: String,
    enum: ['Free', 'Occupied'],
    default: 'Occupied'
  },

  entryTime: {
    type: Date,
    default: Date.now
  },

  exitTime: {
    type: Date
  },

  // ✅ Add defaults to avoid errors
  totalHours: {
    type: Number,
    default: 0
  },

  fee: {
    type: Number,
    default: 0
  },

  penalty: {
    type: Number,
    default: 0
  },

  paymentQR: {
    type: String
  }

}, { timestamps: true });

module.exports = mongoose.model('Vehicle', vehicleSchema);