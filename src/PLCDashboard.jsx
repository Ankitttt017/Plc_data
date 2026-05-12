// ============================================================
// PLCDashboard.jsx  — v2.0
// Real-time PLC Monitor — Socket.io + Mock Simulator
// ============================================================
// Install: npm install socket.io-client
// ============================================================

import { useState, useEffect, useRef, useCallback } from "react";

// ── Uncomment this when using real server ──────────────────
// import { io } from "socket.io-client";
// const SERVER_URL = "http://localhost:3001";

// ── Register groups ────────────────────────────────────────
const REGISTER_GROUPS = [
  {
    id: "timings",
    label: "Cycle Timings",
    icon: "⏱",
    color: "#38bdf8",
    keys: [
      { name: "Cycle Time",             unit: "s"   },
      { name: "Die Close Core In Time", unit: "s"   },
      { name: "Pouring Time",           unit: "s"   },
      { name: "Shot FWD Time",          unit: "s"   },
      { name: "Curing Time",            unit: "s"   },
      { name: "Die Open Core Out Time", unit: "s"   },
      { name: "Ejector Time",           unit: "s"   },
      { name: "Extract Time",           unit: "s"   },
      { name: "Spray Time",             unit: "s"   },
    ],
  },
  {
    id: "clamp",
    label: "Clamp & Pressure",
    icon: "🔧",
    color: "#fb923c",
    keys: [
      { name: "Clamp Force",                   unit: "kN"  },
      { name: "Clamp Tonnage",                 unit: "T"   },
      { name: "Shot Acc Pressure",             unit: "bar" },
      { name: "Intensification Acc Pressure",  unit: "bar" },
      { name: "Vacuum Pressure",               unit: "mbar"},
      { name: "Metal Pressure",                unit: "bar" },
      { name: "Jet Cooling Pressure",          unit: "bar" },
    ],
  },
  {
    id: "shot",
    label: "Shot Speeds",
    icon: "⚡",
    color: "#a78bfa",
    keys: [
      { name: "V1 Speed",              unit: "m/s" },
      { name: "V2 Speed",              unit: "m/s" },
      { name: "V3 Speed",              unit: "m/s" },
      { name: "V4 Speed",              unit: "m/s" },
      { name: "Accel Point",           unit: "mm"  },
      { name: "Deaccel Point",         unit: "mm"  },
      { name: "Intensification Time",  unit: "ms"  },
    ],
  },
  {
    id: "tonnage",
    label: "Tonnage Limits",
    icon: "🗜",
    color: "#34d399",
    keys: [
      { name: "Clamp Tonnage HE LOW",    unit: "T" },
      { name: "Clamp Tonnage HE LOW MN", unit: "T" },
      { name: "Clamp Tonnage OP UP",     unit: "T" },
      { name: "Clamp Tonnage OP LOW",    unit: "T" },
      { name: "Clamp Tonnage HE UP",     unit: "T" },
    ],
  },
  {
    id: "temp",
    label: "Temperature & Cooling",
    icon: "🌡",
    color: "#f472b6",
    keys: [
      { name: "Furnace Metal Temp",  unit: "°C" },
      { name: "Cooling Water MOV",   unit: "L/m" },
      { name: "Cooling Water STA",   unit: "L/m" },
      { name: "Biscuit Thickness",   unit: "mm"  },
    ],
  },
];

// ── Mock data generator ────────────────────────────────────
const MOCK_BASE = {
  "Cycle Time": 42,             "Die Close Core In Time": 3.2,
  "Pouring Time": 6.1,          "Shot FWD Time": 0.8,
  "Curing Time": 12.4,          "Die Open Core Out Time": 2.9,
  "Ejector Time": 1.1,          "Extract Time": 4.5,
  "Spray Time": 5.0,
  "Clamp Force": 8200,          "Clamp Tonnage": 850,
  "Shot Acc Pressure": 145,     "Intensification Acc Pressure": 180,
  "Vacuum Pressure": 320,       "Metal Pressure": 620,
  "Jet Cooling Pressure": 4.2,
  "V1 Speed": 0.32,             "V2 Speed": 2.81,
  "V3 Speed": 4.60,             "V4 Speed": 1.20,
  "Accel Point": 248,           "Deaccel Point": 52,
  "Intensification Time": 38,
  "Clamp Tonnage HE LOW": 780,  "Clamp Tonnage HE LOW MN": 760,
  "Clamp Tonnage OP UP": 900,   "Clamp Tonnage OP LOW": 820,
  "Clamp Tonnage HE UP": 920,
  "Furnace Metal Temp": 672,    "Cooling Water MOV": 12.4,
  "Cooling Water STA": 11.8,    "Biscuit Thickness": 18.2,
};

