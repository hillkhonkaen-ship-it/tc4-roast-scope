/**
 * TC4 Bluetooth (BLE), Bluetooth Classic/USB Serial, and Demo Simulator
 * Supports standard Artisan TC4 protocol ("READ" -> "ambient,ET,BT[,ch3,ch4]")
 * and passive CSV streaming.
 */

const BLE_PRESETS = {
  hm10: {
    service: "0000ffe0-0000-1000-8000-00805f9b34fb",
    char: "0000ffe1-0000-1000-8000-00805f9b34fb",
  },
  nus: {
    service: "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
    tx: "6e400002-b5a3-f393-e0a9-e50e24dcca9e",
    rx: "6e400003-b5a3-f393-e0a9-e50e24dcca9e",
  },
};

class TC4Connection {
  constructor({ onReading, onRawLine, onStatus, onError }) {
    this.onReading = onReading;
    this.onRawLine = onRawLine;
    this.onStatus = onStatus;
    this.onError = onError;

    this.mode = null;
    this.connected = false;
    this.pollTimer = null;
    this.flushTimer = null;
    this.noDataTimer = null;
    this.receivedAnyData = false;
    this.lineBuffer = "";
    this.txCount = 0;
    this.rxBytes = 0;

    // Serial
    this.port = null;
    this.reader = null;
    this.writer = null;
    this.serialAbort = false;

    // BLE
    this.bleDevice = null;
    this.bleWriteChar = null;
    this.bleNotifyChar = null;

    // Native Android Bluetooth Classic (Capacitor plugin)
    this.nativeBtListeners = [];

    // Config (default: COM Port Serial 9600, TC4 standard: Ambient,ET,BT -> ET=1, BT=2)
    this.config = {
      baudRate: 9600,
      pollCommand: "READ",
      sampleIntervalMs: 1000,
      etIndex: 1,
      btIndex: 2,
      nativeBtAddress: "",
      blePreset: "hm10",
      bleServiceUuid: BLE_PRESETS.hm10.service,
      bleCharUuid: BLE_PRESETS.hm10.char,
    };

    // Demo state
    this.demoSec = 0;
    this.demoChargeSec = null;
    this.demoDropSec = null;
  }

  updateConfig(cfg) {
    Object.assign(this.config, cfg);
  }

  static hasNativeBluetoothClassic() {
    return Boolean(
      window.Capacitor &&
        window.Capacitor.Plugins &&
        window.Capacitor.Plugins.BluetoothClassic
    );
  }

  static async listPairedBluetoothDevices() {
    if (!TC4Connection.hasNativeBluetoothClassic()) {
      throw new Error("ฟีเจอร์นี้ใช้ได้เมื่อติดตั้งเป็นแอป Android APK เท่านั้น");
    }
    const res = await window.Capacitor.Plugins.BluetoothClassic.listPairedDevices();
    return res && Array.isArray(res.devices) ? res.devices : [];
  }

