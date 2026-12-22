// Pointer, wheel and keyboard handling for the spectrum.

import { clamp } from "./format.js";
import { MIN_HZ, MAX_HZ } from "./model.js";

const FULL_SPAN = Math.log10(MAX_HZ / MIN_HZ);
// Wheel events this close together are one turn of the wheel or one swipe.
const PAGE_SCROLL_MS = 400;

/**
 * v: the shared view state. ui: { sel, range, dragMode } owned by the page.
 * act: what the input can ask for: setView, zoomAt, zoomBy, panBy, showAll,
 * click(x, y), range(lo, hi), step(hz), paint, showTip(x, y), hideTip,
 * overLabel(x, y): whether the point is on a name that can be clicked.
 */
export function attachInput(canvas, v, ui, act) {
  const pointers = new Map();
  let drag = null, pinch = null, moved = false, saved = null;

  // Dragging the scale always pans. Dragging the lanes selects a range or
  // pans, depending on ui.dragMode.
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e.offsetX);
    moved = false;
    act.hideTip();
    if (pointers.size === 1) {
      const mode = e.offsetY < v.axisTop && ui.dragMode === "select" ? "select" : "pan";
      drag = { x: e.offsetX, y: e.offsetY, a: v.a, b: v.b, mode, hz: v.hzAt(e.offsetX) };
      saved = { sel: ui.sel, range: ui.range };
    } else if (pointers.size === 2) {
      const [p, q] = [...pointers.values()];
      pinch = { d: Math.abs(p - q) || 1, mid: (p + q) / 2, a: v.a, b: v.b };
      if (drag && drag.mode === "select") { ui.sel = saved.sel; ui.range = saved.range; }
      drag = null;
    }
  });

  function draggedRange(start, x) {
    const f0 = v.snap(start.hz), f1 = v.snap(v.hzAt(clamp(x, 0, v.W)));
    return f0 === f1 ? null : { lo: Math.min(f0, f1), hi: Math.max(f0, f1) };
  }

  canvas.addEventListener("pointermove", (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, e.offsetX);
    if (pinch && pointers.size === 2) {
      const [p, q] = [...pointers.values()];
      const span = (pinch.b - pinch.a) * (pinch.d / (Math.abs(p - q) || 1));
      const pivot = pinch.a + (pinch.mid / v.W) * (pinch.b - pinch.a);
      const mid = (p + q) / 2;
      moved = true;
      return act.setSpanAround(pivot, mid, span);
    }
    if (drag && pointers.size === 1) {
      const dx = e.offsetX - drag.x;
      if (Math.abs(dx) > 4) moved = true;
      if (moved && drag.mode === "pan") {
        canvas.classList.add("dragging");
        const shift = (dx / v.W) * (drag.b - drag.a);
        return act.setView(drag.a - shift, drag.b - shift);
      }
      if (moved) {
        ui.sel = null; v.hover = null;
        ui.range = draggedRange(drag, e.offsetX);
        return act.paint();
      }
    }
    if (e.pointerType === "mouse" && !pointers.size) {
      canvas.style.cursor = act.overLabel(e.offsetX, e.offsetY) ? "pointer" : e.offsetY >= v.axisTop || ui.dragMode === "pan" ? "grab" : "";
      v.hover = v.hzAt(e.offsetX);
      act.paint();
      act.showTip(e.offsetX, e.offsetY);
    }
  });

  function endPointer(e) {
    const single = pointers.size === 1 && pointers.has(e.pointerId);
    const start = drag;
    pointers.delete(e.pointerId);
    canvas.classList.remove("dragging");
    if (pointers.size < 2) pinch = null;
    if (!pointers.size) drag = null;
    if (!single || !start) return;
    if (e.type === "pointerup" && !moved) return act.click(e.offsetX, start.y);
    if (start.mode !== "select" || !moved) return;
    const r = e.type === "pointerup" ? draggedRange(start, e.offsetX) : null;
    if (r) return act.range(r.lo, r.hi);
    ui.sel = saved.sel; ui.range = saved.range;   // cancelled, or collapsed to nothing
    act.paint();
  }
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("pointerleave", () => { v.hover = null; act.hideTip(); act.paint(); });

  // The wheel zooms at the pointer, as on a map (a trackpad pinch arrives as
  // Ctrl with the wheel); sideways or Shift with the wheel pans. The page
  // scrolls instead when the turn began outside the spectrum and the spectrum
  // only passed under the pointer, and when there is nothing more to zoom out to.
  let pageScrolled = -Infinity;
  window.addEventListener("wheel", (e) => { if (e.target !== canvas) pageScrolled = e.timeStamp; }, { passive: true });
  canvas.addEventListener("wheel", (e) => {
    const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    if (!sideways && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      if (e.timeStamp - pageScrolled < PAGE_SCROLL_MS) { pageScrolled = e.timeStamp; return; }
      if (e.deltaY > 0 && v.b - v.a >= FULL_SPAN - 1e-9) return;
    }
    e.preventDefault();
    act.hideTip();
    if (sideways || e.shiftKey) return act.panBy((e.deltaX || e.deltaY) / v.W);
    act.zoomAt(e.offsetX, Math.exp(clamp(e.deltaY, -120, 120) * 0.0022));
  }, { passive: false });

  // Arrow keys move the selected frequency, Shift+arrows pan, + and - zoom.
  canvas.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const dir = e.key === "ArrowLeft" ? -1 : 1;
      if (e.shiftKey) act.panBy(0.1 * dir);
      else {
        const from = ui.sel != null ? ui.sel : v.hzAt(v.W / 2);
        let to = v.snap(v.hzAt(clamp(v.xOf(from), 0, v.W) + dir * Math.max(v.W / 100, 4)));
        if (to === from) to = v.hzAt(v.xOf(from) + dir * 8);
        act.step(clamp(to, MIN_HZ, MAX_HZ));
      }
    } else if (e.key === "+" || e.key === "=") act.zoomBy(0.6);
    else if (e.key === "-") act.zoomBy(1 / 0.6);
    else if (e.key === "Home") act.showAll();
    else return;
    e.preventDefault();
  });
}
