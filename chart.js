/**
 * Artisan Roast-Phase Style Dual-Axis Coffee Roasting Chart (Canvas 2D)
 * - Left Y-axis: Temperature (0..300 °C) with colored roast phase zones:
 *     0..100°C   alternating soft green / white bands
 *     100..150°C soft yellow (Drying)
 *     150..212°C soft warm brown-rose (Maillard)
 *     212..230°C soft light red (Development)
 * - Right Y-axis: ΔBT / RoR (0..16 °C/min)
 * - X-axis: Time (0..18 min, auto-expands)
 * - Top Phase Summary Bars (Drying / Maillard / Development) with time, %, avg RoR
 * - Vertical dashed phase dividers & round dots on ET / BT curves at each event
 */

class RoastChart {
  constructor(canvas, { onHover }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onHover = onHover;

    // Default viewport matching Artisan Phase Scope screenshot
    this.defaultXMin = -0.5;
    this.defaultXMax = 18;
    this.defaultYMin = 0;
    this.defaultYMax = 300;
    this.rorMin = 0;
    this.rorMax = 16;

    this.xMin = this.defaultXMin;
    this.xMax = this.defaultXMax;
    this.yMin = this.defaultYMin;
    this.yMax = this.defaultYMax;

    // Margins (extra top space for phase summary strip)
    this.pad = { top: 26, right: 42, bottom: 28, left: 42 };

    // Interaction state
    this.tool = "none"; // "none" | "pan" | "zoom"
    this.hoverX = null;
    this.hoverY = null;
    this.isDragging = false;
    this.dragStart = null;
    this.dragCurrent = null;
    this.panStartRange = null;

    // Data reference
    this.data = [];
    this.events = [];
    this.bgData = [];
    this.chargeTimeSec = null;

    this._bindEvents();
    this.resize();
  }

  setState({ data, events, bgData, chargeTimeSec }) {
    this.data = data || [];
    this.events = events || [];
    this.bgData = bgData || [];
    this.chargeTimeSec = chargeTimeSec;

    const last = this.data[this.data.length - 1];
    if (last) {
      const tMin = this._toDisplayMin(last.t);
      if (tMin > this.xMax - 0.5 && this.xMax >= this.defaultXMax - 0.01) {
        this.xMax = Math.ceil(tMin + 2);
      }
    }
    this.render();
  }

  setTool(tool) {
    this.tool = tool;
    if (tool === "pan") {
      this.canvas.style.cursor = "grab";
    } else if (tool === "zoom") {
      this.canvas.style.cursor = "zoom-in";
    } else {
      this.canvas.style.cursor = "crosshair";
    }
  }

  resetZoom() {
    this.xMin = this.defaultXMin;
    this.xMax = this.defaultXMax;
    this.yMin = this.defaultYMin;
    this.yMax = this.defaultYMax;
    const last = this.data[this.data.length - 1];
    if (last) {
      const tMin = this._toDisplayMin(last.t);
      if (tMin > this.xMax - 0.5) {
        this.xMax = Math.ceil(tMin + 2);
      }
    }
    this.render();
  }

  panBy(deltaMin) {
    this.xMin += deltaMin;
    this.xMax += deltaMin;
    this.render();
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.width = Math.max(200, Math.floor(rect.width));
    this.height = Math.max(150, Math.floor(rect.height));
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.render();
  }

  _toDisplayMin(tSec) {
    if (this.chargeTimeSec !== null) {
      return (tSec - this.chargeTimeSec) / 60;
    }
    return tSec / 60;
  }

  _plotBox() {
    return {
      x: this.pad.left,
      y: this.pad.top,
      w: this.width - this.pad.left - this.pad.right,
      h: this.height - this.pad.top - this.pad.bottom,
    };
  }

  _xToPx(min, box) {
    return box.x + ((min - this.xMin) / (this.xMax - this.xMin)) * box.w;
  }

  _pxToX(px, box) {
    return this.xMin + ((px - box.x) / box.w) * (this.xMax - this.xMin);
  }

  _yToPx(temp, box) {
    return box.y + box.h - ((temp - this.yMin) / (this.yMax - this.yMin)) * box.h;
  }