  async connect(mode) {
    await this.disconnect();
    this.mode = mode;
    this.lineBuffer = "";

    if (mode === "native-bt") {
      if (!TC4Connection.hasNativeBluetoothClassic()) {
        throw new Error(
          "โหมดนี้ใช้ได้ในแอป Android APK เท่านั้น (บนคอมพิวเตอร์ให้เลือก COM Port / Serial)"
        );
      }
      const addr = (this.config.nativeBtAddress || "").trim();
      if (!addr) {
        throw new Error("กรุณากด 'ค้นหาอุปกรณ์ที่จับคู่ไว้' แล้วเลือก HC-05 / HC-06 ก่อนเชื่อมต่อ");
      }
      const plugin = window.Capacitor.Plugins.BluetoothClassic;
      const l1 = await plugin.addListener("data", (ev) => {
        if (ev && ev.data) this._handleChunk(ev.data);
      });
      const l2 = await plugin.addListener("disconnected", () => {
        if (this.connected && this.mode === "native-bt") {
          this.connected = false;
          this._stopPolling();
          this.onStatus("idle", "Bluetooth Classic ถูกตัดการเชื่อมต่อ");
        }
      });
      this.nativeBtListeners = [l1, l2];

      const res = await plugin.connect({ address: addr });
      this.connected = true;
      this.receivedAnyData = false;
      this.txCount = 0;
      this.rxBytes = 0;
      const name = (res && res.name) || addr;
      this.onStatus("connected", `เชื่อมต่อ BT Classic (${name}) — กำลังรอข้อมูล...`);
      this.onRawLine(`[INFO] เชื่อมต่อ ${name} (${addr}) สำเร็จ`);

      if (this.config.pollCommand === "READ") {
        // Space out CHAN;1200 -> UNITS;C -> READ so HC-05/HC-06 RFCOMM never merges commands
        setTimeout(async () => {
          if (!this.connected || this.mode !== "native-bt") return;
          await plugin.write({ data: "CHAN;1200\n" }).catch((err) => this.onError(err));
          this.txCount += 1;
          this.onRawLine("[TX] CHAN;1200\\n (เปิดช่อง ET/BT)");
          setTimeout(async () => {
            if (!this.connected || this.mode !== "native-bt") return;
            await plugin.write({ data: "UNITS;C\n" }).catch((err) => this.onError(err));
            this.txCount += 1;
            this.onRawLine("[TX] UNITS;C\\n");
            setTimeout(() => {
              if (this.connected && this.mode === "native-bt") {
                this._startPolling(() => {
                  this.txCount += 1;
                  return plugin.write({ data: "READ\n" }).catch((err) => this.onError(err));
                });
              }
            }, 350);
          }, 350);
        }, 1200);
      }
      this._armNoDataHint();
      return;
    }

    if (mode === "demo") {
      this.connected = true;
      this.demoSec = 0;
      this.demoChargeSec = null;
      this.demoDropSec = null;
      this.onStatus("demo", "Demo Simulator running — กำลังจำลองค่าจาก TC4");
      this._startDemoLoop();
      return;
    }

    if (mode === "serial") {
      if (!("serial" in navigator)) {
        throw new Error(
          "เบราว์เซอร์นี้ไม่รองรับ Web Serial API กรุณาใช้ Google Chrome หรือ Microsoft Edge บนคอมพิวเตอร์"
        );
      }
      this.port = await navigator.serial.requestPort();
      await this.port.open({ baudRate: Number(this.config.baudRate) || 115200 });
      try {
        // Assert DTR/RTS (required by some Arduino/USB-serial TC4 boards)
        await this.port.setSignals({ dataTerminalReady: true, requestToSend: true });
      } catch (_) {}

      this.serialAbort = false;
      this.connected = true;
      this.receivedAnyData = false;
      this.txCount = 0;
      this.rxBytes = 0;
      this.onStatus("connected", `Serial connected (${this.config.baudRate} baud) — กำลังรอข้อมูล...`);
      this.onRawLine(`[INFO] เปิด COM Port สำเร็จ (${this.config.baudRate} baud)`);

      this._startSerialReadLoop();
      if (this.config.pollCommand === "READ") {
        // Initialize standard TC4 channels (CHAN;1200) and units (UNITS;C) before polling READ
        setTimeout(async () => {
          if (!this.connected || this.mode !== "serial") return;
          await this._sendSerial("CHAN;1200\n", false);
          this.onRawLine("[TX] CHAN;1200\\n (เปิดช่อง ET/BT)");
          setTimeout(async () => {
            if (!this.connected || this.mode !== "serial") return;
            await this._sendSerial("UNITS;C\n", false);
            this.onRawLine("[TX] UNITS;C\\n");
            setTimeout(() => {
              if (this.connected && this.mode === "serial") {
                this._startPolling(() => this._sendSerial("READ\n", true));
              }
            }, 300);
          }, 300);
        }, 1200);
      }
      this._armNoDataHint();
      return;
    }

    if (mode === "ble") {
      if (!("bluetooth" in navigator)) {
        throw new Error(
          "เบราว์เซอร์นี้ไม่รองรับ Web Bluetooth API กรุณาใช้ Google Chrome หรือ Microsoft Edge (และเปิดผ่าน localhost หรือ https://)"
        );
      }

      const preset = this.config.blePreset;
      let serviceUuid = BLE_PRESETS.hm10.service;
      let notifyUuid = BLE_PRESETS.hm10.char;
      let writeUuid = BLE_PRESETS.hm10.char;

      if (preset === "nus") {
        serviceUuid = BLE_PRESETS.nus.service;
        notifyUuid = BLE_PRESETS.nus.rx;
        writeUuid = BLE_PRESETS.nus.tx;
      } else if (preset === "custom") {
        serviceUuid = this.config.bleServiceUuid.trim().toLowerCase();
        notifyUuid = this.config.bleCharUuid.trim().toLowerCase();
        writeUuid = notifyUuid;
      }

      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: [serviceUuid],
      });

