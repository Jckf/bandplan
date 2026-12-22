// Page wiring: lookup box, licence and drag-mode switches, band shortcuts,
// legend, footer and the address bar.

import { num, fmtDate, fmtFreq, fmtRange } from "./format.js";
import { model, load, parseQuery, segFor, rulesAt, bandAt, bandHash } from "./model.js";
import { searchNames, hitQuery } from "./search.js";
import { attachSuggest } from "./suggest.js";
import { SERVICE_GROUPS, PLAN_GROUPS, LANES, EXEMPT_COLOUR, EXEMPT_GROUPS, MARKERS, NARROW_SCREEN, WIDE_SCREEN } from "./palette.js";
import { createStrip } from "./strip.js";
import { renderDetail, renderError } from "./detail.js";

const $ = (id) => document.getElementById(id);

// What the spectrum shows until the visitor chooses otherwise.
const DEFAULT_LANES = ["norway", "users", "amateur", "exempt"];
// Lanes that have been merged into another: a choice saved under the old name counts for the new one.
const MERGED_LANES = { regulation: "amateur", plan: "amateur" };
const DEFAULT_MARKERS = ["itu"];

function savedFlag(name, fallback) {
  let saved = null;
  try { saved = localStorage.getItem(name); } catch { /* private mode */ }
  return saved == null ? fallback : saved === "1";
}

function savedKeys(name, items, fallback) {
  let saved = null;
  try { saved = localStorage.getItem(name); } catch { /* private mode */ }
  return new Set(saved == null ? fallback : saved.split(",").map((k) => (items === LANES && MERGED_LANES[k]) || k).filter((k) => items.some((it) => it.key === k)));
}

const ui = {
  sel: null,       // selected frequency in Hz
  range: null,     // or a selected range { lo, hi }
  search: null,    // or what a search by name found: { text, groups, notes }
  licence: "full",
  lanes: savedKeys("lanes", LANES, DEFAULT_LANES),           // which lanes the spectrum shows
  markers: savedKeys("markers", MARKERS, DEFAULT_MARKERS),   // and which rows of band names
  exempt: savedKeys("exempt", EXEMPT_GROUPS, EXEMPT_GROUPS.filter((gr) => gr.shown).map((gr) => gr.key)),   // and which kinds of licence-exempt use
  dragMode: window.matchMedia("(pointer: coarse)").matches ? "pan" : "select",
  autoZoom: savedFlag("autozoom", true),   // zoom to a range or band selected in the spectrum
};

const strip = createStrip($("strip"), $("tip"), ui, {
  // Steps with the arrow keys replace the address instead of adding to the history.
  freq: (hz, step) => selectFreq(hz, { push: !step }),
  range: (lo, hi, bandName) => {
    if (ui.autoZoom) strip.showRange(lo, hi);
    selectRange(lo, hi, { bandName });
  },
  band: (band) => (ui.autoZoom ? selectBand(band) : selectRange(band.lower_hz, band.upper_hz, { bandName: band.name })),
});

const narrow = () => window.matchMedia(NARROW_SCREEN).matches;

// After the selection changed. push adds a step to the browser history, so the
// back button returns to the previous selection; scroll brings the answer into
// view on narrow screens.
function update(hash, { push = true, scroll = false } = {}) {
  // An empty hash would leave the old one in the address, so name the page itself.
  const url = hash || location.pathname + location.search;
  if (location.hash !== hash) (push ? history.pushState : history.replaceState).call(history, null, "", url);
  markBands();
  strip.paint();
  renderDetail(ui, $("verdict"), $("detail"), strip.showRange);
  if (scroll && narrow()) $("verdict").scrollIntoView({ behavior: "smooth", block: "start" });
}

function selectFreq(hz, opts) {
  ui.sel = hz; ui.range = null; ui.search = null;
  update(`#${num(hz / 1e6)}`, opts);
}

function selectRange(lo, hi, { bandName, ...opts } = {}) {
  ui.sel = null; ui.range = { lo, hi }; ui.search = null;
  update(bandName ? `#${bandHash(bandName)}` : `#${num(lo / 1e6)}-${num(hi / 1e6)}`, opts);
}

// Back to how the page opens: nothing selected, the whole spectrum in view.
function reset(opts) {
  ui.sel = null; ui.range = null; ui.search = null;
  $("freq").value = "";
  $("lookup-error").hidden = true;
  strip.showAll();
  update("", opts);
  window.scrollTo(0, 0);
}