  _pxToY(py, box) {
    return this.yMin + ((box.y + box.h - py) / box.h) * (this.yMax - this.yMin);
  }

  _rorToPx(ror, box) {
    return box.y + box.h - ((ror - this.rorMin) / (this.rorMax - this.rorMin)) * box.h;
  }

  _bindEvents() {
    window.addEventListener("resize", () => this.resize());

    this.canvas.addEventListener("mousemove", (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const box = this._plotBox();

      if (this.isDragging && this.tool === "pan" && this.panStartRange) {
        const dxMin = ((px - this.dragStart.x) / box.w) * (this.panStartRange.xMax - this.panStartRange.xMin);
        const dyTemp = ((py - this.dragStart.y) / box.h) * (this.panStartRange.yMax - this.panStartRange.yMin);
        this.xMin = this.panStartRange.xMin - dxMin;
        this.xMax = this.panStartRange.xMax - dxMin;
        this.yMin = Math.max(-20, this.panStartRange.yMin + dyTemp);
        this.yMax = Math.min(350, this.panStartRange.yMax + dyTemp);
        this.render();
        return;
      }

      if (this.isDragging && this.tool === "zoom") {
        this.dragCurrent = { x: px, y: py };
        this.render();
        return;
      }

      if (px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h) {
        this.hoverX = px;
        this.hoverY = py;
        const min = this._pxToX(px, box);
        const temp = this._pxToY(py, box);
        this.onHover && this.onHover({ min, temp });
      } else {
        this.hoverX = null;
        this.hoverY = null;
        this.onHover && this.onHover(null);
      }
      this.render();
    });

    this.canvas.addEventListener("mouseleave", () => {
      this.hoverX = null;
      this.hoverY = null;
      this.isDragging = false;
      this.dragCurrent = null;
      this.onHover && this.onHover(null);
      this.render();
    });

    this.canvas.addEventListener("mousedown", (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      this.isDragging = true;
      this.dragStart = { x: px, y: py };
      this.dragCurrent = { x: px, y: py };
      this.panStartRange = {
        xMin: this.xMin,
        xMax: this.xMax,
        yMin: this.yMin,
        yMax: this.yMax,
      };
      if (this.tool === "pan") this.canvas.style.cursor = "grabbing";
    });

    window.addEventListener("mouseup", () => {
      if (!this.isDragging) return;
      if (this.tool === "zoom" && this.dragStart && this.dragCurrent) {
        const box = this._plotBox();
        const x1 = Math.min(this.dragStart.x, this.dragCurrent.x);
        const x2 = Math.max(this.dragStart.x, this.dragCurrent.x);
        const y1 = Math.min(this.dragStart.y, this.dragCurrent.y);
        const y2 = Math.max(this.dragStart.y, this.dragCurrent.y);
        if (x2 - x1 > 12 && y2 - y1 > 12) {
          this.xMin = this._pxToX(x1, box);
          this.xMax = this._pxToX(x2, box);
          this.yMax = this._pxToY(y1, box);
          this.yMin = this._pxToY(y2, box);
        }
      }
      this.isDragging = false;
      this.dragCurrent = null;
      if (this.tool === "pan") this.canvas.style.cursor = "grab";
      this.render();
    });
  }

  _findEvent(name) {
    return this.events.find((e) => e.name === name) || null;
  }

  _nearestSample(tSec) {
    if (!this.data.length) return null;
    let best = null;
    let bestDiff = Infinity;
    for (const pt of this.data) {
      const d = Math.abs(pt.t - tSec);
      if (d < bestDiff) {
        bestDiff = d;
        best = pt;
      }
    }
    return best;
  }

