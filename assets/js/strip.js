// The zoomable spectrum: view state, layout, tooltip and what a click means.
// Drawing is in strip-draw.js and input handling in strip-input.js.

import { clamp, esc, num, fmtFreq, fmtRange } from "./format.js";
import { model, findSeg, segFor, rulesAt, planAt, exemptIn, licencesIn, seaAirIn, MIN_HZ, MAX_HZ } from "./model.js";
import { PLAN_GROUPS, LANES, MARKERS, STATUS, NARROW_SCREEN } from "./palette.js";
import { createRenderer, LANE_GAP, AXIS_H, NAME_H, BANDS_H, TAG_H, AIRPORT_SPAN } from "./strip-draw.js";
import { attachInput } from "./strip-input.js";
import { notOpened } from "./verdict.js";

const LOG_MIN = Math.log10(MIN_HZ);
const LOG_MAX = Math.log10(MAX_HZ);
const MIN_SPAN = 2e-5;

/**
 * ui: { sel, range, licence, dragMode, lanes, markers, exempt } owned by the caller. lanes, markers and
 * exempt are Sets of the keys of the lanes, the rows of band names and the kinds of licence-exempt use to show.
 * on: { freq(hz, step), range(lo, hi, bandName?), band(band) } called when the user picks something.
 * step is true when the frequency was moved with the arrow keys.
 */
