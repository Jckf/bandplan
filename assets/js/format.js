// Text and number formatting. Norwegian conventions: decimal comma, and the
// units radio amateurs and the regulation use for each part of the spectrum.

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const esc = (s) => String(s).replace(/[&<>"]/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function num(v, decimals) {
  const s = decimals == null ? String(+v.toPrecision(10)) : v.toFixed(decimals);
  return s.replace(".", ",");
}

// kHz below 30 MHz, MHz below 10 GHz, GHz above: as in the regulation.
export function freqUnit(hz) {
  if (hz >= 10e9) return [1e9, "GHz"];
  if (hz >= 30e6) return [1e6, "MHz"];
  if (hz >= 1e3) return [1e3, "kHz"];
  return [1, "Hz"];
}

// Plain magnitude, for widths, bandwidths and the zoomed-out scale.
export function sizeUnit(hz) {
  if (hz >= 1e9) return [1e9, "GHz"];
  if (hz >= 1e6) return [1e6, "MHz"];
  if (hz >= 1e3) return [1e3, "kHz"];
  return [1, "Hz"];
}

export function fmtFreq(hz, decimals) {
  const [u, name] = freqUnit(hz);
  return `${num(hz / u, decimals)} ${name}`;
}

export function fmtRange(lo, hi) {
  const [u, name] = freqUnit(hi);
  return `${num(lo / u)}–${num(hi / u)} ${name}`;
}

export function fmtSize(hz, decimals) {
  const [u, name] = sizeUnit(hz);
  return `${num(hz / u, decimals)} ${name}`;
}

// A narrow range reads better as a channel: its centre frequency and width,
// then the edges. A wide one as its edges and width.
const CHANNEL_MAX_HZ = 2e6;
export function fmtChannel(lo, hi) {
  const width = fmtSize(hi - lo);
  return hi - lo <= CHANNEL_MAX_HZ
    ? `${fmtFreq((lo + hi) / 2)}, ${width} båndbredde (${fmtRange(lo, hi)})`
    : `${fmtRange(lo, hi)}, ${width} bredt`;
}

export function fmtDate(iso) {
  return iso.split("-").reverse().join(".");
}

export function listAnd(items) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} og ${items[items.length - 1]}`;
}
