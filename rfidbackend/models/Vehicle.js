const mongoose = require('mongoose');

const vehicleSchema = new mongoose.Schema({
    vehicleNumber: { type: String, required: true },
    ownerName: { type: String, required: true },
    location: { type: String, required: true },
    vehicleType: { type: String }, // <--- MAKE SURE THIS LINE EXISTS
    bookingID: { type: String, unique: true, sparse: true },
    slot: { type: String },
    entryTime: { type: Date, default: Date.now },
    exitTime: { type: Date },
    isParked: { type: Boolean, default: true },
    paymentStatus: { type: String, default: 'Pending' },
    paymentMethod: { type: String, enum: ['UPI', 'CARD', 'CASH', null], default: null },
    paymentRef: { type: String },
    feeCharged: { type: Number, default: 0 },
    paidAt: { type: Date },
    exitSessionId: { type: String, unique: true, sparse: true },
    receiptNo: { type: String, unique: true, sparse: true },
    phoneNumber: { type: String },
    amountPaid: { type: Number, default: 0 }
});

module.exports = mongoose.model('Vehicle', vehicleSchema);