export function createStrip(canvas, tip, ui, on) {
  // The view: a and b are the log10 of the frequencies at the left and right edge.
  const v = {
    W: 0, H: 0, a: LOG_MIN, b: LOG_MAX, hover: null, gutter: 64,
    lanes: [], tops: [], axisTop: 0,   // lanes shown, where each starts, and where the scale starts
    rows: [], headH: 0,                // rows of band names shown, and their total height
    bandLabels: [],                    // where the amateur band names were drawn: { x0, x1, y0, y1, band }
    bandRows: 1,                       // rows available for those names
    xOf: (hz) => ((Math.log10(hz) - v.a) / (v.b - v.a)) * v.W,
    hzAt: (x) => Math.pow(10, v.a + (x / v.W) * (v.b - v.a)),
    // Round a position to a precision that makes sense at the current zoom.
    snap(hz) {
      const perPx = v.hzAt(v.xOf(hz) + 1) - hz;
      const grid = Math.pow(10, Math.ceil(Math.log10(Math.max(perPx, 1))));
      return Math.max(Math.round(hz / grid) * grid, 1);
    },
  };

  const narrowScreen = window.matchMedia(NARROW_SCREEN);

  // Which lanes and rows are shown decides where each one sits and how tall the canvas is.
  function layout() {
    v.lanes = LANES.filter((l) => ui.lanes.has(l.key));
    v.headH = 0;
    v.rows = MARKERS.filter((m) => ui.markers.has(m.key)).map((m) => {
      const row = { ...m, y: v.headH, h: m.levels * NAME_H };
      v.headH += row.h;
      return row;
    });
    v.tops = v.lanes.map((_, i) => v.headH + v.lanes.slice(0, i).reduce((y, l) => y + l.h + LANE_GAP, 0));
    v.axisTop = v.lanes.reduce((y, l) => y + l.h + LANE_GAP, v.headH);
    // Narrow screens have the band shortcuts above the spectrum, so one row of names is enough there.
    v.bandRows = narrowScreen.matches ? 1 : 3;
    canvas.style.height = `${v.axisTop + AXIS_H + v.bandRows * BANDS_H + TAG_H}px`;
  }
  layout();

  const draw = createRenderer(canvas, v, ui);

  // ------------------------------------------------------------------- view

  let gliding = 0;
  let goal = null;   // where a running animation ends: { a, b }
  const stillMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  // settled is false for the frames of an animation, which are not announced.
  function place(na, nb, settled = true) {
    const span = clamp(nb - na, MIN_SPAN, LOG_MAX - LOG_MIN);
    v.a = clamp(na, LOG_MIN, LOG_MAX - span);
    v.b = v.a + span;
    if (settled) goal = null;
    draw.renderBase(settled);
  }

  // Show a view at once: what dragging, the wheel and pinching use.
  function setView(na, nb) {
    cancelAnimationFrame(gliding);
    place(na, nb);
  }

  // The view of the given span that has the log-frequency pivot at pixel x.
  function viewAround(pivot, x, rawSpan) {
    const span = clamp(rawSpan, MIN_SPAN, LOG_MAX - LOG_MIN);
    return [pivot - (x / v.W) * span, pivot - (x / v.W) * span + span];
  }

  // Move to a view with a short animated zoom, so it is clear where it lies in
  // the spectrum. The span shrinks or grows evenly on the log scale while the
  // middle of the target travels in a straight line to the middle of the view.
  function glideTo(na, nb) {
    cancelAnimationFrame(gliding);
    const span1 = clamp(nb - na, MIN_SPAN, LOG_MAX - LOG_MIN);
    const a1 = clamp(na, LOG_MIN, LOG_MAX - span1), mid = a1 + span1 / 2;
    const span0 = v.b - v.a, at0 = (mid - v.a) / span0;
    if (stillMotion.matches || !v.W || (Math.abs(a1 - v.a) < 1e-9 && Math.abs(span1 - span0) < 1e-9)) return place(a1, a1 + span1);
    goal = { a: a1, b: a1 + span1 };
    const started = performance.now(), duration = 420;
    const frame = (now) => {
      const t = Math.min((now - started) / duration, 1);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const span = span0 * Math.pow(span1 / span0, e);
      const at = at0 + (0.5 - at0) * e;
      if (t < 1) { place(mid - at * span, mid - at * span + span, false); gliding = requestAnimationFrame(frame); }
      else place(a1, a1 + span1);
    };
    gliding = requestAnimationFrame(frame);
  }

  const setSpanAround = (pivot, x, span) => setView(...viewAround(pivot, x, span));

  const zoomAt = (x, factor) => setSpanAround(v.a + (x / v.W) * (v.b - v.a), x, (v.b - v.a) * factor);

  function showRange(lo, hi) {
    const la = Math.log10(lo), lb = Math.log10(hi);
    const pad = Math.max((lb - la) * 0.2, MIN_SPAN);
    glideTo(la - pad, lb + pad);
  }

  const showAll = () => glideTo(LOG_MIN, LOG_MAX);
  const panBy = (fraction) => setView(v.a + (v.b - v.a) * fraction, v.b + (v.b - v.a) * fraction);

  // The zoom buttons and keys: around the selected frequency when it is in view.
  // A press during an animation continues from where that animation is heading.
  function zoomBy(factor) {
    const from = goal || v;
    const sel = ui.sel != null ? ((Math.log10(ui.sel) - from.a) / (from.b - from.a)) * v.W : NaN;
    const x = sel > 0 && sel < v.W ? sel : v.W / 2;
    glideTo(...viewAround(from.a + (x / v.W) * (from.b - from.a), x, (from.b - from.a) * factor));
  }

  // ---------------------------------------------------------------- tooltip

  const rowAt = (y) => v.rows.find((r) => y < r.y + r.h);
  const bandLabelAt = (x, y) => v.bandLabels.find((l) => x >= l.x0 && x <= l.x1 && y >= l.y0 && y <= l.y1);

  // In the tables for the amateur service, but not opened for sending by the regulation.
  const allocated = (seg) => !!notOpened(seg);

  function describe(x, y) {
    const hz = v.hzAt(x), seg = findSeg(hz);
    const lane = v.lanes[v.tops.findIndex((t, i) => y >= t && y < t + v.lanes[i].h)];
    const lines = [];
    const named = bandLabelAt(x, y);
    if (named) return [named.band.name, [fmtRange(named.band.lower_hz, named.band.upper_hz)]];
    if (y < v.headH) {
      const row = rowAt(y);
      const here = row.bands.filter((q) => hz >= q.lo && hz < q.hi);
      return [row.label, here.length ? here.map((q) => `${q.abbr}${q.name ? `, ${q.name}` : ""}: ${fmtRange(q.lo, q.hi)}`) : ["Ikke navngitt her"]];
    }
    if (!lane) return [fmtFreq(v.snap(hz)), lines];
    if (lane.key === "regulation") {
      const r = rulesAt(seg).filter((q) => q.licence === ui.licence);
      if (r.length) lines.push(`${fmtRange(...r[0].regulation_band_hz)}: ${STATUS[r[0].status][0].toLowerCase()}, ${num(r[0].max_power_w)} ${r[0].power_reference === "e.i.r.p." ? "W e.i.r.p." : "W"}`);
      else if (rulesAt(seg).length) lines.push("Krever full lisens");
      else lines.push(...(allocated(seg) ? ["Tildelt amatørtjenesten i frekvenstabellene,", "men forskriften åpner ikke for sending her"] : ["Ikke åpent for radioamatører"]));
    } else if (lane.key === "exempt") {
      const all = exemptIn(hz), found = all.filter((p) => ui.exempt.has(p.group));
      for (const p of found.slice(0, 4)) lines.push(p.title + (p.limit ? `, ${p.limit}` : ""));
      if (found.length > 4) lines.push(`og ${found.length - 4} til`);
      if (!found.length) lines.push(all.length ? "Bare til formål som er skjult i visningen" : "Ingen generell tillatelse her");
    } else if (lane.key === "users") {
      const holders = [...new Set(licencesIn(hz).map((l) => `${l.holder}: ${l.use}`))];
      lines.push(...holders.slice(0, 4));
      if (holders.length > 4) lines.push(`og ${holders.length - 4} til`);
      const sea = seaAirIn(hz);
      // A named frequency counts when the pointer is within a few pixels of its line.
      const near = model.seaAir.points.filter((p) => Math.abs(v.xOf(p.hz) - x) <= 3);
      const fields = v.b - v.a < AIRPORT_SPAN ? model.airports.filter((a) => Math.abs(v.xOf(a.hz) - x) <= 3) : [];   // only while their ticks are drawn
      lines.push(...near.map((p) => `${fmtFreq(p.hz)}: ${p.use}`));
      lines.push(...fields.slice(0, 4).map((a) => `${a.published.replace(".", ",")}: ${a.what}, ${a.airport}`));
      if (fields.length > 4) lines.push(`og ${fields.length - 4} flyplassfrekvenser til`);
      lines.push(...new Set(sea.bands.map((b) => b.use)));
      if (!lines.length) lines.push("Ingen tillatelser i Nkoms oversikt her");
    } else if (lane.key === "plan") {
      const p = planAt(seg, hz).filter((q) => !q.plan);
      if (p.length) lines.push(...p.slice(0, 2).map((q) => `${PLAN_GROUPS[q.class][0]}${q.mode ? `: ${q.mode}` : ""}`));
      else lines.push("Ingen båndplan her");
    } else {
      const list = seg.allocations[lane.key];
      if (!list.length) lines.push("Ikke tildelt");
      for (const al of list) lines.push(model.services[al.service].nb + (al.status === "secondary" ? " (sekundær)" : ""));
      if (allocated(seg) && list.some((al) => model.services[al.service].class === "amateur")) lines.push("Forskriften åpner ikke for amatørsending her");
    }
    return [`${fmtFreq(v.snap(hz))}, ${lane.label}`, lines];
  }

  function placeTip(html, x, y) {
    tip.innerHTML = html;
    tip.hidden = false;
    tip.style.left = `${clamp(x + 14, 4, v.W - tip.offsetWidth - 4)}px`;
    tip.style.top = `${canvas.offsetTop + y + 16}px`;
  }

  function showTip(x, y) {
    if (!model.segs.length) return;
    const [head, lines] = describe(x, y);
    placeTip(`<strong>${esc(head)}</strong>${lines.map((l) => `<span>${esc(l)}</span>`).join("")}`, x, y);
  }

  const hideTip = () => { tip.hidden = true; };

  // ------------------------------------------------------------------ click

  // A click next to an amateur band that is only a few pixels wide picks the band.
  function narrowBandNear(x) {
    return model.bands.find((band) => {
      const x0 = v.xOf(band.lower_hz), x1 = v.xOf(band.upper_hz);
      return x1 - x0 < 8 && x >= x0 - 5 && x <= x1 + 5;
    });
  }

  function click(x, y) {
    const hz = v.hzAt(x);
    const label = bandLabelAt(x, y);
    if (label) return on.band(label.band);
    if (y < v.headH) {
      // On a band name: select that band, the narrowest if several overlap here.
      const row = rowAt(y);
      const level = Math.floor((y - row.y) / NAME_H);
      const here = row.bands.filter((q) => hz >= q.lo && hz < q.hi);
      const named = here.find((q) => q.level === level) || here[0];
      if (named) return on.range(Math.max(named.lo, MIN_HZ), named.hi);
    }
    const band = rulesAt(segFor(hz)).length ? null : narrowBandNear(x);
    if (band) on.range(band.lower_hz, band.upper_hz, band.name);
    else on.freq(v.snap(hz), false);
  }

  // A step with the arrow keys, keeping the new frequency in view.
  function step(hz) {
    on.freq(hz, true);
    const x = v.xOf(hz);
    if (x < 0 || x > v.W) setView(Math.log10(hz) - (v.b - v.a) / 2, Math.log10(hz) + (v.b - v.a) / 2);
  }

  attachInput(canvas, v, ui, {
    setView, setSpanAround, zoomAt, zoomBy, panBy, showAll, click, step,
    range: (lo, hi) => on.range(lo, hi),
    paint: draw.paint, showTip, hideTip,
    overLabel: (x, y) => !!bandLabelAt(x, y) || y < v.headH,
  });

  new ResizeObserver(draw.resize).observe(canvas);
  narrowScreen.addEventListener("change", () => { layout(); draw.resize(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw.renderBase);

  return {
    refresh: draw.renderBase,   // after the data or the licence changes
    retheme: draw.retheme,      // after the colours change
    relayout() { layout(); draw.resize(); },   // after ui.lanes or ui.markers changes
    paint: draw.paint,          // after the selection changes
    showRange,
    showAll,
    zoomBy,
    panBy,
    setDragMode(mode) { canvas.style.touchAction = mode === "select" ? "none" : "pan-y"; },
  };
}
