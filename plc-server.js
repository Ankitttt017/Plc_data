// ============================================================
// plc-server.js
// Node.js backend — Mitsubishi PLC MC Protocol Type3E Binary
// Socket.io se React ko live data bhejta hai
// ============================================================
// Install:  npm install express socket.io cors
// Run:      node plc-server.js
// ============================================================

const net = require("net");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");

// ─── CONFIG ────────────────────────────────────────────────
const PLC_IP   = "192.168.117.203";
const PLC_PORT = 5003;
const POLL_INTERVAL_MS = 1000;          // har 1 second mein read karega
const SERVER_PORT = 3001;               // React is port se connect karega
// ───────────────────────────────────────────────────────────

// ─── REGISTER MAP ──────────────────────────────────────────
// name : { register, unit, deviceCode }
// D register ka device code binary mode mein 0xA8 hota hai
const REGISTERS = {
  "Cycle Time":                { reg: 1127, unit: "sec" },
  "Die Close Core In Time":    { reg: 1128, unit: "sec" },
  "Pouring Time":              { reg: 1129, unit: "sec" },
  "Shot FWD Time":             { reg: 1130, unit: "sec" },
  "Curing Time":               { reg: 1137, unit: "sec" },
  "Die Open Core Out Time":    { reg: 1132, unit: "sec" },
  "Ejector Time":              { reg: 1133, unit: "sec" },
  "Extract Time":              { reg: 1134, unit: "sec" },
  "Spray Time":                { reg: 1135, unit: "sec" },

  "Clamp Force":               { reg: 1044, unit: "%"   },
  "Clamp Tonnage":             { reg: 1045, unit: "TON" },

  "Shot Acc Pressure":         { reg: 1700, unit: "bar" },
  "Intensification Acc Pressure": { reg: 1701, unit: "bar" },

  "V1 Speed":                  { reg: 6900, unit: "mm/s" },
  "V2 Speed":                  { reg: 6902, unit: "mm/s" },
  "V3 Speed":                  { reg: 6904, unit: "mm/s" },
  "V4 Speed":                  { reg: 6906, unit: "mm/s" },

  "Accel Point":               { reg: 6908, unit: "mm"  },
  "Deaccel Point":             { reg: 6910, unit: "mm"  },

  "Metal Pressure":            { reg: 6912, unit: "bar" },
  "Intensification Time":      { reg: 6914, unit: "ms"  },

  "Biscuit Thickness":         { reg: 6916, unit: "mm"  },

  "Clamp Tonnage HE LOW":      { reg: 6918, unit: "%"   },
  "Clamp Tonnage HE LOW MN":   { reg: 6920, unit: "TON" },

  "Clamp Tonnage OP UP":       { reg: 6922, unit: "%"   },
  "Clamp Tonnage OP LOW":      { reg: 6924, unit: "%"   },
  "Clamp Tonnage HE UP":       { reg: 6926, unit: "%"   },

  "Vacuum Pressure":           { reg: 6928, unit: "bar" },

  "Cooling Water MOV":         { reg: 6930, unit: "L/min" },
  "Cooling Water STA":         { reg: 6932, unit: "L/min" },

  "Furnace Metal Temp":        { reg: 6934, unit: "°C"  },

  "Jet Cooling Pressure":      { reg: 6954, unit: "bar" },
};
// ───────────────────────────────────────────────────────────


// ─── MC PROTOCOL HELPER ────────────────────────────────────
// Type3E Binary — ek register read karne ka packet banata hai
function buildReadPacket(deviceNumber) {
  const buf = Buffer.alloc(21);

  // Subheader
  buf.writeUInt16LE(0x0050, 0);
  // Serial No
  buf.writeUInt16LE(0x0000, 2);
  // Reserved
  buf.writeUInt16LE(0x0000, 4);
  // Network No
  buf.writeUInt8(0x00, 6);
  // PC No
  buf.writeUInt8(0xFF, 7);
  // IO No (0x03FF)
  buf.writeUInt16LE(0x03FF, 8);
  // Station No
  buf.writeUInt8(0x00, 10);
  // Request data length (remaining bytes after this field: 12 bytes)
  buf.writeUInt16LE(0x000C, 11);
  // CPU monitoring timer
  buf.writeUInt16LE(0x0010, 13);
  // Command: Batch Read (0x0401)
  buf.writeUInt16LE(0x0401, 15);
  // Subcommand: Word units (0x0000)
  buf.writeUInt16LE(0x0000, 17);
  // Head device number (3 bytes, little-endian)
  buf.writeUInt8(deviceNumber & 0xFF, 19);
  buf.writeUInt8((deviceNumber >> 8) & 0xFF, 20);

  // Device code aur read count ke liye extra bytes
  const buf2 = Buffer.alloc(2);
  buf2.writeUInt8(0xA8, 0);   // D register device code
  buf2.writeUInt16LE(0x0001, 0); // read count = 1 word — overwrite karte hain

  const final = Buffer.alloc(23);
  buf.copy(final, 0);
  // Device number ka 3rd byte
  final[21] = (deviceNumber >> 16) & 0xFF;
  // Device code
  final[22] = 0xA8;

  // Read count append
  const packet = Buffer.alloc(25);
  final.copy(packet, 0, 0, 23);
  packet.writeUInt16LE(0x0001, 23); // read count = 1

  return packet;
}

