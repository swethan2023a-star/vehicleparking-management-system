const API_URL = "http://localhost:5000/api";

// LOGIN
async function login() {
  const user = document.getElementById("username").value;
  const pass = document.getElementById("password").value;

  if (!user || !pass) {
    document.getElementById("error").innerText = "Fill all fields!";
    return;
  }

  try {
    const res = await fetch("http://localhost:5000/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ username: user, password: pass })
    });

    const data = await res.json();

    if (data.success) {
      localStorage.setItem("user", user);
      window.location.href = "dashboard.html";
    } else {
      document.getElementById("error").innerText = "Invalid login!";
    }
  } catch {
    document.getElementById("error").innerText = "Server error!";
  }
}

// LOGOUT
function logout() {
  localStorage.clear();
  window.location.href = "login.html";
}

// NAVIGATION
function goEntry() { window.location.href = "entry.html"; }
function goExit() { window.location.href = "exit.html"; }
function viewList() { window.location.href = "list.html"; }
function goBack() { window.location.href = "dashboard.html"; }

// ENTRY
async function addVehicle() {
  const data = {
    vehicleNumber: document.getElementById("num").value,
    ownerName: document.getElementById("name").value,
    vehicleType: document.getElementById("type").value
  };

  document.getElementById("msg").innerText = "Vehicle Added!";
}

// EXIT
function exitVehicle() {
  document.getElementById("result").innerText = "Fee: ₹100";

  document.getElementById("qr").src =
    "https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=Pay100";
  document.getElementById("qr").style.display = "block";
}