  _drawPhaseBands(box) {
    const ctx = this.ctx;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(box.x, box.y, box.w, box.h);

    // Clean, subtle light-gray gridlines on pure white background
    ctx.strokeStyle = "#f1f5f9";
    ctx.lineWidth = 1;
    const yStep = this.yMax - this.yMin <= 120 ? 25 : 50;
    const firstY = Math.ceil(this.yMin / yStep) * yStep;
    for (let v = firstY; v <= this.yMax; v += yStep) {
      const py = this._yToPx(v, box);
      ctx.beginPath();
      ctx.moveTo(box.x, py);
      ctx.lineTo(box.x + box.w, py);
      ctx.stroke();
    }

    const span = this.xMax - this.xMin;
    const xStep = span <= 4 ? 0.5 : span <= 22 ? 2 : 4;
    const firstX = Math.ceil(this.xMin / xStep) * xStep;
    for (let m = firstX; m <= this.xMax; m += xStep) {
      if (m < -0.01) continue;
      const px = this._xToPx(m, box);
      ctx.beginPath();
      ctx.moveTo(px, box.y);
      ctx.lineTo(px, box.y + box.h);
      ctx.stroke();
    }
  }

  _drawPhaseSummaryStrip(box) {
    const ctx = this.ctx;
    const charge = this._findEvent("CHARGE");
    const dry = this._findEvent("DRY END");
    const fcs = this._findEvent("FC START");
    const drop = this._findEvent("DROP");

    const baseT = this.chargeTimeSec !== null ? this.chargeTimeSec : 0;
    const lastT = this.data.length ? this.data[this.data.length - 1].t : 0;
    const endT = drop ? drop.t : lastT;
    const total = Math.max(0, endT - baseT);

    const drawBar = (t1, t2, bg, fg, isInsideLine) => {
      if (t1 === null || t2 === null || t2 <= t1) return;
      const x1 = Math.max(box.x, this._xToPx(this._toDisplayMin(t1), box));
      const x2 = Math.min(box.x + box.w, this._xToPx(this._toDisplayMin(t2), box));
      if (x2 - x1 < 4) return;

      // Top summary bar above plot
      const barH = 16;
      const barY = box.y - barH - 4;
      ctx.fillStyle = bg;
      ctx.fillRect(x1, barY, x2 - x1, barH);

      // Thin colored timeline bar inside plot (like Artisan Phase view)
      if (isInsideLine) {
        const lineY = this._yToPx(262, box);
        ctx.fillStyle = bg;
        ctx.globalAlpha = 0.72;
        ctx.fillRect(x1, lineY - 2, x2 - x1, 4);
        ctx.globalAlpha = 1;
      }

      // Compute duration, %, avg RoR
      const dur = t2 - t1;
      const pct = total > 0 ? Math.round((dur / total) * 100) : 0;
      const s1 = this._nearestSample(t1);
      const s2 = this._nearestSample(t2);
      const rorText =
        s1 && s2 && typeof s1.bt === "number" && typeof s2.bt === "number" && dur > 5
          ? ` ${(((s2.bt - s1.bt) / dur) * 60).toFixed(1)} C/m`
          : "";
      const label = `${this._fmtSec(dur)}  ${pct}%${rorText}`;

      if (x2 - x1 > 48) {
        ctx.fillStyle = fg;
        ctx.font = "bold 10px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.save();
        ctx.beginPath();
        ctx.rect(x1 + 2, barY, x2 - x1 - 4, barH);
        ctx.clip();
        ctx.fillText(label, x1 + 5, barY + barH / 2 + 0.5);
        ctx.restore();
      }
    };

    if (charge) {
      drawBar(charge.t, dry ? dry.t : Math.max(charge.t, lastT), "#facc15", "#1f2937", true);
    }
    if (dry) {
      drawBar(dry.t, fcs ? fcs.t : Math.max(dry.t, lastT), "#7c2d12", "#ffffff", true);
    }
    if (fcs) {
      drawBar(fcs.t, drop ? drop.t : Math.max(fcs.t, lastT), "#dc2626", "#ffffff", true);
    }
  }

