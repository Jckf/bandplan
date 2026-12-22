// Draws the spectrum: the rows of band names, the lanes, the scale and the selection.

import { clamp, num, fmtFreq, fmtRange, fmtSize, freqUnit } from "./format.js";
import { model, activeRules, today, licenceActive, exemptView } from "./model.js";
import { SERVICE_GROUPS, PLAN_GROUPS, STATUS, EXEMPT_COLOUR, BAND_PRIORITY, cssVar } from "./palette.js";

export const LANE_GAP = 6;
// Airport frequencies are drawn when the view spans less than this, in decades.
export const AIRPORT_SPAN = 0.25;
export const AXIS_H = 34;
export const NAME_H = 22;   // one level in a row of band names above the lanes
export const BANDS_H = 20;   // one row of amateur band names under the scale
export const TAG_H = 24;    // room under the scale for the tag of the selected frequency
const AMATEUR_RULE_H = 20;   // the row of the amateur lane that shows the regulation; the band plan has the rest
const SERVICE_ROW_MIN = 14;   // the least height of a row that names a service in an allocation lane
const UI_FONT = "Barlow, sans-serif";
const SCALE_FONT = "'Barlow Condensed', Barlow, sans-serif";

// A #rrggbb colour with transparency.
const alpha = (hex, a) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",")},${a})`;

/**
 * v: the shared view state made by createStrip (size, visible range, layout, hover).
 * ui: { sel, range, licence, exempt } owned by the page.
 */
export function createRenderer(canvas, v, ui) {
  const ctx = canvas.getContext("2d");
  const base = document.createElement("canvas");   // names, lanes and scale, redrawn only when the view changes
  const g = base.getContext("2d");
  const colour = {};
  const readColours = () => Object.assign(colour, { ink: cssVar("--on-colour"), needle: cssVar("--needle"),
    onNeedle: cssVar("--on-needle"), lane: cssVar("--lane"), glass: cssVar("--glass"),
    text: cssVar("--dial-text"), line: cssVar("--dial-line") });
  readColours();
  let hatch = null;
  const service = (name) => model.services[name];

  function makeHatch() {
    const c = document.createElement("canvas");
    c.width = c.height = 6;
    const h = c.getContext("2d");
    h.strokeStyle = alpha(colour.ink, 0.75);
    h.lineWidth = 1.6;
    h.beginPath();
    h.moveTo(-1, 7); h.lineTo(7, -1);
    h.moveTo(-4, 4); h.lineTo(4, -4);
    h.moveTo(2, 10); h.lineTo(10, 2);
    h.stroke();
    hatch = g.createPattern(c, "repeat");
  }

  function block(x0, x1, y, h, fill, secondary, minWidth = 1) {
    let l = Math.max(x0, -2), r = Math.min(x1, v.W + 2);
    if (r <= l) return 0;
    if (r - l < minWidth) { const mid = (l + r) / 2; l = mid - minWidth / 2; r = mid + minWidth / 2; }
    g.fillStyle = fill;
    g.fillRect(l, y, r - l, h);
    if (secondary && r - l >= 3) { g.fillStyle = hatch; g.fillRect(l, y, r - l, h); }
    return r - l;
  }

  // backing: the colour of a hatched block, to clear the hatching behind the text.
  function label(text, x0, x1, y, h, backing = null) {
    const l = Math.max(x0, x0 < v.gutter ? v.gutter : 0), r = Math.min(x1, v.W);
    if (r - l < 24 || h < 11) return false;
    g.font = `500 ${Math.min(13, h - 1)}px ${UI_FONT}`;
    const tw = g.measureText(text).width;
    if (tw > r - l - 8) return false;
    if (backing) { g.fillStyle = backing; g.fillRect(l + 1, y + 1, tw + 6, h - 2.5); }
    g.fillStyle = colour.ink;
    g.textBaseline = "middle"; g.textAlign = "left";
    g.fillText(text, l + 4, y + h / 2 + 0.5);
    return true;
  }

  // A row that stands for the services a lane has no room to name.
  function more(text, x0, x1, y, h) {
    const l = Math.max(x0, -2), r = Math.min(x1, v.W + 2);
    if (r <= l) return;
    g.fillStyle = alpha(colour.text, 0.16);
    g.fillRect(l, y, r - l, h);
    const from = Math.max(x0, x0 < v.gutter ? v.gutter : 0);
    g.font = `500 12px ${UI_FONT}`;
    if (g.measureText(text).width > Math.min(x1, v.W) - from - 8) return;
    g.fillStyle = colour.text;
    g.textBaseline = "middle"; g.textAlign = "left";
    g.fillText(text, from + 4, y + h / 2 + 0.5);
  }

  function drawAllocations(key, y, h) {
    const rank = (al) => (service(al.service).class === "amateur" ? 0 : al.status === "primary" ? 1 : 2);
    const fa = v.hzAt(0), fb = v.hzAt(v.W);
    for (const s of model.segs) {
      if (s.upper_hz <= fa || s.lower_hz >= fb || s.upper_hz < 1) continue;
      const list = s.allocations[key];
      if (!list.length) continue;
      const x0 = v.xOf(Math.max(s.lower_hz, 1)), x1 = v.xOf(s.upper_hz);
      const inset = x1 - x0 > 3 ? 0.5 : 0;
      if (x1 - x0 >= 16 && list.length > 1) {
        // One row per service, each tall enough for its name. Where the lane has
        // too few rows, the last one counts the services left out: the amateur
        // service and the primary ones are shown first.
        const rows = Math.min(list.length, Math.max(Math.floor(h / SERVICE_ROW_MIN), 2));
        const rh = h / rows;
        const shown = rows < list.length ? [...list].sort((p, q) => rank(p) - rank(q)).slice(0, rows - 1) : list;
        shown.forEach((al, i) => {
          const sv = service(al.service);
          const fill = SERVICE_GROUPS[sv.class][1], secondary = al.status === "secondary";
          block(x0 + inset, x1 - inset, y + i * rh, rh - 0.5, fill, secondary);
          label(sv.nb, x0, x1, y + i * rh, rh, secondary ? fill : null);
        });
        if (shown !== list) more(`+${list.length - shown.length} til`, x0 + inset, x1 - inset, y + (rows - 1) * rh, rh - 0.5);
      } else {
        // Too narrow to split: show the amateur service if present, else the first primary one.
        const main = list.find((al) => service(al.service).class === "amateur")
          || list.find((al) => al.status === "primary") || list[0];
        const sv = service(main.service);
        const fill = SERVICE_GROUPS[sv.class][1], secondary = main.status === "secondary";
        block(x0 + inset, x1 - inset, y, h, fill, secondary);
        if (list.length === 1) label(sv.nb, x0, x1, y, h, secondary ? fill : null);
      }
    }
  }

  // The names of the amateur bands under the scale, below their marks. Where names would collide
  // they move to a second row, the better known band first. Each name hangs
  // from a line that starts at the scale. Clicking a name
  // selects the band, so where each was drawn is kept in v.bandLabels.
  function drawBandLabels(y, h) {
    v.bandLabels = [];
    const rank = (b) => { const i = BAND_PRIORITY.indexOf(b.name); return i < 0 ? BAND_PRIORITY.length : i; };
    g.font = `600 13px ${SCALE_FONT}`;
    for (const band of [...model.bands].sort((p, q) => rank(p) - rank(q))) {
      const b0 = v.xOf(band.lower_hz), b1 = v.xOf(band.upper_hz);
      if (b1 < 0 || b0 > v.W) continue;
      const w = g.measureText(band.name).width + 10;
      const mid = clamp((Math.max(b0, 0) + Math.min(b1, v.W)) / 2, w / 2 + Math.min(v.gutter, 8), v.W - w / 2);
      const x0 = mid - w / 2, x1 = mid + w / 2;
      // The first row with room; a name that fits in none waits until the view is zoomed in.
      let row = 0;
      while (row < v.bandRows && v.bandLabels.some((l) => l.row === row && x0 < l.x1 + 3 && x1 > l.x0 - 3)) row++;
      if (row === v.bandRows) continue;
      v.bandLabels.push({ x0, x1, y0: y + row * h, y1: y + (row + 1) * h, row, mid, band,
        at: Math.round(clamp((b0 + b1) / 2, x0 + 4, x1 - 4)) + 0.5,   // the band's place on the scale
        locked: ui.licence === "limited" && !band.limited });
    }
    // Lines from the scale down to each name, then the names on a backing, so a
    // line to the second row passes behind the names in the first.
    g.lineWidth = 1;
    for (const l of v.bandLabels) {
      g.strokeStyle = alpha(SERVICE_GROUPS.amateur[1], l.locked ? 0.4 : 0.8);
      g.beginPath(); g.moveTo(l.at, v.axisTop + 1); g.lineTo(l.at, l.y0 + 2); g.stroke();
    }
    g.textBaseline = "middle"; g.textAlign = "center";
    for (const l of v.bandLabels) {
      g.fillStyle = colour.glass;
      g.fillRect(l.x0, l.y0 + 3, l.x1 - l.x0, h - 3);
      g.fillStyle = l.locked ? alpha(colour.text, 0.55) : colour.text;
      g.fillText(l.band.name, l.mid, l.y0 + h / 2 + 2);
    }
  }

  function drawRegulation(y, h) {
    const amber = SERVICE_GROUPS.amateur[1];
    if (ui.licence === "limited") {
      // Bands that need a full licence, as outlines.
      g.strokeStyle = alpha(amber, 0.55);
      g.setLineDash([3, 3]);
      for (const r of activeRules("full")) {
        const x0 = Math.max(v.xOf(r.lo), -2), x1 = Math.min(v.xOf(r.hi), v.W + 2);
        if (x1 > 0 && x0 < v.W) g.strokeRect(x0 + 0.5, y + 0.5, Math.max(x1 - x0 - 1, 1), h - 1);
      }
      g.setLineDash([]);
    }
    for (const r of activeRules(ui.licence)) {
      const x0 = v.xOf(r.lo), x1 = v.xOf(r.hi);
      if (x1 < 0 || x0 > v.W) continue;
      block(x0, x1, y, h, amber, r.status === "secondary", 3);
      const text = `${num(r.max_power_w)} ${r.power_reference === "e.i.r.p." ? "W e.i.r.p." : "W"}, ${STATUS[r.status][0].toLowerCase()}`;
      const l = Math.max(x0, x0 < v.gutter ? v.gutter : 0), rr = Math.min(x1, v.W);
      g.font = `600 13px ${UI_FONT}`;
      const tw = g.measureText(text).width;
      if (tw < rr - l - 8) {
        g.fillStyle = amber; g.fillRect(l + 2, y + 1.5, tw + 8, h - 3);   // clear the hatching behind the text
        g.fillStyle = colour.ink; g.textBaseline = "middle"; g.textAlign = "left";
        g.fillText(text, l + 6, y + h / 2 + 0.5);
      }
    }
  }

  // What radio amateurs may do and what they are advised to do. Upper row: where
  // the regulation opens for sending, with power and status. Lower row: the band plan.
  function drawAmateur(y, h) {
    drawRegulation(y, AMATEUR_RULE_H - 1);
    drawPlan(y + AMATEUR_RULE_H, h - AMATEUR_RULE_H);
  }

  function drawPlan(y, h) {
    for (const p of model.planSegs) {
      const x0 = v.xOf(p.lo), x1 = v.xOf(p.hi);
      if (x1 < 0 || x0 > v.W) continue;
      const inset = x1 - x0 > 3 ? 0.5 : 0;
      const w = block(x0 + inset, x1 - inset, y, h, PLAN_GROUPS[p.cls][1], false);
      if (w > 30) label(p.mode || PLAN_GROUPS[p.cls][0], x0, x1, y, h);
    }
    if (v.b - v.a >= 0.08) return;   // single frequencies and channels only when zoomed in
    g.fillStyle = colour.ink;
    for (const p of model.planPoints) { const x = v.xOf(p.lo); if (x >= 0 && x <= v.W) g.fillRect(x - 1, y, 2, h); }
    for (const c of model.channels) {
      const x = v.xOf(c.frequency_hz);
      if (x < 0 || x > v.W) continue;
      g.beginPath(); g.arc(x, y + h - 6, 3, 0, Math.PI * 2); g.fill();
    }
  }

  // A label that is cut with an ellipsis when it does not fit whole.
  function shortLabel(text, x0, x1, y, h) {
    if (label(text, x0, x1, y, h)) return;
    const room = Math.min(x1, v.W) - Math.max(x0, x0 < v.gutter ? v.gutter : 0) - 8;
    if (room < 40) return;
    let n = text.length;
    while (n > 3 && g.measureText(`${text.slice(0, n).trimEnd()}…`).width > room) n--;   // label() has set the font
    if (n > 3) label(`${text.slice(0, n).trimEnd()}…`, x0, x1, y, h);
  }

  // Who uses the frequencies. Upper half: the holders of licences in Nkom's
  // list. Lower half: bands for sea and air, with lines at the frequencies
  // named for distress, safety and navigation, and ticks at airport frequencies.
  function drawUsers(y, h) {
    const half = Math.floor(h / 2), day = today();
    const row = (items, top, height, colourOf, textOf) => {
      for (const it of items) {
        const x0 = v.xOf(it.lower_hz), x1 = v.xOf(it.upper_hz);
        if (x1 < 0 || x0 > v.W) continue;
        const inset = x1 - x0 > 3 ? 0.5 : 0;
        const w = block(x0 + inset, x1 - inset, top, height, colourOf(it), false, 1);
        if (w > 30) shortLabel(textOf(it), x0, x1, top, height);
      }
    };
    // A range can have several holders, in different parts of the country.
    const spans = model.licenceSpans.map((s) => ({ ...s, licences: s.licences.filter((l) => licenceActive(l, day)) })).filter((s) => s.licences.length);
    row(spans, y, half - 1, (s) => SERVICE_GROUPS[s.licences[0].group][1], (s) => {
      const holders = new Set(s.licences.map((l) => l.holder));
      return holders.size > 1 ? `${holders.size} innehavere` : s.licences[0].holder;
    });
    row(model.seaAir.bands, y + half, h - half, (b) => SERVICE_GROUPS[b.kind][1], (b) => b.use);
    // Airport frequencies, once the view is narrow enough to tell them apart:
    // ticks along the bottom, so the names of the bands stay readable. Light
    // beside dark, to show on any colour.
    if (v.b - v.a < AIRPORT_SPAN) {
      for (const a of model.airports) {
        const x = Math.round(v.xOf(a.hz)), tall = a.kind === "voice" ? 5 : 3;
        if (x < 0 || x > v.W) continue;
        g.fillStyle = colour.text; g.fillRect(x, y + h - tall, 1, tall);
        g.fillStyle = colour.ink; g.fillRect(x + 1, y + h - tall, 1, tall);
      }
    }
    for (const p of model.seaAir.points) {
      const x = Math.round(v.xOf(p.hz));
      if (x < 0 || x > v.W) continue;
      g.fillStyle = colour.ink; g.fillRect(x - 1.5, y + half, 3, h - half);   // dark edge, so the line shows on any colour
      g.fillStyle = colour.text; g.fillRect(x - 0.5, y + half, 1, h - half);
    }
  }

  // Licence-exempt use, for the purposes chosen in ui.exempt.
  function drawExempt(y, h) {
    const { provisions, spans } = exemptView(ui.exempt);
    for (const span of spans) {
      const x0 = v.xOf(span.lo), x1 = v.xOf(span.hi);
      if (x1 < 0 || x0 > v.W) continue;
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
    for (const p of provisions) {
      if (p.requires_registration) continue;
      for (const c of p.channels) {
        const x = v.xOf(c);
        if (x >= 0 && x <= v.W) g.fillRect(x - 1, y, 2, h);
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
    g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(v.W, y + 0.5); g.stroke();
    const span = v.b - v.a;
    const ticks = [];   // [hz, major, text or null]
    if (span >= 1.2) {
      for (let d = Math.floor(v.a); d <= Math.ceil(v.b); d++)
        for (const m of [1, 2, 5]) { const f = m * Math.pow(10, d); ticks.push([f, m === 1, m === 1 || span < 4 ? fmtSize(f) : null]); }
    } else {
      const fa = v.hzAt(0), fb = v.hzAt(v.W);
      const step = niceStep((fb - fa) / Math.max(v.W / 110, 2));
      const [u] = freqUnit(fb);
      const dec = Math.max(0, -Math.floor(Math.log10(step / u) + 1e-9));
      for (let f = Math.ceil(fa / (step / 5)) * (step / 5); f <= fb; f += step / 5) ticks.push([f, false, null]);
      for (let f = Math.ceil(fa / step) * step; f <= fb; f += step) ticks.push([f, true, fmtFreq(f, dec)]);
    }
    let last = -1e9;
    for (const [f, major, text] of ticks.sort((p, q) => p[0] - q[0])) {
      const x = v.xOf(f);
      if (x < -1 || x > v.W + 1) continue;
      g.beginPath(); g.moveTo(x + 0.5, y); g.lineTo(x + 0.5, y + (major ? 8 : 4)); g.stroke();
      if (text && x - last > 66 && x > 30 && x < v.W - 30) {
        const w = g.measureText(text).width;
        g.fillStyle = colour.glass; g.fillRect(x - w / 2 - 4, y + 10, w + 8, 17);   // hides the band lines behind the number
        g.fillStyle = colour.text; g.fillText(text, x, y + 12);
        last = x;
      }
    }
  }

  // Rows of band names. Each band is a block with its name in the middle of the part in view.
  function drawNames() {
    g.textBaseline = "middle"; g.textAlign = "left";
    for (const row of v.rows) {
      for (const band of row.bands) {
        const x0 = Math.max(v.xOf(band.lo), 0), x1 = Math.min(v.xOf(band.hi), v.W);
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
    if (v.rows.length < 2) return;   // a single row needs no label
    for (const row of v.rows) sideLabel(row.label, row.y + 1, NAME_H - 2);
  }

  // The name of a lane or row, on a backing so it stays readable over the blocks.
  function sideLabel(text, y, h) {
    g.font = `600 13px ${SCALE_FONT}`;
    g.textBaseline = "middle"; g.textAlign = "left";
    g.fillStyle = alpha(colour.glass, 0.88);
    g.fillRect(0, y, g.measureText(text).width + 12, h);
    g.fillStyle = colour.text;
    g.fillText(text, 6, y + h / 2);
  }

  // announce: also update the description of the canvas for screen readers.
  function renderBase(announce = true) {
    if (!v.W) return;
    g.clearRect(0, 0, v.W, v.H);
    drawNames();
    g.font = `600 13px ${SCALE_FONT}`;
    v.gutter = Math.max(0, ...v.lanes.map((l) => g.measureText(l.label).width)) + 16;
    v.lanes.forEach((lane, i) => {
      const y = v.tops[i];
      g.fillStyle = colour.lane;
      g.fillRect(0, y, v.W, lane.h);
      if (!model.segs.length) return;
      if (lane.key === "amateur") drawAmateur(y, lane.h);
      else if (lane.key === "exempt") drawExempt(y, lane.h);
      else if (lane.key === "users") drawUsers(y, lane.h);
      else drawAllocations(lane.key, y, lane.h);
    });
    if (model.bands.length) drawBandLabels(v.axisTop + AXIS_H, BANDS_H);
    drawScale(v.axisTop);
    v.lanes.forEach((lane, i) => sideLabel(lane.label, v.tops[i], 17));
    if (announce) canvas.setAttribute("aria-label", `Frekvensspekteret, viser ${fmtFreq(v.snap(v.hzAt(0)))} til ${fmtFreq(v.snap(v.hzAt(v.W)))}`);
    paint();
  }

  function tag(text, x) {
    ctx.font = `600 14px ${SCALE_FONT}`;
    const tw = ctx.measureText(text).width + 12;
    const bx = clamp(x - tw / 2, 2, v.W - tw - 2);
    ctx.fillStyle = colour.needle; ctx.fillRect(bx, v.H - 21, tw, 19);
    ctx.fillStyle = colour.onNeedle; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillText(text, bx + 6, v.H - 11);
  }

  function paint() {
    if (!v.W) return;
    ctx.clearRect(0, 0, v.W, v.H);
    ctx.drawImage(base, 0, 0, v.W, v.H);
    if (v.hover != null) {
      const x = v.xOf(v.hover);
      ctx.strokeStyle = alpha(colour.text, 0.6); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, v.headH); ctx.lineTo(x, v.axisTop + 8); ctx.stroke();
    }
    if (ui.range) {
      const x0 = clamp(v.xOf(ui.range.lo), -2, v.W + 2), x1 = clamp(v.xOf(ui.range.hi), -2, v.W + 2);
      if (x1 > 0 && x0 < v.W) {
        ctx.fillStyle = alpha(colour.needle, 0.22);
        ctx.fillRect(x0, v.headH, x1 - x0, v.axisTop + 8 - v.headH);
        ctx.strokeStyle = colour.needle; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x0, v.headH); ctx.lineTo(x0, v.axisTop + 8);
        ctx.moveTo(x1, v.headH); ctx.lineTo(x1, v.axisTop + 8);
        ctx.stroke();
        tag(fmtRange(ui.range.lo, ui.range.hi), (x0 + x1) / 2);
      }
    }
    if (ui.sel != null) {
      const x = v.xOf(ui.sel);
      if (x >= 0 && x <= v.W) {
        ctx.strokeStyle = colour.needle; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, v.headH); ctx.lineTo(x, v.axisTop + 8); ctx.stroke();
        tag(fmtFreq(ui.sel), x);
      }
    }
  }

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const r = canvas.getBoundingClientRect();
    v.W = r.width; v.H = r.height;
    for (const c of [canvas, base]) { c.width = Math.round(v.W * dpr); c.height = Math.round(v.H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    makeHatch();
    renderBase();
  }

  return { renderBase, paint, resize, retheme() { readColours(); makeHatch(); renderBase(); } };
}