      this.bleDevice = device;
      device.addEventListener("gattserverdisconnected", () => {
        if (this.connected && this.mode === "ble") {
          this.connected = false;
          this._stopPolling();
          this.onStatus("idle", "Bluetooth ถูกตัดการเชื่อมต่อ");
        }
      });

      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(serviceUuid);

      this.bleNotifyChar = await service.getCharacteristic(notifyUuid);
      this.bleWriteChar =
        writeUuid === notifyUuid
          ? this.bleNotifyChar
          : await service.getCharacteristic(writeUuid);

      await this.bleNotifyChar.startNotifications();
      this.bleNotifyChar.addEventListener("characteristicvaluechanged", (e) => {
        const decoder = new TextDecoder();
        const chunk = decoder.decode(e.target.value);
        this._handleChunk(chunk);
      });

      this.connected = true;
      const name = device.name || "TC4 BLE";
      this.onStatus("connected", `BLE connected (${name}) — recording...`);

      if (this.config.pollCommand === "READ") {
        this._startPolling(() => this._sendBle("READ\n"));
      }
    }
  }

  async disconnect() {
    this._stopPolling();
    this.connected = false;
    this.serialAbort = true;

    if (this.reader) {
      try {
        await this.reader.cancel();
      } catch (_) {}
      try {
        this.reader.releaseLock();
      } catch (_) {}
      this.reader = null;
    }

    if (this.writer) {
      try {
        this.writer.releaseLock();
      } catch (_) {}
      this.writer = null;
    }

    if (this.port) {
      try {
        await this.port.close();
      } catch (_) {}
      this.port = null;
    }

    if (this.bleDevice && this.bleDevice.gatt && this.bleDevice.gatt.connected) {
      try {
        this.bleDevice.gatt.disconnect();
      } catch (_) {}
    }
    if (this.nativeBtListeners.length > 0) {
      for (const l of this.nativeBtListeners) {
        try {
          if (l && l.remove) await l.remove();
        } catch (_) {}
      }
      this.nativeBtListeners = [];
    }
    if (TC4Connection.hasNativeBluetoothClassic() && this.mode === "native-bt") {
      try {
        await window.Capacitor.Plugins.BluetoothClassic.disconnect();
      } catch (_) {}
    }

    this.bleDevice = null;
    this.bleNotifyChar = null;
    this.bleWriteChar = null;
  }

  notifyDemoEvent(name) {
    if (this.mode !== "demo") return;
    if (name === "CHARGE") this.demoChargeSec = this.demoSec;
    if (name === "DROP") this.demoDropSec = this.demoSec;
  }

  _startPolling(fn) {
    this._stopPolling();
    const ms = Number(this.config.sampleIntervalMs) || 1000;
    fn();
    this.pollTimer = setInterval(fn, ms);
  }

  _stopPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.noDataTimer) {
      clearTimeout(this.noDataTimer);
      this.noDataTimer = null;
    }
  }

  _armNoDataHint() {
    if (this.noDataTimer) clearTimeout(this.noDataTimer);
    this.noDataTimer = setTimeout(() => {
      if (this.connected && !this.receivedAnyData && this.mode !== "demo") {
        this.onStatus(
          "connected",
          "เชื่อมต่อแล้วแต่ยังไม่มีข้อมูลเข้า — ลองกดปุ่ม 'ส่ง READ' หรือเปลี่ยน Baud Rate (9600 / 115200) ใน +"
        );
      }
    }, 3500);
  }

  async sendManualRead() {
    await this.sendCommand("READ");
  }

  async sendCommand(cmd) {
    if (!this.connected) {
      this.onRawLine("[WARN] ยังไม่ได้เชื่อมต่ออุปกรณ์");
      return;
    }
    const payload = `${cmd}\n`;
    if (this.mode === "serial") {
      await this._sendSerial(payload, false);
    } else if (this.mode === "ble") {
      await this._sendBle(payload);
    } else if (this.mode === "native-bt" && TC4Connection.hasNativeBluetoothClassic()) {
      await window.Capacitor.Plugins.BluetoothClassic.write({ data: payload });
    }
    this.onRawLine(`[TX] ${cmd}\\n`);
  }

  async _startSerialReadLoop() {
    const decoder = new TextDecoder();
    while (this.port && this.port.readable && !this.serialAbort) {
      try {
        this.reader = this.port.readable.getReader();
        while (true) {
          const { value, done } = await this.reader.read();
          if (done || this.serialAbort) break;
          if (value) this._handleChunk(decoder.decode(value, { stream: true }));
        }
      } catch (err) {
        if (!this.serialAbort) this.onError(err);
      } finally {
        if (this.reader) {
          try {
            this.reader.releaseLock();
          } catch (_) {}
          this.reader = null;
        }
      }
    }
  }

  async _sendSerial(text, silentLog) {
    if (!this.port || !this.port.writable) return;
    try {
      const encoder = new TextEncoder();
      const writer = this.port.writable.getWriter();
      await writer.write(encoder.encode(text));
      writer.releaseLock();
      this.txCount += 1;
      if (!silentLog) return;
      if (this.txCount <= 3) {
        this.onRawLine(`[TX] ${text.trim()}\\n (#${this.txCount})`);
      }
    } catch (err) {
      this.onError(err);
      this.onRawLine(`[ERR TX] ${err.message || err}`);
    }
  }

  async _sendBle(text) {
    if (!this.bleWriteChar) return;
    try {
      const encoder = new TextEncoder();
      await this.bleWriteChar.writeValue(encoder.encode(text));
    } catch (_) {
      // Some modules only support writeWithoutResponse
      try {
        const encoder = new TextEncoder();
        if (this.bleWriteChar.writeValueWithoutResponse) {
          await this.bleWriteChar.writeValueWithoutResponse(encoder.encode(text));
        }
      } catch (err) {
        this.onError(err);
      }
    }
  }

  _handleChunk(chunk) {
    this.rxBytes += chunk.length;
    this.lineBuffer += chunk;
    const lines = this.lineBuffer.split(/\r\n|\n|\r/);
    this.lineBuffer = lines.pop() || "";

    for (const raw of lines) {
      this._processLine(raw);
    }

    // Flush devices that send values without trailing newline after 350ms idle
    if (this.flushTimer) clearTimeout(this.flushTimer);
    if (this.lineBuffer.trim().length > 0) {
      this.flushTimer = setTimeout(() => {
        const leftover = this.lineBuffer.trim();
        this.lineBuffer = "";
        if (leftover) this._processLine(leftover);
      }, 350);
    }
  }

  _processLine(raw) {
    const line = raw.trim();
    if (!line) return;
    this.receivedAnyData = true;
    const parsed = this.parseLine(line);
    if (parsed) {
      this.onRawLine(
        `${line}  →  ET=${parsed.et ?? "-"} BT=${parsed.bt ?? "-"}`
      );
      this.onReading(parsed);
    } else {
      this.onRawLine(`${line}  (อ่านค่าไม่ได้)`);
    }
  }

  parseLine(line) {
    // Ignore obvious header/comment lines
    if (line.startsWith("#") || /^ambient\b/i.test(line)) return null;

    // 1. Labeled format: "ET:205.3 BT:180.4", "ET=205.3,BT=180.4", "T1:205.3 T2:180.4", "TC1:205.3 TC2:180.4"
    const etMatch = line.match(/(?:ET|ENV|TC1|T1|CH1|BT1)\s*[:=]\s*(-?\d+(?:\.\d+)?)/i);
    const btMatch = line.match(/(?:BT|BEAN|TC2|T2|CH2|BT2)\s*[:=]\s*(-?\d+(?:\.\d+)?)/i);
    if (etMatch && btMatch) {
      return {
        et: parseFloat(etMatch[1]),
        bt: parseFloat(btMatch[1]),
      };
    }

    // 2. Numeric tokens separated by comma, semicolon, tab, or spaces
    //    Also handles trailing units like "205.3C 180.4C" or mixed "ET:205.3, 180.4"
    const cleaned = line
      .replace(/\b(?:TC|CH|T)\d+\s*[:=]/gi, " ")
      .replace(/\b(?:ET|ENV|BT|BEAN)\s*[:=]/gi, " ");
    const matches = cleaned.match(/-?\d+(?:\.\d+)?/g);
    if (matches && matches.length >= 2) {
      const nums = matches.map((m) => Number(m)).filter((n) => !Number.isNaN(n));
      if (nums.length >= 2) {
        const etIdx = Number(this.config.etIndex);
        const btIdx = Number(this.config.btIndex);

        if (nums.length === 2 && (etIdx >= 2 || btIdx >= 2)) {
          return { et: nums[0], bt: nums[1] };
        }

        const et = etIdx >= 0 && etIdx < nums.length ? nums[etIdx] : null;
        const bt = btIdx >= 0 && btIdx < nums.length ? nums[btIdx] : null;
        if (et !== null || bt !== null) return { et, bt };
      }
    }

    // 3. Single labeled value per line (e.g. "ET:205.3" on line 1, "BT:180.4" on line 2)
    if (etMatch || btMatch) {
      return {
        et: etMatch ? parseFloat(etMatch[1]) : null,
        bt: btMatch ? parseFloat(btMatch[1]) : null,
      };
    }

    return null;
  }

  _startDemoLoop() {
    this._stopPolling();
    const intervalMs = Number(this.config.sampleIntervalMs) || 1000;
    const dtSec = intervalMs / 1000;

    const tick = () => {
      if (!this.connected || this.mode !== "demo") return;
      this.demoSec += dtSec;

      const t = this.demoChargeSec !== null ? this.demoSec - this.demoChargeSec : -1;
      let et = 205 + Math.sin(this.demoSec * 0.08) * 1.2 + (Math.random() - 0.5) * 0.6;
      let bt = 198 + Math.sin(this.demoSec * 0.06) * 0.9 + (Math.random() - 0.5) * 0.5;

      if (t >= 0) {
        if (this.demoDropSec !== null) {
          const dropT = this.demoSec - this.demoDropSec;
          et = 232 * Math.exp(-dropT / 200) + 28;
          bt = 212 * Math.exp(-dropT / 150) + 28;
        } else {
          // Realistic roast curve: sharp drop -> TP (~80s) -> steady rise -> FC (~500s)
          const min = t / 60;
          const dropDip = 102 * Math.exp(-t / 32);
          const climb = 100 + 13.8 * min - 0.34 * min * min;
          bt = Math.min(230, Math.max(70, climb - (100 - 198) * Math.exp(-t / 14) - dropDip * 0.45));
          // Refine smooth realistic shape
          if (t < 85) {
            const p = t / 85;
            bt = 198 - 108 * Math.sin(Math.pow(p, 0.55) * (Math.PI / 2)) + 1.5 * p;
          } else {
            const m = (t - 85) / 60;
            bt = 91.5 + 17.5 * m - 0.48 * m * m;
          }
          et = bt + 34 - Math.min(18, t / 30) + Math.sin(t * 0.05) * 1.2;
          et = Math.max(bt + 10, et);
        }
        et += (Math.random() - 0.5) * 0.5;
        bt += (Math.random() - 0.5) * 0.4;
      }

      const raw = `28.5,${et.toFixed(1)},${bt.toFixed(1)}`;
      this.onRawLine(`[DEMO] ${raw}`);
      this.onReading({ et: Number(et.toFixed(1)), bt: Number(bt.toFixed(1)) });
    };

    tick();
    this.pollTimer = setInterval(tick, intervalMs);
  }
}

window.TC4Connection = TC4Connection;
window.BLE_PRESETS = BLE_PRESETS;