  render() {
    const ctx = this.ctx;
    const box = this._plotBox();
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Phase colored background zones (clipped inside plot)
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();

    this._drawPhaseBands(box);

    // 2. Vertical 0:00 (CHARGE) guide line
    const zeroX = this._xToPx(0, box);
    if (zeroX >= box.x && zeroX <= box.x + box.w) {
      ctx.strokeStyle = "rgba(107, 114, 128, 0.55)";
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(zeroX, box.y);
      ctx.lineTo(zeroX, box.y + box.h);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 3. Background reference curves (if loaded)
    if (this.bgData.length > 1) {
      this._drawSeries(this.bgData, box, "et", "rgba(220, 38, 38, 0.25)", 1.5, true);
      this._drawSeries(this.bgData, box, "bt", "rgba(15, 23, 82, 0.25)", 1.5, true);
    }

    // 4. Vertical dashed phase dividers for events
    const keyEvents = new Set(["CHARGE", "DRY END", "FC START", "DROP"]);
    for (const ev of this.events) {
      const m = this._toDisplayMin(ev.t);
      const px = this._xToPx(m, box);
      if (px < box.x || px > box.x + box.w) continue;
      ctx.strokeStyle = keyEvents.has(ev.name)
        ? "rgba(100, 100, 100, 0.55)"
        : "rgba(100, 100, 100, 0.3)";
      ctx.lineWidth = keyEvents.has(ev.name) ? 1.5 : 1;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(px, box.y);
      ctx.lineTo(px, box.y + box.h);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 5. Live curves: RoR (smooth thin navy), ET (red), BT (deep navy)
    if (this.data.length > 1) {
      this._drawRorSeries(this.data, box, "#1e3a8a", 1.5);
      this._drawSeries(this.data, box, "et", "#dc2626", 2.2, false);
      this._drawSeries(this.data, box, "bt", "#0f1752", 2.4, false);
    }

    // 6. Event dots on ET & BT curves + crisp labels
    for (const ev of this.events) {
      const m = this._toDisplayMin(ev.t);
      const px = this._xToPx(m, box);
      if (px < box.x || px > box.x + box.w) continue;

      const sample = this._nearestSample(ev.t);
      if (sample && typeof sample.et === "number") {
        const pyEt = this._yToPx(sample.et, box);
        ctx.fillStyle = "#dc2626";
        ctx.beginPath();
        ctx.arc(px, pyEt, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }

      if (typeof ev.bt === "number") {
        const py = this._yToPx(ev.bt, box);
        ctx.fillStyle = "#0f1752";
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Event label
        const label = ev.label;
        ctx.font = "bold 10px -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans Thai', sans-serif";
        const tw = ctx.measureText(label).width;
        const ly = Math.max(box.y + 14, py - 14);
        ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
        ctx.fillRect(px - tw / 2 - 3, ly - 9, tw + 6, 13);
        ctx.fillStyle = ev.color || "#0f1752";
        ctx.textAlign = "center";
        ctx.fillText(label, px, ly + 1);
      }
    }

    // 7. Hover crosshair
    if (this.hoverX !== null && this.tool !== "zoom") {
      ctx.strokeStyle = "rgba(185, 28, 28, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(this.hoverX, box.y);
      ctx.lineTo(this.hoverX, box.y + box.h);
      ctx.stroke();
    }

    // 8. Zoom selection box
    if (this.isDragging && this.tool === "zoom" && this.dragStart && this.dragCurrent) {
      const rx = Math.min(this.dragStart.x, this.dragCurrent.x);
      const ry = Math.min(this.dragStart.y, this.dragCurrent.y);
      const rw = Math.abs(this.dragCurrent.x - this.dragStart.x);
      const rh = Math.abs(this.dragCurrent.y - this.dragStart.y);
      ctx.fillStyle = "rgba(185, 28, 28, 0.12)";
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = "#b91c1c";
      ctx.lineWidth = 1;
      ctx.strokeRect(rx, ry, rw, rh);
    }

    ctx.restore();

    // 9. Draw phase summary bars (above plot + thin bars inside plot)
    ctx.save();
    this._drawPhaseSummaryStrip(box);
    ctx.restore();

    // 10. Outer border
    ctx.strokeStyle = "#52525b";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(box.x, box.y, box.w, box.h);

    // 11. Axes ticks & labels
    ctx.fillStyle = "#18181b";
    ctx.font = "11px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

    // Left Y-axis (Temp 0..300°C)
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    const yMajor = this.yMax - this.yMin <= 120 ? 25 : 50;
    const yMinor = yMajor / 5;
    const firstMinorY = Math.ceil(this.yMin / yMinor) * yMinor;
    for (let v = firstMinorY; v <= this.yMax; v += yMinor) {
      const py = this._yToPx(v, box);
      const isMajor = Math.abs(v % yMajor) < 0.01;
      ctx.strokeStyle = "#3f3f46";
      ctx.beginPath();
      ctx.moveTo(box.x - (isMajor ? 4 : 2), py);
      ctx.lineTo(box.x + (isMajor ? 4 : 2), py);
      ctx.stroke();
      if (isMajor) {
        ctx.fillText(String(Math.round(v)), box.x - 6, py);
      }
    }
    // Axis unit "C"
    ctx.font = "bold 12px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.textAlign = "right";
    ctx.fillText("C", box.x - 24, box.y + box.h / 2);

    // Right Y-axis (ΔBT / RoR 0..16 C/min)
    ctx.font = "11px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    for (let r = 0; r <= this.rorMax; r += 1) {
      const py = this._rorToPx(r, box);
      const isMajor = r % 3 === 0;
      ctx.strokeStyle = "#3f3f46";
      ctx.beginPath();
      ctx.moveTo(box.x + box.w - (isMajor ? 4 : 2), py);
      ctx.lineTo(box.x + box.w + (isMajor ? 4 : 2), py);
      ctx.stroke();
      if (isMajor) {
        ctx.fillText(String(r), box.x + box.w + 6, py);
      }
    }
    // Axis unit "C/min" rotated
    ctx.save();
    ctx.translate(box.x + box.w + 30, box.y + box.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.font = "bold 12px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("C/min", 0, 0);
    ctx.restore();

    // X-axis (Minutes 0..18)
    ctx.font = "11px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const span = this.xMax - this.xMin;
    const xStep = span <= 4 ? 0.5 : span <= 22 ? 2 : 4;
    const xMinor = xStep / 2;
    const firstX = Math.ceil(this.xMin / xMinor) * xMinor;
    for (let m = firstX; m <= this.xMax; m += xMinor) {
      if (m < -0.01) continue;
      const px = this._xToPx(m, box);
      if (px < box.x || px > box.x + box.w) continue;
      const isMajor = Math.abs(m % xStep) < 0.01;
      ctx.strokeStyle = "#3f3f46";
      ctx.beginPath();
      ctx.moveTo(px, box.y + box.h - (isMajor ? 4 : 2));
      ctx.lineTo(px, box.y + box.h + (isMajor ? 4 : 2));
      ctx.stroke();
      if (isMajor) {
        const label = xStep < 1 ? this._fmtMin(m) : String(Math.round(m));
        ctx.fillText(label, px, box.y + box.h + 6);
      }
    }
  }

  _drawSmoothPath(points, color, lineWidth) {
    if (points.length < 2) return;
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    if (points.length === 2) {
      ctx.lineTo(points[1].x, points[1].y);
    } else {
      for (let i = 1; i < points.length - 1; i++) {
        const xc = (points[i].x + points[i + 1].x) / 2;
        const yc = (points[i].y + points[i + 1].y) / 2;
        ctx.quadraticCurveTo(points[i].x, points[i].y, xc, yc);
      }
      const last = points[points.length - 1];
      ctx.lineTo(last.x, last.y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
  }

  _drawSeries(series, box, key, color, lineWidth, isBg) {
    const pts = [];
    for (const pt of series) {
      const val = pt[key];
      if (typeof val !== "number" || Number.isNaN(val)) continue;
      const m = isBg ? pt.min : this._toDisplayMin(pt.t);
      pts.push({ x: this._xToPx(m, box), y: this._yToPx(val, box) });
    }
    this._drawSmoothPath(pts, color, lineWidth);
  }

  _drawRorSeries(series, box, color, lineWidth) {
    const pts = [];
    for (const pt of series) {
      if (typeof pt.ror !== "number" || Number.isNaN(pt.ror)) continue;
      const clamped = Math.max(this.rorMin, Math.min(this.rorMax, pt.ror));
      pts.push({ x: this._xToPx(this._toDisplayMin(pt.t), box), y: this._rorToPx(clamped, box) });
    }
    this._drawSmoothPath(pts, color, lineWidth);
  }

  _fmtMin(minVal) {
    const totalSec = Math.round(minVal * 60);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  _fmtSec(sec) {
    const s = Math.max(0, Math.round(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }
}

window.RoastChart = RoastChart;
