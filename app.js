(() => {
  // DOM elements
  const btnMenu = document.getElementById("btn-menu");
  const btnHome = document.getElementById("btn-home");
  const btnPanLeft = document.getElementById("btn-pan-left");
  const btnPanRight = document.getElementById("btn-pan-right");
  const btnToolPan = document.getElementById("btn-tool-pan");
  const btnToolZoom = document.getElementById("btn-tool-zoom");

  const cursorTimeEl = document.getElementById("cursor-time");
  const cursorTempEl = document.getElementById("cursor-temp");

  const lcdDryPct = document.getElementById("lcd-dry-pct");
  const lcdDryTime = document.getElementById("lcd-dry-time");
  const lcdFcsTime = document.getElementById("lcd-fcs-time");

  const btnPower = document.getElementById("btn-power");
  const btnStart = document.getElementById("btn-start");
  const mainTimerEl = document.getElementById("main-timer");

  const statusTextEl = document.getElementById("status-text");
  const connBadge = document.getElementById("connection-badge");
  const dtrBadge = document.getElementById("dtr-badge");

  const lcdEt = document.getElementById("lcd-et");
  const lcdBt = document.getElementById("lcd-bt");
  const lcdRor = document.getElementById("lcd-ror");

  const eventButtons = Array.from(document.querySelectorAll(".event-btn"));

  // Modal elements
  const modal = document.getElementById("settings-modal");
  const btnCloseModal = document.getElementById("btn-close-modal");
  const connModeSelect = document.getElementById("conn-mode");
  const serialOptions = document.getElementById("serial-options");
  const nativeBtOptions = document.getElementById("native-bt-options");
  const nativeBtDeviceSelect = document.getElementById("native-bt-device");
  const btnScanNativeBt = document.getElementById("btn-scan-native-bt");
  const bleOptions = document.getElementById("ble-options");
  const blePresetSelect = document.getElementById("ble-preset");
  const bleCustomUuids = document.getElementById("ble-custom-uuids");
  const serialBaud = document.getElementById("serial-baud");
  const pollCommand = document.getElementById("poll-command");
  const bleServiceUuid = document.getElementById("ble-service-uuid");
  const bleCharUuid = document.getElementById("ble-char-uuid");
  const sampleInterval = document.getElementById("sample-interval");
  const rorWindowSelect = document.getElementById("ror-window");
  const etIndexInput = document.getElementById("et-index");
  const btIndexInput = document.getElementById("bt-index");
  const btnConnectModal = document.getElementById("btn-connect-modal");
  const btnDisconnectModal = document.getElementById("btn-disconnect-modal");
  const btnExportCsv = document.getElementById("btn-export-csv");
  const btnExportJson = document.getElementById("btn-export-json");
  const inputLoadBg = document.getElementById("input-load-bg");
  const btnClearRoast = document.getElementById("btn-clear-roast");
  const btnSendRead = document.getElementById("btn-send-read");
  const btnSendChan = document.getElementById("btn-send-chan");
  const btnSendChan21 = document.getElementById("btn-send-chan21");
  const btnSendChan1234 = document.getElementById("btn-send-chan1234");
  const btnClearLog = document.getElementById("btn-clear-log");
  const rawLogTitleEl = document.getElementById("raw-log-title");
  const rawPreviewPillEl = document.getElementById("raw-preview-pill");
  const rawLogEl = document.getElementById("raw-log");

  // Brand / Logo elements
  const brandBox = document.getElementById("brand-box");
  const brandLogoEl = document.getElementById("brand-logo");
  const brandNameEl = document.getElementById("brand-name");
  const inputBrandName = document.getElementById("input-brand-name");
  const inputBrandLogo = document.getElementById("input-brand-logo");
  const modalBrandLogoPreview = document.getElementById("modal-brand-logo-preview");
  const btnResetBrand = document.getElementById("btn-reset-brand");

  // App state
  const state = {
    isOn: false,
    isRunning: false,
    startEpochMs: null,
    clockTimer: null,
    elapsedSec: 0,
    chargeTimeSec: null,
    tpMarked: false,
    data: [], // { t, et, bt, ror }
    events: [], // { name, label, t, bt, color }
    bgData: [], // { min, et, bt }
    rawLines: [],
    lastReading: null,
  };

  function fmtTime(sec) {
    if (sec === null || sec === undefined || Number.isNaN(sec)) return "--:--";
    const s = Math.max(0, Math.round(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }

  function fmtMinCursor(minVal) {
    const sign = minVal < 0 ? "-" : "";
    const total = Math.round(Math.abs(minVal) * 60);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${sign}${m}:${String(s).padStart(2, "0")}`;
  }

  function fmtLcd(val) {
    if (val === null || val === undefined || Number.isNaN(val)) return "- - . -";
    return Number(val).toFixed(1);
  }

  // Initialize Chart
  const chart = new RoastChart(document.getElementById("roast-chart"), {
    onHover: (info) => {
      if (!info) {
        cursorTimeEl.textContent = "--:--";
        cursorTempEl.textContent = "---.-°C";
        return;
      }
      cursorTimeEl.textContent = fmtMinCursor(info.min);
      cursorTempEl.textContent = `${info.temp.toFixed(1)}°C`;
    },
  });

  // Initialize TC4 Connection Manager
  const tc4 = new TC4Connection({
    onReading: handleReading,
    onRawLine: (line) => {
      state.rawLines.push(line);
      if (state.rawLines.length > 40) state.rawLines.shift();
      rawLogEl.textContent = state.rawLines.join("\n");
      rawLogEl.scrollTop = rawLogEl.scrollHeight;
      if (rawLogTitleEl) {
        rawLogTitleEl.textContent = `Raw Data Log (TX: ${tc4.txCount || 0} | RX: ${tc4.rxBytes || 0} B)`;
      }
      if (rawPreviewPillEl && line && !line.startsWith("[TX]") && !line.startsWith("[INFO]")) {
        rawPreviewPillEl.textContent = line.length > 42 ? `${line.slice(0, 42)}…` : line;
        rawPreviewPillEl.classList.remove("hidden");
      }
    },
    onStatus: (kind, msg) => {
      statusTextEl.textContent = msg;
      connBadge.className = "badge";
      if (kind === "connected") {
        connBadge.classList.add("badge-connected");
        connBadge.textContent = "เชื่อมต่อ TC4 แล้ว";
        setPowerUi(true);
      } else if (kind === "demo") {
        connBadge.classList.add("badge-demo");
        connBadge.textContent = "โหมดจำลอง";
        setPowerUi(true);
      } else {
        connBadge.classList.add("badge-idle");
        connBadge.textContent = "ยังไม่เชื่อมต่อ";
        setPowerUi(false);
      }
    },
    onError: (err) => {
      console.error(err);
      statusTextEl.textContent = `Error: ${err.message || err}`;
    },
  });

  function setPowerUi(on) {
    state.isOn = on;
    btnPower.textContent = on ? "เปิด" : "ปิด";
    btnPower.classList.toggle("is-on", on);
    btnPower.classList.toggle("is-off", !on);
    btnStart.classList.toggle("ready", on && !state.isRunning);
  }

  function applyConfigFromForm() {
    tc4.updateConfig({
      baudRate: Number(serialBaud.value),
      pollCommand: pollCommand.value,
      sampleIntervalMs: Number(sampleInterval.value),
      etIndex: Number(etIndexInput.value),
      btIndex: Number(btIndexInput.value),
      nativeBtAddress: nativeBtDeviceSelect ? nativeBtDeviceSelect.value : "",
      blePreset: blePresetSelect.value,
      bleServiceUuid: bleServiceUuid.value,
      bleCharUuid: bleCharUuid.value,
    });
  }

  function startRoastClock() {
    if (state.isRunning) return;
    state.isRunning = true;
    state.startEpochMs = Date.now() - state.elapsedSec * 1000;
    btnStart.classList.remove("ready");
    btnStart.classList.add("running");
    btnStart.textContent = "หยุด";
    statusTextEl.textContent = "กำลังบันทึกกราฟ...";

    if (state.clockTimer) clearInterval(state.clockTimer);
    state.clockTimer = setInterval(() => {
      state.elapsedSec = (Date.now() - state.startEpochMs) / 1000;
      const displaySec =
        state.chargeTimeSec !== null ? state.elapsedSec - state.chargeTimeSec : state.elapsedSec;
      mainTimerEl.textContent = fmtTime(displaySec);
      updatePhaseReadouts();
    }, 250);
  }

  function stopRoastClock() {
    state.isRunning = false;
    if (state.clockTimer) {
      clearInterval(state.clockTimer);
      state.clockTimer = null;
    }
    btnStart.classList.remove("running");
    btnStart.classList.toggle("ready", state.isOn);
    btnStart.textContent = "เริ่ม";
  }

  function computeRor(tSec, bt) {
    if (typeof bt !== "number" || state.data.length === 0) return null;
    const windowSec = Number(rorWindowSelect.value) || 15;
    // Find earliest sample within smoothing window
    let ref = null;
    for (let i = state.data.length - 1; i >= 0; i--) {
      const pt = state.data[i];
      if (typeof pt.bt !== "number") continue;
      if (tSec - pt.t >= windowSec) {
        ref = pt;
        break;
      }
      ref = pt;
    }
    if (!ref || tSec - ref.t < 2) return null;
    const ratePerMin = ((bt - ref.bt) / (tSec - ref.t)) * 60;
    return Math.max(-30, Math.min(40, ratePerMin));
  }

  function handleReading({ et, bt }) {
    const prev = state.lastReading || { et: null, bt: null };
    const nextEt = typeof et === "number" && !Number.isNaN(et) ? et : prev.et;
    const nextBt = typeof bt === "number" && !Number.isNaN(bt) ? bt : prev.bt;
    state.lastReading = { et: nextEt, bt: nextBt };

    if (typeof nextEt === "number") lcdEt.textContent = fmtLcd(nextEt);
    if (typeof nextBt === "number") lcdBt.textContent = fmtLcd(nextBt);

    if (!state.isRunning) {
      return;
    }

    et = nextEt;
    bt = nextBt;

    const tSec = state.elapsedSec;
    const prevPt = state.data.length > 0 ? state.data[state.data.length - 1] : null;

    // Gentle EMA smoothing so curves stay clean and don't bounce with sensor noise
    const smoothAlpha = 0.25;
    const smoothEt =
      prevPt && typeof prevPt.et === "number" && typeof et === "number"
        ? prevPt.et + smoothAlpha * (et - prevPt.et)
        : et;
    const smoothBt =
      prevPt && typeof prevPt.bt === "number" && typeof bt === "number"
        ? prevPt.bt + smoothAlpha * (bt - prevPt.bt)
        : bt;

    const rawRor = computeRor(tSec, smoothBt);
    const rorAlpha = 0.18;
    const ror =
      rawRor !== null && prevPt && typeof prevPt.ror === "number"
        ? prevPt.ror + rorAlpha * (rawRor - prevPt.ror)
        : rawRor;

    lcdRor.textContent = ror !== null ? ror.toFixed(1) : "- - . -";

    state.data.push({ t: tSec, et: smoothEt, bt: smoothBt, ror });

    // Auto-detect Turning Point (TP) after CHARGE
    if (state.chargeTimeSec !== null && !state.tpMarked && typeof bt === "number") {
      const sinceCharge = tSec - state.chargeTimeSec;
      if (sinceCharge > 30 && state.data.length > 6) {
        const recent = state.data.slice(-6).filter((p) => p.t >= state.chargeTimeSec);
        if (recent.length >= 6) {
          const prevBt = recent[recent.length - 4].bt;
          const curBt = recent[recent.length - 1].bt;
          if (curBt > prevBt + 0.4) {
            // Find minimum BT since CHARGE
            let minPt = null;
            for (const pt of state.data) {
              if (pt.t < state.chargeTimeSec || typeof pt.bt !== "number") continue;
              if (!minPt || pt.bt < minPt.bt) minPt = pt;
            }
            if (minPt) {
              state.tpMarked = true;
              state.events.push({
                name: "TP",
                label: `TP ${minPt.bt.toFixed(1)}°`,
                t: minPt.t,
                bt: minPt.bt,
                color: "#6b7280",
              });
            }
          }
        }
      }
    }

    syncChart();
  }

  function markEvent(eventName) {
    if (!state.isRunning && state.isOn) {
      startRoastClock();
    }
    if (!state.isRunning) {
      statusTextEl.textContent = "กรุณากด OFF เพื่อเชื่อมต่อ หรือกด START ก่อนบันทึกจุดเหตุการณ์";
      return;
    }

    const tSec = state.elapsedSec;
    const bt = state.lastReading ? state.lastReading.bt : null;

    if (eventName === "CHARGE") {
      state.chargeTimeSec = tSec;
      state.tpMarked = false;
      tc4.notifyDemoEvent("CHARGE");
    }
    if (eventName === "DROP") {
      tc4.notifyDemoEvent("DROP");
    }

    const colors = {
      CHARGE: "#ef4444",
      "DRY END": "#d97706",
      "FC START": "#dc2626",
      "FC END": "#b91c1c",
      "SC START": "#991b1b",
      DROP: "#7f1d1d",
    };

    const labelsTh = {
      CHARGE: "ใส่เมล็ด",
      "DRY END": "จบดราย",
      "FC START": "แครกแรก",
      "FC END": "จบแครกแรก",
      "SC START": "แครกสอง",
      DROP: "ปล่อยกาแฟ",
    };

    // Replace if same event already marked
    state.events = state.events.filter((e) => e.name !== eventName);
    const shortName = labelsTh[eventName] || eventName;
    const shortLabel =
      bt !== null ? `${shortName} ${bt.toFixed(0)}°` : shortName;
    state.events.push({
      name: eventName,
      label: shortLabel,
      t: tSec,
      bt,
      color: colors[eventName] || "#005a8e",
    });

    const btn = eventButtons.find((b) => b.dataset.event === eventName);
    if (btn) btn.classList.add("marked");

    updatePhaseReadouts();
    syncChart();
  }

  function updatePhaseReadouts() {
    const baseT = state.chargeTimeSec !== null ? state.chargeTimeSec : 0;
    const nowT = state.elapsedSec;
    const dryEv = state.events.find((e) => e.name === "DRY END");
    const fcsEv = state.events.find((e) => e.name === "FC START");
    const dropEv = state.events.find((e) => e.name === "DROP");

    const endRef = dropEv ? dropEv.t : nowT;
    const total = Math.max(0, endRef - baseT);

    if (dryEv) {
      const drySec = Math.max(0, dryEv.t - baseT);
      lcdDryTime.textContent = fmtTime(drySec);
      lcdDryPct.textContent = total > 0 ? `${Math.round((drySec / total) * 100)}%` : "---";
    } else {
      lcdDryTime.textContent = "--:--";
      lcdDryPct.textContent = "---";
    }

    if (fcsEv) {
      const fcsSec = Math.max(0, fcsEv.t - baseT);
      lcdFcsTime.textContent = fmtTime(fcsSec);
      const devSec = Math.max(0, endRef - fcsEv.t);
      const dtr = total > 0 ? (devSec / total) * 100 : 0;
      dtrBadge.textContent = `พัฒนา: ${dtr.toFixed(1)}%`;
      dtrBadge.classList.remove("hidden");
    } else {
      lcdFcsTime.textContent = "--:--";
      dtrBadge.classList.add("hidden");
    }
  }

  function syncChart() {
    chart.setState({
      data: state.data,
      events: state.events,
      bgData: state.bgData,
      chargeTimeSec: state.chargeTimeSec,
    });
  }

  function clearRoast() {
    stopRoastClock();
    state.elapsedSec = 0;
    state.chargeTimeSec = null;
    state.tpMarked = false;
    state.data = [];
    state.events = [];
    mainTimerEl.textContent = "00:00";
    lcdDryPct.textContent = "---";
    lcdDryTime.textContent = "--:--";
    lcdFcsTime.textContent = "--:--";
    lcdRor.textContent = "- - . -";
    dtrBadge.classList.add("hidden");
    eventButtons.forEach((b) => b.classList.remove("marked"));
    chart.resetZoom();
    syncChart();
  }

  async function connectSelectedMode() {
    applyConfigFromForm();
    const mode = connModeSelect.value;
    try {
      await tc4.connect(mode);
      modal.classList.add("hidden");
      if (!state.isRunning) startRoastClock();
    } catch (err) {
      statusTextEl.textContent = `เชื่อมต่อไม่สำเร็จ: ${err.message || err}`;
      alert(`ไม่สามารถเชื่อมต่อได้:\n${err.message || err}`);
    }
  }

  // Export CSV / JSON
  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function timestampSlug() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  }

  btnExportCsv.addEventListener("click", () => {
    const baseT = state.chargeTimeSec !== null ? state.chargeTimeSec : 0;
    const rows = ["TimeSec,TimeMin,ET,BT,RoR,Event"];
    for (const pt of state.data) {
      const rel = pt.t - baseT;
      const ev = state.events.find((e) => Math.abs(e.t - pt.t) < 0.6);
      rows.push(
        [
          rel.toFixed(1),
          (rel / 60).toFixed(3),
          pt.et ?? "",
          pt.bt ?? "",
          pt.ror !== null ? pt.ror.toFixed(2) : "",
          ev ? ev.name : "",
        ].join(",")
      );
    }
    downloadFile(`roast_${timestampSlug()}.csv`, rows.join("\n"), "text/csv;charset=utf-8");
  });

  btnExportJson.addEventListener("click", () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      chargeTimeSec: state.chargeTimeSec,
      events: state.events,
      data: state.data,
    };
    downloadFile(`roast_${timestampSlug()}.json`, JSON.stringify(payload, null, 2), "application/json");
  });

  inputLoadBg.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    if (file.name.toLowerCase().endsWith(".json")) {
      const parsed = JSON.parse(text);
      const baseT = parsed.chargeTimeSec !== null && parsed.chargeTimeSec !== undefined ? parsed.chargeTimeSec : 0;
      state.bgData = (parsed.data || []).map((pt) => ({
        min: (pt.t - baseT) / 60,
        et: pt.et,
        bt: pt.bt,
      }));
    } else {
      const lines = text.split(/\r?\n/).slice(1);
      state.bgData = lines
        .map((l) => l.split(","))
        .filter((p) => p.length >= 4)
        .map((p) => ({
          min: parseFloat(p[1]),
          et: parseFloat(p[2]),
          bt: parseFloat(p[3]),
        }))
        .filter((pt) => !Number.isNaN(pt.min));
    }
    statusTextEl.textContent = `โหลดกราฟอ้างอิง "${file.name}" แล้ว`;
    syncChart();
    e.target.value = "";
  });

  // UI Event Wiring
  btnMenu.addEventListener("click", () => modal.classList.remove("hidden"));
  brandBox.addEventListener("click", () => modal.classList.remove("hidden"));
  connBadge.addEventListener("click", () => modal.classList.remove("hidden"));
  btnSendChan.addEventListener("click", () => tc4.sendCommand("CHAN;1200"));
  btnSendChan21.addEventListener("click", () => tc4.sendCommand("CHAN;2100"));
  btnSendChan1234.addEventListener("click", () => tc4.sendCommand("CHAN;1234"));
  btnSendRead.addEventListener("click", () => tc4.sendManualRead());
  btnClearLog.addEventListener("click", () => {
    state.rawLines = [];
    rawLogEl.textContent = "ล้าง Log แล้ว...";
  });
  btnCloseModal.addEventListener("click", () => modal.classList.add("hidden"));
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.add("hidden");
  });

  function updateConnPanels() {
    serialOptions.classList.toggle("hidden", connModeSelect.value !== "serial");
    nativeBtOptions.classList.toggle("hidden", connModeSelect.value !== "native-bt");
    bleOptions.classList.toggle("hidden", connModeSelect.value !== "ble");
    bleCustomUuids.classList.toggle("hidden", blePresetSelect.value !== "custom");
  }
  if (TC4Connection.hasNativeBluetoothClassic()) {
    connModeSelect.value = "native-bt";
  }
  connModeSelect.addEventListener("change", updateConnPanels);
  blePresetSelect.addEventListener("change", updateConnPanels);
  updateConnPanels();

  btnScanNativeBt.addEventListener("click", async () => {
    try {
      const devices = await TC4Connection.listPairedBluetoothDevices();
      nativeBtDeviceSelect.innerHTML = "";
      if (devices.length === 0) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "ไม่พบอุปกรณ์ที่จับคู่ไว้";
        nativeBtDeviceSelect.appendChild(opt);
        return;
      }
      for (const d of devices) {
        const opt = document.createElement("option");
        opt.value = d.address;
        opt.textContent = `${d.name} (${d.address})`;
        nativeBtDeviceSelect.appendChild(opt);
      }
    } catch (err) {
      alert(err.message || String(err));
    }
  });

  btnConnectModal.addEventListener("click", connectSelectedMode);
  btnDisconnectModal.addEventListener("click", async () => {
    await tc4.disconnect();
    stopRoastClock();
    statusTextEl.textContent = "ยังไม่เชื่อมต่อ";
    connBadge.className = "badge badge-idle";
    connBadge.textContent = "ยังไม่เชื่อมต่อ";
    setPowerUi(false);
  });
  btnClearRoast.addEventListener("click", () => {
    clearRoast();
    modal.classList.add("hidden");
  });

  btnPower.addEventListener("click", async () => {
    if (state.isOn) {
      await tc4.disconnect();
      stopRoastClock();
      setPowerUi(false);
      statusTextEl.textContent = "Disconnected";
      connBadge.className = "badge badge-idle";
      connBadge.textContent = "Disconnected";
    } else {
      modal.classList.remove("hidden");
    }
  });

  btnStart.addEventListener("click", () => {
    if (state.isRunning) {
      stopRoastClock();
    } else {
      startRoastClock();
    }
  });

  // Chart toolbar buttons
  btnHome.addEventListener("click", () => {
    chart.resetZoom();
  });
  btnPanLeft.addEventListener("click", () => chart.panBy(-1));
  btnPanRight.addEventListener("click", () => chart.panBy(1));
  btnToolPan.addEventListener("click", () => {
    const active = !btnToolPan.classList.contains("active");
    btnToolPan.classList.toggle("active", active);
    btnToolZoom.classList.remove("active");
    chart.setTool(active ? "pan" : "none");
  });
  btnToolZoom.addEventListener("click", () => {
    const active = !btnToolZoom.classList.contains("active");
    btnToolZoom.classList.toggle("active", active);
    btnToolPan.classList.remove("active");
    chart.setTool(active ? "zoom" : "none");
  });

  // Bottom event buttons
  eventButtons.forEach((btn) => {
    btn.addEventListener("click", () => markEvent(btn.dataset.event));
  });

  // Keyboard shortcuts (1..6 for roast events)
  const shortcutMap = {
    "1": "CHARGE",
    "2": "DRY END",
    "3": "FC START",
    "4": "FC END",
    "5": "SC START",
    "6": "DROP",
  };
  window.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    if (shortcutMap[e.key]) {
      markEvent(shortcutMap[e.key]);
    }
  });

  // Brand name & custom logo persistence (localStorage)
  const BRAND_NAME_KEY = "tc4_brand_name";
  const BRAND_LOGO_KEY = "tc4_brand_logo";

  function applyBrand(name, logoDataUrl) {
    const finalName = (name && name.trim()) || "TC4 Roast";
    const finalLogo = logoDataUrl || "icon.svg";
    brandNameEl.textContent = finalName;
    document.title = `${finalName} — Coffee Roasting Logger`;
    brandLogoEl.src = finalLogo;
    modalBrandLogoPreview.src = finalLogo;
    inputBrandName.value = finalName === "TC4 Roast" ? "" : finalName;
  }

  applyBrand(localStorage.getItem(BRAND_NAME_KEY), localStorage.getItem(BRAND_LOGO_KEY));

  inputBrandName.addEventListener("input", () => {
    const val = inputBrandName.value.trim();
    if (val) {
      localStorage.setItem(BRAND_NAME_KEY, val);
    } else {
      localStorage.removeItem(BRAND_NAME_KEY);
    }
    brandNameEl.textContent = val || "TC4 Roast";
    document.title = `${val || "TC4 Roast"} — Coffee Roasting Logger`;
  });

  inputBrandLogo.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      try {
        localStorage.setItem(BRAND_LOGO_KEY, dataUrl);
      } catch (_) {}
      brandLogoEl.src = dataUrl;
      modalBrandLogoPreview.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  });

  btnResetBrand.addEventListener("click", () => {
    localStorage.removeItem(BRAND_NAME_KEY);
    localStorage.removeItem(BRAND_LOGO_KEY);
    applyBrand("", "");
  });

  // Keep TX/RX counter fresh even while polling quietly
  setInterval(() => {
    if (rawLogTitleEl && tc4.connected) {
      rawLogTitleEl.textContent = `Raw Data Log (TX: ${tc4.txCount || 0} | RX: ${tc4.rxBytes || 0} B)`;
    }
  }, 1000);

  // Initial draw
  syncChart();

  // Register Service Worker for installable PWA (desktop & mobile)
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }
})();