function selectBand(band, opts) {
  strip.showRange(band.lower_hz, band.upper_hz);
  selectRange(band.lower_hz, band.upper_hz, { bandName: band.name, ...opts });
}

// Zoom to the amateur band around a frequency, or to its surroundings.
function showAround(hz) {
  const band = bandAt(hz), seg = segFor(hz);
  if (band && rulesAt(seg).length) return strip.showRange(band.lower_hz, band.upper_hz);
  strip.showRange(Math.max(seg.lower_hz, hz * 0.9), Math.min(seg.upper_hz, hz * 1.1));
}

// Look up what was typed, or what the address says. From the address nothing
// is added to the history and the page does not scroll.
function go(text, fromHash) {
  const q = parseQuery(text);
  const err = $("lookup-error");
  if (fromHash) $("freq").value = text;   // so the field says what the page shows
  const opts = { push: !fromHash, scroll: !fromHash };
  if (!q) {
    // Not a frequency or a band: look for the text among the names.
    const found = searchNames(text);
    if (found.groups.length) {
      err.hidden = true;
      ui.sel = null; ui.range = null; ui.search = { text: text.trim(), ...found };
      return update(`#${encodeURIComponent(text.trim())}`, opts);
    }
    if (!fromHash) {
      err.textContent = "Fant ingenting. Skriv en frekvens som 145,500 (MHz) eller 7074 kHz, et område som 144-146, et bånd som 2 m, eller et navn som Værnes eller Telenor.";
      err.hidden = false;
    }
    return;
  }
  err.hidden = true;
  if (q.band) selectBand(q.band, opts);
  else if (q.range) { strip.showRange(...q.range); selectRange(...q.range, opts); }
  else { selectFreq(q.hz, opts); showAround(q.hz); }
}

// The band shortcuts are built once per licence choice, so a button keeps the
// keyboard focus when it is used; markBands only updates which one is pressed.
function renderBands() {
  $("bands").innerHTML = model.bands.map((b, i) => {
    const locked = ui.licence === "limited" && !b.limited;
    return `<button type="button" data-i="${i}"${locked ? ' class="locked" title="Krever full lisens"' : ""}>${b.name}</button>`;
  }).join("");
  markBands();
}

function markBands() {
  const inBand = (b) => (ui.range ? ui.range.lo >= b.lower_hz && ui.range.hi <= b.upper_hz
    : ui.sel != null && ui.sel >= b.lower_hz && ui.sel <= b.upper_hz);
  $("bands").querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", inBand(model.bands[+button.dataset.i])));
}

// What the colours and signs mean. The lanes and name rows are explained where they are chosen.
function renderLegend() {
  const sw = (c) => `<i style="background:${c}"></i>`;
  const items = (groups) => Object.values(groups).map(([n, c]) => `<li>${sw(c)}${n}</li>`).join("");
  const grey = SERVICE_GROUPS.other[1];
  $("legend").innerHTML = `
    <h3>Tjenester i ITU, CEPT og Nkom</h3>
    <ul>${items(SERVICE_GROUPS)}</ul>
    <ul><li>${sw(grey)}Primær</li><li><i class="hatch" style="background-color:${grey}"></i>Sekundær</li></ul>
    <h3>Amatør</h3>
    <ul class="signs">
      <li>${sw(SERVICE_GROUPS.amateur[1])}Øverst: åpent med lisensen du har valgt, med effekt og status</li>
      <li><i class="dashed"></i>Krever full lisens. Navnet på båndet er da nedtonet</li>
    </ul>
    <p>Nederst: anbefalt bruk etter båndplanen.</p>
    <ul>${items(PLAN_GROUPS)}</ul>
    <ul class="signs">
      <li><i class="dot"></i>Kanal fra NRRLs kanalplaner, vises når du zoomer inn</li>
      <li><i class="bar"></i>Enkeltfrekvens i båndplanen, vises når du zoomer inn</li>
    </ul>
    <h3>Brukere</h3>
    <ul class="signs">
      <li>${sw(SERVICE_GROUPS.mobile[1])}Øverst: hvem som har tillatelse, med farge etter tjeneste</li>
      <li>${sw(SERVICE_GROUPS.maritime[1])}Nederst: bånd for sjøfart og luftfart</li>
      <li><i class="bar"></i>Frekvens for nød, sikkerhet eller navigasjon</li>
      <li><i class="bar thin"></i>Flyplassfrekvens, vises når du zoomer inn</li>
    </ul>
    <h3>Fribruk</h3>
    <ul class="signs"><li>${sw(EXEMPT_COLOUR)}Uten egen tillatelse, i kategoriene du har valgt under laget</li></ul>`;
}

