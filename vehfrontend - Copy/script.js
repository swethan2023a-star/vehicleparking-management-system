async function processExit() {
    const vNum = document.getElementById('exitVehicleNumber').value;
    const response = await fetch('/api/exit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vehicleNumber: vNum })
    });
    const data = await response.json();

    if(data.fee) {
        document.getElementById('feeDisplay').innerText = `Total Fee: ₹${data.fee}`;
        
        // Generate QR Code via Google Charts API
        const qrUrl = `https://chart.googleapis.com/chart?chs=200x200&cht=qr&chl=${encodeURIComponent(data.upiString)}`;
        document.getElementById('qrCodeContainer').innerHTML = `<img src="${qrUrl}" alt="Scan to Pay">`;
    }
}