function jitter(base, pct = 0.03) {
  return parseFloat((base * (1 + (Math.random() - 0.5) * 2 * pct)).toFixed(2));
}

function generateReadings() {
  const out = {};
  for (const [k, v] of Object.entries(MOCK_BASE)) {
    out[k] = { value: jitter(v), unit: "" };
  }
  return out;
}

// ── Tiny sparkline ─────────────────────────────────────────
function Spark({ data, color = "#38bdf8" }) {
  if (!data || data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const w = 64, h = 24;
  const pts = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = h - ((v - min) / range) * h;
    return `${x},${y}`;
  }).join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: "block" }}>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5"
        strokeLinecap="round" strokeLinejoin="round" opacity="0.8" />
    </svg>
  );
}

// ── Status pill ────────────────────────────────────────────
const STATUS_CFG = {
  idle:     { label: "⏳ Waiting for Cycle", cls: "status-idle" },
  running:  { label: "🚀 Cycle Running",      cls: "status-running" },
  complete: { label: "✅ Cycle Complete",      cls: "status-complete" },
};

// ── Value card ─────────────────────────────────────────────
function ValueCard({ name, unit, value, history, accentColor, error }) {
  const hasValue = value !== null && value !== undefined;
  return (
    <div className="vcard" style={{ "--accent": accentColor }}>
      <div className="vcard-name">{name}</div>
      <div className="vcard-bottom">
        <div>
          <span className="vcard-val">{hasValue ? value : "—"}</span>
          {hasValue && <span className="vcard-unit"> {unit}</span>}
        </div>
        <Spark data={history} color={accentColor} />
      </div>
      {error && <div className="vcard-err">⚠ Error</div>}
    </div>
  );
}

