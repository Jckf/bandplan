// The zoomable spectrum: drawing, pointer and keyboard handling.

import { clamp, esc, num, fmtFreq, fmtRange, fmtSize, freqUnit } from "./format.js";
import { model, findSeg, segFor, rulesAt, activeRules, planAt, exemptIn } from "./model.js";
import { SERVICE_GROUPS, PLAN_GROUPS, LANES, MARKERS, STATUS, EXEMPT_COLOUR, cssVar } from "./palette.js";

const LOG_MIN = Math.log10(3e3);
const LOG_MAX = Math.log10(3e12);
const MIN_SPAN = 2e-5;
const LANE_GAP = 6;
const AXIS_H = 34;
const NAME_H = 22;   // one level in a row of band names above the lanes
const TAG_H = 24;   // room under the scale for the tag of the selected frequency
const UI_FONT = "Barlow, sans-serif";
const SCALE_FONT = "'Barlow Condensed', Barlow, sans-serif";

/**
 * ui: { sel, range, licence, dragMode, lanes, markers } owned by the caller. lanes and markers are Sets
 * of the keys of the lanes and the rows of band names to show.
 * on: { freq(hz), range(lo, hi, bandName?) } called when the user picks something.
 */
export function createStrip(canvas, tip, ui, on) {
  const ctx = canvas.getContext("2d");
  const base = document.createElement("canvas");   // lanes and scale, redrawn only when the view changes
  const g = base.getContext("2d");
  const colour = {};
  const readColours = () => Object.assign(colour, { ink: cssVar("--on-colour"), needle: cssVar("--needle"),
    lane: cssVar("--lane"), text: cssVar("--dial-text"), line: cssVar("--dial-line") });
  readColours();
  let W = 0, H = 0, a = LOG_MIN, b = LOG_MAX, hover = null, hatch = null, gutter = 64;
  let lanes = [], tops = [], axisTop = 0, rows = [], headH = 0;

  // Which lanes are shown decides where each one sits and how tall the canvas is.
  function layout() {
    lanes = LANES.filter((l) => ui.lanes.has(l.key));
    headH = 0;
    rows = MARKERS.filter((m) => ui.markers.has(m.key)).map((m) => {
      const row = { ...m, y: headH, h: m.levels * NAME_H };
      headH += row.h;
      return row;
    });
    tops = lanes.map((_, i) => headH + lanes.slice(0, i).reduce((y, l) => y + l.h + LANE_GAP, 0));
    axisTop = lanes.reduce((y, l) => y + l.h + LANE_GAP, headH);
    canvas.style.height = `${axisTop + AXIS_H + TAG_H}px`;
  }
  layout();

  const xOf = (hz) => ((Math.log10(hz) - a) / (b - a)) * W;
  const hzAt = (x) => Math.pow(10, a + (x / W) * (b - a));
  const service = (name) => model.services[name];

  // ---------------------------------------------------------------- drawing

  function makeHatch() {
    const c = document.createElement("canvas");
    c.width = c.height = 6;
    const h = c.getContext("2d");
    h.strokeStyle = "rgba(15,42,51,0.75)";
    h.lineWidth = 1.6;
    h.beginPath();
    h.moveTo(-1, 7); h.lineTo(7, -1);
    h.moveTo(-4, 4); h.lineTo(4, -4);
    h.moveTo(2, 10); h.lineTo(10, 2);
    h.stroke();
    hatch = g.createPattern(c, "repeat");
  }

  function block(x0, x1, y, h, fill, secondary, minWidth = 1) {
    let l = Math.max(x0, -2), r = Math.min(x1, W + 2);
    if (r <= l) return 0;
    if (r - l < minWidth) { const mid = (l + r) / 2; l = mid - minWidth / 2; r = mid + minWidth / 2; }
    g.fillStyle = fill;
    g.fillRect(l, y, r - l, h);
    if (secondary && r - l >= 3) { g.fillStyle = hatch; g.fillRect(l, y, r - l, h); }
    return r - l;
  }

  function label(text, x0, x1, y, h, weight = 500) {
    const l = Math.max(x0, x0 < gutter ? gutter : 0), r = Math.min(x1, W);
    if (r - l < 24 || h < 11) return false;
    g.font = `${weight} ${Math.min(13, h - 1)}px ${UI_FONT}`;
    if (g.measureText(text).width > r - l - 8) return false;
    g.fillStyle = colour.ink;
    g.textBaseline = "middle"; g.textAlign = "left";
    g.fillText(text, l + 4, y + h / 2 + 0.5);
    return true;
  }

  function drawAllocations(key, y, h) {
    const fa = hzAt(0), fb = hzAt(W);
    for (const s of model.segs) {
      if (s.upper_hz <= fa || s.lower_hz >= fb || s.upper_hz < 1) continue;
      const list = s.allocations[key];
      if (!list.length) continue;
      const x0 = xOf(Math.max(s.lower_hz, 1)), x1 = xOf(s.upper_hz);
      const inset = x1 - x0 > 3 ? 0.5 : 0;
      if (x1 - x0 >= 16 && list.length > 1) {
        const rh = h / list.length;
        list.forEach((al, i) => {
          const sv = service(al.service);
          block(x0 + inset, x1 - inset, y + i * rh, rh - (rh > 4 ? 0.5 : 0), SERVICE_GROUPS[sv.class][1], al.status === "secondary");
          label(sv.nb, x0, x1, y + i * rh, rh);
        });
      } else {
        // Too narrow to split: show the amateur service if present, else the first primary one.
        const main = list.find((al) => service(al.service).class === "amateur")
          || list.find((al) => al.status === "primary") || list[0];
        const sv = service(main.service);
        block(x0 + inset, x1 - inset, y, h, SERVICE_GROUPS[sv.class][1], main.status === "secondary");
        if (list.length === 1) label(sv.nb, x0, x1, y, h);
      }
    }
  }

  function drawRegulation(y, h) {
    const amber = SERVICE_GROUPS.amateur[1];
    if (ui.licence === "limited") {
      // Bands that need a full licence, as outlines.
      g.strokeStyle = "rgba(245,168,0,0.55)";
      g.setLineDash([3, 3]);
      for (const r of activeRules("full")) {
        const x0 = Math.max(xOf(r.lo), -2), x1 = Math.min(xOf(r.hi), W + 2);
        if (x1 > 0 && x0 < W) g.strokeRect(x0 + 0.5, y + 0.5, Math.max(x1 - x0 - 1, 1), h - 1);
      }
      g.setLineDash([]);
    }
    for (const r of activeRules(ui.licence)) {
      const x0 = xOf(r.lo), x1 = xOf(r.hi);
      if (x1 < 0 || x0 > W) continue;
      block(x0, x1, y, h, amber, r.status === "secondary", 3);
      const text = `${num(r.max_power_w)} ${r.power_reference === "e.i.r.p." ? "W e.i.r.p." : "W"}, ${STATUS[r.status][0].toLowerCase()}`;
      const l = Math.max(x0, x0 < gutter ? gutter : 0), rr = Math.min(x1, W);
      g.font = `600 13px ${UI_FONT}`;
      const tw = g.measureText(text).width;
      if (tw < rr - l - 8) {
        g.fillStyle = amber; g.fillRect(l + 2, y + 4, tw + 8, h - 8);   // clear the hatching behind the text
        g.fillStyle = colour.ink; g.textBaseline = "middle"; g.textAlign = "left";
        g.fillText(text, l + 6, y + h / 2 + 0.5);
      }
    }
  }

  function drawPlan(y, h) {
    for (const p of model.planSegs) {
      const x0 = xOf(p.lo), x1 = xOf(p.hi);
      if (x1 < 0 || x0 > W) continue;
      const inset = x1 - x0 > 3 ? 0.5 : 0;
      const w = block(x0 + inset, x1 - inset, y, h, PLAN_GROUPS[p.cls][1], false);
      if (w > 30) label(p.mode || PLAN_GROUPS[p.cls][0], x0, x1, y, h);
    }
    if (b - a >= 0.08) return;   // single frequencies and channels only when zoomed in
    g.fillStyle = colour.ink;
    for (const p of model.planPoints) { const x = xOf(p.lo); if (x >= 0 && x <= W) g.fillRect(x - 1, y, 2, h); }
    for (const c of model.channels) {
      const x = xOf(c.frequency_hz);
      if (x < 0 || x > W) continue;
      g.beginPath(); g.arc(x, y + h - 6, 3, 0, Math.PI * 2); g.fill();
    }
  }

  function drawExempt(y, h) {
    for (const span of model.exemptSpans) {
      const x0 = xOf(span.lo), x1 = xOf(span.hi);
      if (x1 < 0 || x0 > W) continue;
      const inset = x1 - x0 > 3 ? 0.5 : 0;
      const w = block(x0 + inset, x1 - inset, y, h, EXEMPT_COLOUR, false, 2);
      if (w < 30) continue;
      const [first] = span.provisions;
      const same = span.provisions.every((p) => p.title === first.title);
      const limit = span.provisions.length === 1 && first.limit ? first.limit : "";
      const text = same ? first.title : `${span.provisions.length} formål`;
      label(limit ? `${text}, ${limit}` : text, x0, x1, y, h) || label(limit || `${span.provisions.length} formål`, x0, x1, y, h);
    }
    g.fillStyle = EXEMPT_COLOUR;
    for (const p of model.exempt) {
      if (p.requires_registration) continue;
      for (const c of p.channels) {
        const x = xOf(c);
        if (x >= 0 && x <= W) g.fillRect(x - 1, y, 2, h);
      }
    }
  }

  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const m = raw / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
  }

  function drawScale(y) {
    g.strokeStyle = colour.line; g.fillStyle = colour.text;
    g.lineWidth = 1; g.textBaseline = "top"; g.textAlign = "center";
    g.font = `500 14px ${SCALE_FONT}`;
    g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); g.stroke();
    const span = b - a;
    const ticks = [];   // [hz, major, text or null]
    if (span >= 1.2) {
      for (let d = Math.floor(a); d <= Math.ceil(b); d++)
        for (const m of [1, 2, 5]) { const f = m * Math.pow(10, d); ticks.push([f, m === 1, m === 1 || span < 4 ? fmtSize(f) : null]); }
    } else {
      const fa = hzAt(0), fb = hzAt(W);
      const step = niceStep((fb - fa) / Math.max(W / 110, 2));
      const [u] = freqUnit(fb);
      const dec = Math.max(0, -Math.floor(Math.log10(step / u) + 1e-9));
      for (let f = Math.ceil(fa / (step / 5)) * (step / 5); f <= fb; f += step / 5) ticks.push([f, false, null]);
      for (let f = Math.ceil(fa / step) * step; f <= fb; f += step) ticks.push([f, true, fmtFreq(f, dec)]);
    }
    let last = -1e9;
    for (const [f, major, text] of ticks.sort((p, q) => p[0] - q[0])) {
      const x = xOf(f);
      if (x < -1 || x > W + 1) continue;
      g.beginPath(); g.moveTo(x + 0.5, y); g.lineTo(x + 0.5, y + (major ? 8 : 4)); g.stroke();
      if (text && x - last > 66 && x > 30 && x < W - 30) { g.fillText(text, x, y + 12); last = x; }
    }
  }

  // Rows of band names. Each band is a block with its name in the middle of the part in view.
  function drawNames() {
    g.textBaseline = "middle"; g.textAlign = "left";
    for (const row of rows) {
      for (const band of row.bands) {
        const x0 = Math.max(xOf(band.lo), 0), x1 = Math.min(xOf(band.hi), W);
        if (x1 <= x0) continue;
        const y = row.y + band.level * NAME_H;
        g.fillStyle = colour.lane;
        g.fillRect(x0 + 0.5, y + 1, Math.max(x1 - x0 - 1, 1), NAME_H - 2);
        const room = x1 - x0 - 8;
        g.font = `600 13px ${SCALE_FONT}`;
        const wAbbr = g.measureText(band.abbr).width;
        if (room < wAbbr) continue;
        const long = band.name ? ` ${band.name}` : "";
        g.font = `500 13px ${SCALE_FONT}`;
        const wName = long && wAbbr + g.measureText(long).width <= room ? g.measureText(long).width : 0;
        const x = (x0 + x1) / 2 - (wAbbr + wName) / 2;
        g.fillStyle = colour.text; g.font = `600 13px ${SCALE_FONT}`; g.fillText(band.abbr, x, y + NAME_H / 2);
        if (wName) { g.globalAlpha = 0.75; g.font = `500 13px ${SCALE_FONT}`; g.fillText(long, x + wAbbr, y + NAME_H / 2); g.globalAlpha = 1; }
      }
    }
    if (rows.length < 2) return;   // a single row needs no label
    g.font = `600 13px ${SCALE_FONT}`;
    for (const row of rows) {
      g.fillStyle = "rgba(15,42,51,0.88)";
      g.fillRect(0, row.y + 1, g.measureText(row.label).width + 12, NAME_H - 2);
      g.fillStyle = colour.text;
      g.fillText(row.label, 6, row.y + NAME_H / 2);
    }
  }

  function renderBase() {
    if (!W) return;
    g.clearRect(0, 0, W, H);
    drawNames();
    g.font = `600 13px ${SCALE_FONT}`;
    gutter = Math.max(0, ...lanes.map((l) => g.measureText(l.label).width)) + 16;
    lanes.forEach((lane, i) => {
      const y = tops[i];
      g.fillStyle = colour.lane;
      g.fillRect(0, y, W, lane.h);
      if (!model.segs.length) return;
      if (lane.key === "regulation") drawRegulation(y, lane.h);
      else if (lane.key === "plan") drawPlan(y, lane.h);
      else if (lane.key === "exempt") drawExempt(y, lane.h);
      else drawAllocations(lane.key, y, lane.h);
    });
    drawScale(axisTop);
    g.font = `600 13px ${SCALE_FONT}`;
    g.textBaseline = "middle"; g.textAlign = "left";
    lanes.forEach((lane, i) => {
      g.fillStyle = "rgba(15,42,51,0.88)";
      g.fillRect(0, tops[i], g.measureText(lane.label).width + 12, 17);
      g.fillStyle = colour.text;
      g.fillText(lane.label, 6, tops[i] + 9);
    });
    paint();
  }

  function tag(text, x) {
    ctx.font = `600 14px ${SCALE_FONT}`;
    const tw = ctx.measureText(text).width + 12;
    const bx = clamp(x - tw / 2, 2, W - tw - 2);
    ctx.fillStyle = colour.needle; ctx.fillRect(bx, H - 21, tw, 19);
    ctx.fillStyle = "#fff"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillText(text, bx + 6, H - 11);
  }

  function paint() {
    if (!W) return;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(base, 0, 0, W, H);
    if (hover != null) {
      const x = xOf(hover);
      ctx.strokeStyle = "rgba(223,232,234,0.6)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, headH); ctx.lineTo(x, axisTop + 8); ctx.stroke();
    }
    if (ui.range) {
      const x0 = clamp(xOf(ui.range.lo), -2, W + 2), x1 = clamp(xOf(ui.range.hi), -2, W + 2);
      if (x1 > 0 && x0 < W) {
        ctx.fillStyle = "rgba(224,36,94,0.22)";
        ctx.fillRect(x0, headH, x1 - x0, axisTop + 8 - headH);
        ctx.strokeStyle = colour.needle; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x0, headH); ctx.lineTo(x0, axisTop + 8);
        ctx.moveTo(x1, headH); ctx.lineTo(x1, axisTop + 8);
        ctx.stroke();
        tag(fmtRange(ui.range.lo, ui.range.hi), (x0 + x1) / 2);
      }
    }
    if (ui.sel != null) {
      const x = xOf(ui.sel);
      if (x >= 0 && x <= W) {
        ctx.strokeStyle = colour.needle; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, headH); ctx.lineTo(x, axisTop + 8); ctx.stroke();
        tag(fmtFreq(ui.sel), x);
      }
    }
  }

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const r = canvas.getBoundingClientRect();
    W = r.width; H = r.height;
    for (const c of [canvas, base]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    makeHatch();
    renderBase();
  }

  // ------------------------------------------------------------------- view

  function setView(na, nb) {
    const span = clamp(nb - na, MIN_SPAN, LOG_MAX - LOG_MIN);
    a = clamp(na, LOG_MIN, LOG_MAX - span);
    b = a + span;
    renderBase();
  }

  function zoomAt(x, factor) {
    const pivot = a + (x / W) * (b - a);
    const span = clamp((b - a) * factor, MIN_SPAN, LOG_MAX - LOG_MIN);
    setView(pivot - (x / W) * span, pivot - (x / W) * span + span);
  }

  function showRange(lo, hi) {
    const la = Math.log10(lo), lb = Math.log10(hi);
    const pad = Math.max((lb - la) * 0.2, MIN_SPAN);
    setView(la - pad, lb + pad);
  }

  const panBy = (fraction) => setView(a + (b - a) * fraction, b + (b - a) * fraction);

  function zoomBy(factor) {
    const x = ui.sel != null ? xOf(ui.sel) : NaN;
    zoomAt(x > 0 && x < W ? x : W / 2, factor);
  }

  // Round a position to a precision that makes sense at the current zoom.
  function snap(hz) {
    const perPx = hzAt(xOf(hz) + 1) - hz;
    const step = Math.pow(10, Math.ceil(Math.log10(Math.max(perPx, 1))));
    return Math.max(Math.round(hz / step) * step, 1);
  }

  // ---------------------------------------------------------------- tooltip

  function describe(x, y) {
    const hz = hzAt(x), seg = findSeg(hz);
    const lane = lanes[tops.findIndex((t, i) => y >= t && y < t + lanes[i].h)];
    const lines = [];
    if (y < headH) {
      const row = rows.find((r) => y < r.y + r.h);
      const here = row.bands.filter((q) => hz >= q.lo && hz < q.hi);
      return [row.label, here.length ? here.map((q) => `${q.abbr}${q.name ? `, ${q.name}` : ""}: ${fmtRange(q.lo, q.hi)}`) : ["Ikke navngitt her"]];
    }
    if (!lane) return [fmtFreq(snap(hz)), lines];
    if (lane.key === "regulation") {
      const r = rulesAt(seg).filter((q) => q.licence === ui.licence);
      if (r.length) lines.push(`${fmtRange(...r[0].regulation_band_hz)}: ${STATUS[r[0].status][0].toLowerCase()}, ${num(r[0].max_power_w)} W`);
      else lines.push(rulesAt(seg).length ? "Krever full lisens" : "Ikke åpent for radioamatører");
    } else if (lane.key === "exempt") {
      const found = exemptIn(hz);
      for (const p of found.slice(0, 4)) lines.push(p.title + (p.limit ? `, ${p.limit}` : ""));
      if (found.length > 4) lines.push(`og ${found.length - 4} til`);
      if (!found.length) lines.push("Ingen generell tillatelse her");
    } else if (lane.key === "plan") {
      const p = planAt(seg, hz).filter((q) => !q.plan);
      if (p.length) lines.push(...p.slice(0, 2).map((q) => `${PLAN_GROUPS[q.class][0]}${q.mode ? `: ${q.mode}` : ""}`));
      else lines.push("Ingen båndplan her");
    } else {
      const list = seg.allocations[lane.key];
      if (!list.length) lines.push("Ikke tildelt");
      for (const al of list) lines.push(model.services[al.service].nb + (al.status === "secondary" ? " (sekundær)" : ""));
    }
    return [`${fmtFreq(snap(hz))}, ${lane.label}`, lines];
  }

  function showTip(x, y) {
    if (!model.segs.length) return;
    const [head, lines] = describe(x, y);
    tip.innerHTML = `<strong>${esc(head)}</strong>${lines.map((l) => `<span>${esc(l)}</span>`).join("")}`;
    tip.hidden = false;
    const tw = tip.offsetWidth;
    tip.style.left = `${clamp(x + 14, 4, W - tw - 4)}px`;
    tip.style.top = `${canvas.offsetTop + y + 16}px`;
  }

  const hideTip = () => { tip.hidden = true; };

  // --------------------------------------------------------------- pointers

  const pointers = new Map();
  let drag = null, pinch = null, moved = false, saved = null;

  // Dragging the scale always pans. Dragging the lanes selects a range or
  // pans, depending on ui.dragMode.
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e.offsetX);
    moved = false;
    hideTip();
    if (pointers.size === 1) {
      const mode = e.offsetY < axisTop && ui.dragMode === "select" ? "select" : "pan";
      drag = { x: e.offsetX, a, b, mode, hz: hzAt(e.offsetX) };
      saved = { sel: ui.sel, range: ui.range };
    } else if (pointers.size === 2) {
      const [p, q] = [...pointers.values()];
      pinch = { d: Math.abs(p - q) || 1, mid: (p + q) / 2, a, b };
      if (drag && drag.mode === "select") { ui.sel = saved.sel; ui.range = saved.range; }
      drag = null;
    }
  });

  function draggedRange(start, x) {
    const f0 = snap(start.hz), f1 = snap(hzAt(clamp(x, 0, W)));
    return f0 === f1 ? null : { lo: Math.min(f0, f1), hi: Math.max(f0, f1) };
  }

  canvas.addEventListener("pointermove", (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, e.offsetX);
    if (pinch && pointers.size === 2) {
      const [p, q] = [...pointers.values()];
      const span = clamp((pinch.b - pinch.a) * (pinch.d / (Math.abs(p - q) || 1)), MIN_SPAN, LOG_MAX - LOG_MIN);
      const pivot = pinch.a + (pinch.mid / W) * (pinch.b - pinch.a);
      const mid = (p + q) / 2;
      moved = true;
      return setView(pivot - (mid / W) * span, pivot - (mid / W) * span + span);
    }
    if (drag && pointers.size === 1) {
      const dx = e.offsetX - drag.x;
      if (Math.abs(dx) > 4) moved = true;
      if (moved && drag.mode === "pan") {
        canvas.classList.add("dragging");
        const shift = (dx / W) * (drag.b - drag.a);
        return setView(drag.a - shift, drag.b - shift);
      }
      if (moved) {
        ui.sel = null; hover = null;
        ui.range = draggedRange(drag, e.offsetX);
        return paint();
      }
    }
    if (e.pointerType === "mouse" && !pointers.size) {
      canvas.style.cursor = e.offsetY >= axisTop || ui.dragMode === "pan" ? "grab" : "";
      hover = hzAt(e.offsetX);
      paint();
      showTip(e.offsetX, e.offsetY);
    }
  });

  // A click next to an amateur band that is only a few pixels wide picks the band.
  function narrowBandNear(x) {
    return model.bands.find((band) => {
      const x0 = xOf(band.lower_hz), x1 = xOf(band.upper_hz);
      return x1 - x0 < 8 && x >= x0 - 5 && x <= x1 + 5;
    });
  }

  function click(x) {
    const hz = hzAt(x);
    const band = rulesAt(segFor(hz)).length ? null : narrowBandNear(x);
    if (band) on.range(band.lower_hz, band.upper_hz, band.name);
    else on.freq(snap(hz));
  }

  function endPointer(e) {
    const single = pointers.size === 1 && pointers.has(e.pointerId);
    const start = drag;
    pointers.delete(e.pointerId);
    canvas.classList.remove("dragging");
    if (pointers.size < 2) pinch = null;
    if (!pointers.size) drag = null;
    if (!single || !start) return;
    if (e.type === "pointerup" && !moved) return click(e.offsetX);
    if (start.mode !== "select" || !moved) return;
    const r = e.type === "pointerup" ? draggedRange(start, e.offsetX) : null;
    if (r) return on.range(r.lo, r.hi);
    ui.sel = saved.sel; ui.range = saved.range;   // cancelled, or collapsed to nothing
    paint();
  }
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("pointerleave", () => { hover = null; hideTip(); paint(); });

  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    hideTip();
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) return panBy((e.deltaX || e.deltaY) / W);
    zoomAt(e.offsetX, Math.exp(clamp(e.deltaY, -120, 120) * 0.0022));
  }, { passive: false });

  // Arrow keys move the selected frequency, Shift+arrows pan, + and - zoom.
  canvas.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const dir = e.key === "ArrowLeft" ? -1 : 1;
      if (e.shiftKey) panBy(0.1 * dir);
      else {
        const from = ui.sel != null ? ui.sel : hzAt(W / 2);
        let to = snap(hzAt(clamp(xOf(from), 0, W) + dir * Math.max(W / 100, 4)));
        if (to === from) to = hzAt(xOf(from) + dir * 8);
        on.freq(clamp(to, 3e3, 3e12));
        const x = xOf(ui.sel);
        if (x < 0 || x > W) setView(Math.log10(ui.sel) - (b - a) / 2, Math.log10(ui.sel) + (b - a) / 2);
      }
    } else if (e.key === "+" || e.key === "=") zoomBy(0.6);
    else if (e.key === "-") zoomBy(1 / 0.6);
    else if (e.key === "Home") setView(LOG_MIN, LOG_MAX);
    else return;
    e.preventDefault();
  });

  new ResizeObserver(resize).observe(canvas);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(renderBase);

  return {
    refresh: renderBase,   // after data, licence or drag mode changes
    retheme() { readColours(); renderBase(); },
    setLanes() { layout(); resize(); },   // after ui.lanes or ui.markers changes
    paint,                 // after the selection changes
    showRange,
    showAll: () => setView(LOG_MIN, LOG_MAX),
    zoomBy,
    panBy,
    setDragMode(mode) { canvas.style.touchAction = mode === "select" ? "none" : "pan-y"; },
  };
}