function renderSources() {
  const s = model.sources;
  $("data-age").textContent = `Nkoms frekvensplan er sist oppdatert ${fmtDate(s.nkom.table_updated)}. `
    + `Tabellene er hentet ${fmtDate(s.nkom.retrieved)}, forskriften om radioamatørvirksomhet er lest ${fmtDate(s.regulation.retrieved)} og fribruksforskriften ${fmtDate(s.licence_exempt.retrieved)}. `
    + "Båndplanenes utgaver står i detaljene for hver frekvens.";
}

// The title: back to how the page opens.
$("home").addEventListener("click", (e) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;   // let the browser open a new tab
  e.preventDefault();
  reset();
  e.currentTarget.blur();
});

// Suggestions while typing: what a frequency, range or band would look up, or
// the first hits of each kind for a name, with the whole list one row away.
// Hits with the same name are one row, so a holder of many ranges does not
// fill the list; the row leads to the first of them.
const SUGGEST_PER_KIND = 5;
function suggestions(text) {
  const q = parseQuery(text);
  if (q) {
    const [freq, title] = q.band ? [`${q.band.name}-båndet`, "Slå opp båndet"]
      : q.range ? [fmtRange(...q.range), "Slå opp området"] : [fmtFreq(q.hz), "Slå opp frekvensen"];
    return { sections: [{ name: "Frekvens", items: [{ freq, title, detail: "", q: text }] }] };
  }
  const { groups } = searchNames(text);
  const total = groups.reduce((n, g) => n + g.hits.length, 0);
  let shown = 0;
  const sections = groups.map((g) => {
    const named = new Map();
    for (const h of g.hits) named.set(`${h.title}|${h.detail}`, [...(named.get(`${h.title}|${h.detail}`) || []), h]);
    const items = [...named.values()].slice(0, SUGGEST_PER_KIND).map((same) => {
      const [h] = same;
      shown += 1;
      const rest = same.length - 1, kinds = h.lo === h.hi ? ["frekvens", "frekvenser"] : ["område", "områder"];
      const more = rest ? `og ${rest} ${kinds[rest > 1 ? 1 : 0]} til` : "";
      return { freq: h.lo === h.hi ? fmtFreq(h.lo) : fmtRange(h.lo, h.hi), title: h.title, detail: [h.detail, more].filter(Boolean).join(", "), q: hitQuery(h) };
    });
    return { name: g.name, items };
  });
  return { sections, all: total > shown ? { text: `Vis alle ${total} treff`, q: text } : null };
}
const suggest = attachSuggest($("freq"), $("suggest"), { find: suggestions, choose: (q) => go(q, false) });

$("lookup").addEventListener("submit", (e) => { e.preventDefault(); suggest.close(); go($("freq").value, false); });
// The message lies over the controls below, so it goes away as soon as the text is changed.
$("freq").addEventListener("input", () => { $("lookup-error").hidden = true; });

document.querySelectorAll('input[name="licence"]').forEach((r) => r.addEventListener("change", () => {
  ui.licence = r.value;
  renderBands();
  strip.refresh();
  renderDetail(ui, $("verdict"), $("detail"), strip.showRange);
}));

document.querySelectorAll('input[name="drag"]').forEach((r) => {
  r.checked = r.value === ui.dragMode;
  r.addEventListener("change", () => { ui.dragMode = r.value; strip.setDragMode(r.value); });
});
strip.setDragMode(ui.dragMode);

$("auto-zoom").checked = ui.autoZoom;
$("auto-zoom").addEventListener("change", (e) => {
  ui.autoZoom = e.target.checked;
  try { localStorage.setItem("autozoom", ui.autoZoom ? "1" : "0"); } catch { /* private mode */ }
});

// Everything the page remembers between visits. Forgetting it and loading the
// page again shows it as on a first visit; what is selected stays, as it is in the address.
const SAVED = ["lanes", "markers", "exempt", "autozoom", "theme"];
$("reset-settings").addEventListener("click", () => {
  try { for (const name of SAVED) localStorage.removeItem(name); } catch { /* private mode */ }
  location.reload();
});