// ── Main component ─────────────────────────────────────────
export default function PLCDashboard() {
  const [plcConnected, setPlcConnected]       = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [cycleStatus, setCycleStatus]         = useState("idle");
  const [lastTimestamp, setLastTimestamp]     = useState(null);
  const [readings, setReadings]               = useState({});
  const [cycleHistory, setCycleHistory]       = useState([]);
  const [cycleCount, setCycleCount]           = useState(0);
  const [sparklines, setSparklines]           = useState({});
  const [activeGroup, setActiveGroup]         = useState(null); // null = show all
  const [useMock, setUseMock]                 = useState(false);
  const socketRef = useRef(null);
  const mockTimerRef = useRef(null);

  // Push value into sparkline history (max 20 pts)
  const pushSpark = useCallback((name, value) => {
    setSparklines(prev => {
      const arr = [...(prev[name] || []), value].slice(-20);
      return { ...prev, [name]: arr };
    });
  }, []);

  const applyReadings = useCallback((newReadings, timestamp, cycleTime) => {
    setReadings(newReadings);
    setLastTimestamp(new Date(timestamp));
    setCycleCount(c => c + 1);
    setCycleHistory(prev => [
      { id: Date.now(), timestamp: new Date(timestamp), cycleTime },
      ...prev,
    ].slice(0, 8));
    Object.entries(newReadings).forEach(([k, v]) => {
      if (v?.value !== undefined && v.value !== null) pushSpark(k, v.value);
    });
  }, [pushSpark]);

  // ── Mock simulator ─────────────────────────────────────
  useEffect(() => {
    if (!useMock) return;
    setSocketConnected(true);
    setPlcConnected(true);

    const runCycle = () => {
      setCycleStatus("running");
      setTimeout(() => {
        const raw = generateReadings();
        // attach units from group defs
        const withUnits = {};
        REGISTER_GROUPS.forEach(g => {
          g.keys.forEach(k => {
            withUnits[k.name] = { value: raw[k.name]?.value ?? null, unit: k.unit };
          });
        });
        const ct = withUnits["Cycle Time"]?.value ?? 42;
        setCycleStatus("complete");
        applyReadings(withUnits, Date.now(), ct);
        setTimeout(() => setCycleStatus("idle"), 1500);
      }, 1800);
    };

    runCycle();
    mockTimerRef.current = setInterval(runCycle, 6000);
    return () => clearInterval(mockTimerRef.current);
  }, [useMock, applyReadings]);

  // ── Real Socket.io (uncomment to use) ──────────────────
  // useEffect(() => {
  //   if (useMock) return;
  //   const socket = io(SERVER_URL, { transports: ["websocket"] });
  //   socketRef.current = socket;
  //   socket.on("connect",    () => { setSocketConnected(true); });
  //   socket.on("disconnect", () => { setSocketConnected(false); setPlcConnected(false); });
  //   socket.on("plc_status", ({ connected, error }) => { setPlcConnected(connected); });
  //   socket.on("cycle_event", ({ type }) => { if (type === "start") setCycleStatus("running"); });
  //   socket.on("cycle_complete", ({ timestamp, cycleTime, readings: r }) => {
  //     setCycleStatus("complete");
  //     applyReadings(r, timestamp, cycleTime);
  //     setTimeout(() => setCycleStatus("idle"), 1500);
  //   });
  //   return () => socket.disconnect();
  // }, [useMock, applyReadings]);

  const displayGroups = activeGroup
    ? REGISTER_GROUPS.filter(g => g.id === activeGroup)
    : REGISTER_GROUPS;

  const st = STATUS_CFG[cycleStatus];

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600&family=IBM+Plex+Sans:wght@400;500;600&display=swap');

        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        :root {
          --bg:       #09090f;
          --surface:  #111118;
          --border:   rgba(255,255,255,0.07);
          --text:     #e2e8f0;
          --muted:    #4b5563;
          --mono:     'IBM Plex Mono', monospace;
          --sans:     'IBM Plex Sans', sans-serif;
        }

        body { background: var(--bg); }

        .dash {
          min-height: 100vh;
          background: var(--bg);
          color: var(--text);
          font-family: var(--sans);
          padding: 20px 24px 60px;
          max-width: 1600px;
          margin: 0 auto;
        }

        /* ── scanline texture ── */
        .dash::before {
          content: '';
          position: fixed; inset: 0;
          background: repeating-linear-gradient(
            0deg,
            transparent,
            transparent 2px,
            rgba(0,0,0,0.08) 2px,
            rgba(0,0,0,0.08) 4px
          );
          pointer-events: none;
          z-index: 1000;
        }

        /* ── HEADER ── */
        .header {
          display: flex; align-items: flex-start;
          justify-content: space-between; flex-wrap: wrap; gap: 16px;
          margin-bottom: 24px;
          padding-bottom: 20px;
          border-bottom: 1px solid var(--border);
        }
        .header-title {
          font-family: var(--mono);
          font-size: 22px; font-weight: 600;
          letter-spacing: -0.5px; color: #fff;
          display: flex; align-items: center; gap: 10px;
        }
        .header-title .dot {
          width: 8px; height: 8px; border-radius: 50%;
          background: #22c55e;
          box-shadow: 0 0 8px #22c55e;
          animation: blink 2s ease-in-out infinite;
        }
        @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0.3} }

        .header-sub {
          font-size: 12px; color: var(--muted);
          font-family: var(--mono); margin-top: 4px;
        }

        .badges { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
        .badge {
          font-family: var(--mono); font-size: 11px; font-weight: 600;
          padding: 4px 10px; border-radius: 4px; border: 1px solid;
          letter-spacing: 0.5px;
        }
        .badge-green { border-color: #22c55e; color: #22c55e; background: rgba(34,197,94,0.08); }
        .badge-blue  { border-color: #38bdf8; color: #38bdf8; background: rgba(56,189,248,0.08); }
        .badge-red   { border-color: #ef4444; color: #ef4444; background: rgba(239,68,68,0.08);  }
        .badge-amber { border-color: #fbbf24; color: #fbbf24; background: rgba(251,191,36,0.08); }

        .mock-toggle {
          font-family: var(--mono); font-size: 11px; padding: 4px 10px;
          border-radius: 4px; border: 1px solid var(--border);
          background: var(--surface); color: var(--muted);
          cursor: pointer; transition: all 0.2s;
        }
        .mock-toggle:hover { border-color: #38bdf8; color: #38bdf8; }

        /* ── STATUS BAR ── */
        .status-bar {
          border-radius: 8px; padding: 14px 20px;
          display: flex; align-items: center;
          justify-content: space-between; flex-wrap: wrap; gap: 12px;
          margin-bottom: 20px;
          border: 1px solid;
          font-family: var(--mono);
          transition: all 0.3s;
        }
        .status-idle     { border-color: var(--border); background: var(--surface); }
        .status-running  { border-color: rgba(251,191,36,0.4); background: rgba(251,191,36,0.06); }
        .status-complete { border-color: rgba(34,197,94,0.4);  background: rgba(34,197,94,0.06);  }

        .status-label { font-size: 14px; font-weight: 600; letter-spacing: 0.5px; }
        .status-idle .status-label     { color: #94a3b8; }
        .status-running .status-label  { color: #fbbf24; animation: pulse 1.2s ease-in-out infinite; }
        .status-complete .status-label { color: #22c55e; }

        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.5} }

        .dots { display: flex; gap: 4px; align-items: center; }
        .dot-bounce {
          width: 6px; height: 6px; border-radius: 50%; background: #fbbf24;
          animation: bounce 0.9s ease-in-out infinite;
        }
        @keyframes bounce {
          0%,100% { transform: translateY(0); }
          50%      { transform: translateY(-5px); }
        }

        .cycle-counter { text-align: right; }
        .cycle-counter .lbl { font-size: 10px; color: var(--muted); letter-spacing: 1px; text-transform: uppercase; }
        .cycle-counter .num { font-size: 32px; font-weight: 600; color: #fff; line-height: 1; }

        /* ── INFO CARDS (last cycle + history) ── */
        .info-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px; margin-bottom: 20px;
        }
        @media(max-width: 640px) { .info-grid { grid-template-columns: 1fr; } }

        .info-card {
          background: var(--surface); border: 1px solid var(--border);
          border-radius: 8px; padding: 16px;
        }
        .info-card-title {
          font-family: var(--mono); font-size: 10px; letter-spacing: 1.5px;
          text-transform: uppercase; color: var(--muted); margin-bottom: 10px;
        }
        .info-time { font-size: 20px; font-weight: 600; color: #fff; font-family: var(--mono); }
        .info-date { font-size: 12px; color: var(--muted); margin-top: 2px; }
        .info-ct   { font-family: var(--mono); font-size: 13px; color: #22c55e; margin-top: 8px; }
        .info-none { font-size: 13px; color: var(--muted); }

        .hist-row {
          display: flex; justify-content: space-between; align-items: center;
          padding: 5px 0; border-bottom: 1px solid var(--border);
          font-family: var(--mono); font-size: 12px;
        }
        .hist-row:last-child { border-bottom: none; }
        .hist-idx { color: var(--muted); width: 24px; }
        .hist-time { color: #94a3b8; }
        .hist-ct   { color: #22c55e; }
        .hist-ct.old { color: var(--muted); }

        /* ── GROUP TABS ── */
        .group-tabs {
          display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 20px;
        }
        .tab {
          font-family: var(--mono); font-size: 11px; padding: 5px 12px;
          border-radius: 4px; border: 1px solid var(--border);
          background: transparent; color: var(--muted);
          cursor: pointer; transition: all 0.15s; letter-spacing: 0.3px;
        }
        .tab:hover   { color: #fff; border-color: rgba(255,255,255,0.2); }
        .tab.active  { color: #fff; border-color: currentColor; }

        /* ── GROUP SECTION ── */
        .group-section { margin-bottom: 28px; }
        .group-header {
          display: flex; align-items: center; gap: 8px;
          margin-bottom: 10px;
        }
        .group-icon { font-size: 14px; }
        .group-label {
          font-family: var(--mono); font-size: 11px; font-weight: 600;
          letter-spacing: 1.5px; text-transform: uppercase;
        }
        .group-line {
          flex: 1; height: 1px; background: var(--border);
        }
        .group-count {
          font-family: var(--mono); font-size: 10px; color: var(--muted);
        }

        .cards-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
          gap: 8px;
        }

        /* ── VALUE CARD ── */
        .vcard {
          background: var(--surface);
          border: 1px solid var(--border);
          border-radius: 6px; padding: 12px;
          transition: border-color 0.2s, background 0.2s;
          cursor: default;
          border-left: 2px solid var(--accent);
        }
        .vcard:hover {
          border-color: color-mix(in srgb, var(--accent) 40%, transparent);
          background: color-mix(in srgb, var(--accent) 4%, var(--surface));
        }
        .vcard-name {
          font-size: 10px; color: var(--muted);
          font-family: var(--mono); margin-bottom: 6px;
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
          letter-spacing: 0.2px;
        }
        .vcard-bottom {
          display: flex; align-items: flex-end; justify-content: space-between; gap: 4px;
        }
        .vcard-val {
          font-family: var(--mono); font-size: 22px; font-weight: 600;
          color: #f1f5f9; line-height: 1;
          letter-spacing: -1px;
        }
        .vcard-unit { font-family: var(--mono); font-size: 11px; color: var(--muted); }
        .vcard-err  { font-size: 10px; color: #ef4444; margin-top: 4px; font-family: var(--mono); }

        /* ── FOOTER ── */
        .footer {
          margin-top: 40px; text-align: center;
          font-family: var(--mono); font-size: 11px; color: #1e293b;
          letter-spacing: 0.5px;
        }
      `}</style>

      <div className="dash">
        {/* HEADER */}
        <div className="header">
          <div>
            <div className="header-title">
              <div className="dot" />
              PLC MONITOR
            </div>
            <div className="header-sub">Mitsubishi MC Protocol · Type3E Binary · 1s Polling</div>
          </div>

          <div className="badges">
            <span className={`badge ${socketConnected ? "badge-green" : "badge-red"}`}>
              {socketConnected ? "SERVER ●" : "SERVER ○"}
            </span>
            <span className={`badge ${plcConnected ? "badge-blue" : "badge-red"}`}>
              {plcConnected ? "PLC ●" : "PLC ○"}
            </span>
            <button className="mock-toggle"
              onClick={() => setUseMock(m => !m)}>
              {useMock ? "MOCK MODE" : "LIVE MODE"}
            </button>
          </div>
        </div>

        {/* STATUS BAR */}
        <div className={`status-bar ${st.cls}`}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <span className="status-label">{st.label}</span>
            {cycleStatus === "running" && (
              <div className="dots">
                {[0,1,2].map(i => (
                  <div key={i} className="dot-bounce"
                    style={{ animationDelay: `${i * 0.2}s` }} />
                ))}
              </div>
            )}
          </div>
          <div className="cycle-counter">
            <div className="lbl">Cycles</div>
            <div className="num">{cycleCount}</div>
          </div>
        </div>

        {/* INFO GRID */}
        <div className="info-grid">
          <div className="info-card">
            <div className="info-card-title">Last Cycle</div>
            {lastTimestamp ? (
              <>
                <div className="info-time">{lastTimestamp.toLocaleTimeString()}</div>
                <div className="info-date">{lastTimestamp.toLocaleDateString()}</div>
                <div className="info-ct">
                  CT: {readings["Cycle Time"]?.value ?? "—"} s
                </div>
              </>
            ) : (
              <div className="info-none">No cycle completed yet</div>
            )}
          </div>

          <div className="info-card">
            <div className="info-card-title">Recent History</div>
            {cycleHistory.length === 0 ? (
              <div className="info-none">No history yet</div>
            ) : (
              cycleHistory.map((h, i) => (
                <div key={h.id} className="hist-row">
                  <span className="hist-idx">#{cycleCount - i}</span>
                  <span className="hist-time">{h.timestamp.toLocaleTimeString()}</span>
                  <span className={`hist-ct ${i > 0 ? "old" : ""}`}>{h.cycleTime}s</span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* GROUP TABS */}
        <div className="group-tabs">
          <button className={`tab ${activeGroup === null ? "active" : ""}`}
            style={activeGroup === null ? { borderColor: "#fff" } : {}}
            onClick={() => setActiveGroup(null)}>ALL</button>
          {REGISTER_GROUPS.map(g => (
            <button key={g.id}
              className={`tab ${activeGroup === g.id ? "active" : ""}`}
              style={activeGroup === g.id ? { borderColor: g.color, color: g.color } : {}}
              onClick={() => setActiveGroup(prev => prev === g.id ? null : g.id)}>
              {g.icon} {g.label.toUpperCase()}
            </button>
          ))}
        </div>

        {/* REGISTER GROUPS */}
        {displayGroups.map(group => (
          <div key={group.id} className="group-section">
            <div className="group-header">
              <span className="group-icon">{group.icon}</span>
              <span className="group-label" style={{ color: group.color }}>
                {group.label}
              </span>
              <div className="group-line" />
              <span className="group-count">{group.keys.length} regs</span>
            </div>

            <div className="cards-grid">
              {group.keys.map(({ name, unit }) => {
                const reg = readings[name];
                return (
                  <ValueCard
                    key={name}
                    name={name}
                    unit={unit}
                    value={reg?.value ?? null}
                    history={sparklines[name]}
                    accentColor={group.color}
                    error={reg?.error}
                  />
                );
              })}
            </div>
          </div>
        ))}

        {/* FOOTER */}
        <div className="footer">
          PLC: 192.168.117.202:5002 · SERVER: localhost:3001 · POLL: 1s
        </div>
      </div>
    </>
  );
}