// Response se word value nikalta hai
function parseResponse(buf) {
  // Response structure:
  // [0-1]  subheader D000
  // [2-3]  serial
  // [4-5]  reserved
  // [6]    network
  // [7]    PC
  // [8-9]  IO
  // [10]   station
  // [11-12] data length
  // [13-14] end code  (0x0000 = success)
  // [15-16] data (1 word)
  if (buf.length < 17) return null;
  const endCode = buf.readUInt16LE(13);
  if (endCode !== 0x0000) return null;
  return buf.readUInt16LE(15);
}

// TCP socket se ek register synchronously read karta hai (Promise based)
function readRegister(client, deviceNumber) {
  return new Promise((resolve, reject) => {
    const packet = buildReadPacket(deviceNumber);
    let response = Buffer.alloc(0);

    const onData = (data) => {
      response = Buffer.concat([response, data]);
      if (response.length >= 17) {
        client.removeListener("data", onData);
        const value = parseResponse(response);
        if (value === null) reject(new Error("PLC response error"));
        else resolve(value);
      }
    };

    const onError = (err) => {
      client.removeListener("data", onData);
      reject(err);
    };

    client.once("data", onData);
    client.once("error", onError);
    client.write(packet);
  });
}
// ───────────────────────────────────────────────────────────


// ─── EXPRESS + SOCKET.IO SETUP ─────────────────────────────
const app    = express();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] }
});

app.use(cors());
app.use(express.json());

// Simple health check endpoint
app.get("/", (req, res) => res.json({ status: "PLC Server Running ✅" }));
// ───────────────────────────────────────────────────────────


// ─── PLC CONNECTION + POLLING LOOP ─────────────────────────
let plcClient = null;
let previousCycleTime = null;
let cycleRunning = false;
let pollingInterval = null;

function connectPLC() {
  console.log(`\n🔌 PLC se connect ho raha hai ${PLC_IP}:${PLC_PORT}...`);

  plcClient = new net.Socket();

  plcClient.connect(PLC_PORT, PLC_IP, () => {
    console.log("✅ PLC Connected Successfully");
    console.log("⏳ Cycle ka intezaar hai...\n");
    io.emit("plc_status", { connected: true });
    startPolling();
  });

  plcClient.on("error", (err) => {
    console.error("❌ PLC Connection Error:", err.message);
    io.emit("plc_status", { connected: false, error: err.message });
    stopPolling();
    // 5 second baad reconnect karo
    setTimeout(connectPLC, 5000);
  });

  plcClient.on("close", () => {
    console.warn("⚠️  PLC connection band ho gayi");
    io.emit("plc_status", { connected: false, error: "Connection closed" });
    stopPolling();
    setTimeout(connectPLC, 5000);
  });
}

function startPolling() {
  if (pollingInterval) clearInterval(pollingInterval);

  pollingInterval = setInterval(async () => {
    if (!plcClient || plcClient.destroyed) return;

    try {
      // ── Cycle Time padhna (D1127) ──
      const currentCycleTime = await readRegister(plcClient, 1127);

      if (previousCycleTime === null) {
        previousCycleTime = currentCycleTime;
      }

      // ── Cycle Start Detect ──
      if (currentCycleTime === previousCycleTime && !cycleRunning) {
        cycleRunning = true;
        console.log("🚀 CYCLE STARTED");
        io.emit("cycle_event", { type: "start", timestamp: new Date() });
      }

      // ── Cycle Complete Detect ──
      if (currentCycleTime !== previousCycleTime) {
        cycleRunning = false;
        const timestamp = new Date();
        console.log(`\n✅ CYCLE COMPLETED — ${timestamp.toLocaleString()}`);

        // ── Saare registers padho ──
        const readings = {};
        for (const [name, { reg, unit }] of Object.entries(REGISTERS)) {
          try {
            const value = await readRegister(plcClient, reg);
            readings[name] = { value, unit };
            console.log(`  ${name.padEnd(35)}: ${value} ${unit}`);
          } catch (e) {
            readings[name] = { value: null, unit, error: e.message };
          }
        }

        // ── React ko bhejo ──
        io.emit("cycle_complete", {
          timestamp,
          cycleTime: currentCycleTime,
          readings,
        });

        console.log("\n⏳ Agla cycle ka intezaar hai...\n");
        previousCycleTime = currentCycleTime;
      }

    } catch (err) {
      console.error("❌ Polling error:", err.message);
    }

  }, POLL_INTERVAL_MS);
}

function stopPolling() {
  if (pollingInterval) {
    clearInterval(pollingInterval);
    pollingInterval = null;
  }
}
// ───────────────────────────────────────────────────────────


// ─── SOCKET.IO EVENTS ──────────────────────────────────────
io.on("connection", (socket) => {
  console.log(`🌐 React client connected: ${socket.id}`);

  // Naye client ko current status bhejo
  socket.emit("plc_status", {
    connected: plcClient !== null && !plcClient.destroyed,
  });

  socket.on("disconnect", () => {
    console.log(`🔴 React client disconnected: ${socket.id}`);
  });
});
// ───────────────────────────────────────────────────────────


// ─── START ─────────────────────────────────────────────────
server.listen(SERVER_PORT, () => {
  console.log(`\n🚀 Server chal raha hai: http://localhost:${SERVER_PORT}`);
  connectPLC();
});

// Graceful shutdown
process.on("SIGINT", () => {
  console.log("\n\n🛑 Server band ho raha hai...");
  stopPolling();
  if (plcClient) plcClient.destroy();
  server.close(() => process.exit(0));
});