document.addEventListener("themechange", () => strip.retheme());

// One row per lane, name source or kind of licence-exempt use: a checkbox, its name and what it shows.
// The choice is remembered under storageKey.
function renderPicker(box, items, chosen, storageKey) {
  box.insertAdjacentHTML("beforeend", items.map((it) =>
    `<label><input type="checkbox" value="${it.key}"${chosen.has(it.key) ? " checked" : ""}><b>${it.label}</b><span>${it.what}</span></label>`).join(""));
  box.addEventListener("change", (e) => {
    if (e.target.closest(".pick, .subpick") !== box) return;   // a choice in a list folded into this one
    if (e.target.checked) chosen.add(e.target.value); else chosen.delete(e.target.value);
    try { localStorage.setItem(storageKey, [...chosen].join(",")); } catch { /* private mode */ }
    strip.relayout();
  });
}

// The examples on the empty page.
$("detail").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-q]");
  if (b) go(b.dataset.q, false);
});

$("bands").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) selectBand(model.bands[+b.dataset.i], { scroll: true });
});

$("zoom-in").addEventListener("click", () => strip.zoomBy(0.5));
$("zoom-out").addEventListener("click", () => strip.zoomBy(2));
$("zoom-all").addEventListener("click", () => strip.showAll());
$("pan-left").addEventListener("click", () => strip.panBy(-0.25));
$("pan-right").addEventListener("click", () => strip.panBy(0.25));

// The address decides the selection: on load, and when the visitor goes back or forward.
function fromAddress() {
  let text = location.hash.slice(1);
  try { text = decodeURIComponent(text); } catch { /* a stray % in the address: take it as written */ }
  if (text) go(text, true);
  else if (ui.sel != null || ui.range || ui.search) reset({ push: false });
}
window.addEventListener("popstate", fromAddress);

// The service worker serves the saved copy first and fetches a fresh one
// behind it. When the fresh one differs it says so, and we offer a reload.
// Not on a local preview: there the saved copy would lag one reload behind the
// files being edited, so any worker and its cache are removed instead. Add
// ?sw to the address to try the worker locally.
const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) && !new URLSearchParams(location.search).has("sw");
if ("serviceWorker" in navigator && local) {
  navigator.serviceWorker.getRegistrations().then((all) => all.forEach((r) => r.unregister())).catch(() => {});
  if ("caches" in window) caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => {});
} else if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data && e.data.type === "updated") $("update").hidden = false;
  });
}
$("reload").addEventListener("click", () => location.reload());

// The side panel with what to show and what it means. On wide screens the page
// makes room for it and stays in use, so a choice shows at once. Elsewhere it
// lies over the page, and the page behind is out of reach until it is closed.
const roomy = window.matchMedia(WIDE_SCREEN);
function coverPage() {
  const cover = !$("panel").hidden && !roomy.matches;
  for (const el of document.body.children) if (el.id !== "panel" && el.tagName !== "SCRIPT") el.inert = cover;
}
function showPanel(open) {
  $("panel").hidden = !open;
  $("view-toggle").setAttribute("aria-expanded", open);
  document.body.classList.toggle("panel-open", open);
  coverPage();
  (open ? $("panel") : $("view-toggle")).focus();
}
roomy.addEventListener("change", coverPage);
$("view-toggle").addEventListener("click", () => showPanel($("panel").hidden));
$("panel-close").addEventListener("click", () => showPanel(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("panel").hidden) showPanel(false); });

renderPicker($("lanes"), LANES, ui.lanes, "lanes");
renderPicker($("markers"), MARKERS, ui.markers, "markers");
// What the licence-exempt lane shows is chosen under that lane, in a list that is folded away until asked for.
$("lanes").querySelector('input[value="exempt"]').closest("label").insertAdjacentHTML("afterend",
  '<details class="subpick" id="exempt-groups"><summary>Kategorier</summary></details>');
renderPicker($("exempt-groups"), EXEMPT_GROUPS, ui.exempt, "exempt");
renderLegend();
renderDetail(ui, $("verdict"), $("detail"), strip.showRange);
load("data/bandplan.json").then(() => {
  renderBands();
  renderSources();
  strip.refresh();
  fromAddress();
}, () => renderError($("detail")));
