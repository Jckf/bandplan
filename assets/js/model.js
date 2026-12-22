// The band plan data and questions asked of it. No DOM in here.

export const model = {
  segs: [],
  bands: [],        // amateur bands: { name, lower_hz, upper_hz, limited }
  services: {},     // ITU service name -> { nb, class }
  sources: {},
  rules: [],        // unique regulation rules
  licences: [],     // ranges of the licences in Nkom's list, widest first
  licenceSpans: [], // the same by range, for drawing: { lower_hz, upper_hz, licences }
  seaAir: { bands: [], points: [] },   // bands and single frequencies for sea and air
  airports: [],     // frequencies of airports: { hz, published, icao, airport, what, kind }
  aliases: [],      // everyday names for the search: { words, holder, says }
  planSegs: [],     // band plan segments, widest first
  planPoints: [],   // band plan entries on a single frequency
  channels: [],
  exempt: [],       // licence-exempt provisions that open a band or channels
  exemptMasks: [],  // ultra-wideband emission masks, which cover most of the spectrum
  exemptSpans: [],  // merged bands for drawing: { lo, hi, provisions }
  exemptConditions: [],
  zones: [],        // places where neither regulation applies in part of the spectrum
};

// The range the page covers: VLF to EHF. The tables go on to 3000 GHz, but
// nothing is allocated above 275 GHz.
export const MIN_HZ = 3e3;
export const MAX_HZ = 3e11;

// Today's date where the visitor is, as 2026-12-31.
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const ruleActive = (r, day = today()) =>
  (!r.valid_from || r.valid_from <= day) && (!r.valid_until || r.valid_until >= day);

// The IARU plans are in English and the NRRL plans in Norwegian. The page shows
// one wording; the data keeps what the source says.
// What a band plan part is for, as the search knows it. The legend has the same names.
const PLAN_KINDS = { cw: "telegrafi", narrow: "smalbånd digitalt", fm: "FM DV repeater", beacon: "radiofyr", satellite: "satellitt", tv: "amatør-TV" };

const MODE_NB = {
  "all modes": "Alle modulasjonstyper", "all mode": "Alle modulasjonstyper", "all modes (1)": "Alle modulasjonstyper",
  "cw": "Telegrafi", "narrow band modes": "Smalbånd", "cw, narrow band modes": "Telegrafi, smalbånd",
  "weak signal narrow band modes": "Smalbånd for svake signaler",
  "international beacon project": "Det internasjonale fyrprosjektet",
  "satellite links": "Satellittsamband", "guard channel": "Vernekanal",
};
export const modeNb = (mode) => (mode && MODE_NB[mode.toLowerCase()]) || mode;

export async function load(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const data = await r.json();
  model.segs = data.segments;
  model.bands = data.bands;
  model.services = data.services;
  model.sources = data.sources;
  model.zones = data.exclusion_zones;
  // Widest first, so a narrow licence or band is drawn on top of a wide one.
  const widestFirst = (p, q) => (q.upper_hz - q.lower_hz) - (p.upper_hz - p.lower_hz);
  model.licences = [...data.licences].sort(widestFirst);
  const spans = new Map();
  for (const l of model.licences) {
    const key = `${l.lower_hz}|${l.upper_hz}`;
    if (!spans.has(key)) spans.set(key, { lower_hz: l.lower_hz, upper_hz: l.upper_hz, licences: [] });
    spans.get(key).licences.push(l);
  }
  model.licenceSpans = [...spans.values()];
  model.seaAir = { bands: [...data.sea_air.bands].sort(widestFirst), points: data.sea_air.frequencies };
  model.airports = data.airports;
  model.aliases = data.search_aliases;
  const le = data.licence_exempt;
  model.exempt = le.provisions.filter((p) => p.kind !== "mask");
  model.exemptMasks = le.provisions.filter((p) => p.kind === "mask");
  model.exemptConditions = le.section_conditions;
  model.exemptSpans = exemptSpans(model.exempt);

  const rules = new Map(), plan = new Map(), chans = new Map();
  for (const s of data.segments) {
    const am = s.amateur;
    if (!am || !am.regulation) continue;
    for (const rule of am.regulation.rules) {
      const key = `${rule.licence}|${rule.regulation_band_hz}|${rule.valid_from || ""}`;
      if (!rules.has(key)) rules.set(key, { ...rule, lo: rule.regulation_band_hz[0], hi: rule.regulation_band_hz[1] });
    }
    const bp = am.band_plan;
    if (!bp) continue;
    for (const p of bp.segments) {
      p.mode = modeNb(p.mode);
      if (p.plan) continue;   // remarks from channel plans are not drawn
      const orig = p.plan_segment_hz || [p.lower_hz, p.upper_hz];
      const key = `${orig}|${p.mode}`;
      const e = plan.get(key);
      if (e) { e.lo = Math.min(e.lo, p.lower_hz); e.hi = Math.max(e.hi, p.upper_hz); }
      else plan.set(key, { lo: p.lower_hz, hi: p.upper_hz, mode: p.mode, usage: p.usage, cls: p.class });
    }
    for (const c of bp.channels || []) chans.set(`${c.frequency_hz}|${c.name}`, c);
  }
  model.rules = [...rules.values()];
  const all = [...plan.values()];
  model.planSegs = all.filter((p) => p.lo < p.hi).sort((x, y) => (y.hi - y.lo) - (x.hi - x.lo));
  model.planPoints = all.filter((p) => p.lo === p.hi);
  model.channels = [...chans.values()];
}

// Splits the spectrum at every edge of a licence-exempt band, so each span
// has one set of provisions. Neighbours with the same set are joined.
function exemptSpans(provisions) {
  const edges = [...new Set(provisions.flatMap((p) => p.ranges.flat()))].sort((a, b) => a - b);
  const spans = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const lo = edges[i], hi = edges[i + 1];
    const here = provisions.filter((p) => p.ranges.some((r) => r[0] <= lo && hi <= r[1]));
    if (!here.length) continue;
    const last = spans[spans.length - 1];
    if (last && last.hi === lo && last.provisions.length === here.length && here.every((p) => last.provisions.includes(p))) last.hi = hi;
    else spans.push({ lo, hi, provisions: here });
  }
  return spans;
}

export function findSeg(hz) {
  let lo = 0, hi = model.segs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (model.segs[mid].lower_hz <= hz) lo = mid; else hi = mid - 1;
  }
  return model.segs[lo];
}

const hasRules = (seg) => !!(seg.amateur && seg.amateur.regulation);

// A band's upper edge belongs to the band below it.
export function segFor(hz) {
  const seg = findSeg(hz);
  if (hz === seg.lower_hz && hz > 1 && !hasRules(seg)) {
    const below = findSeg(hz - 1);
    if (hasRules(below)) return below;
  }
  return seg;
}

export const segsIn = (lo, hi) => model.segs.filter((s) => s.lower_hz < hi && s.upper_hz > lo);

export const rulesAt = (seg) => (hasRules(seg) ? seg.amateur.regulation.rules : []);

export const bandAt = (hz) => model.bands.find((b) => hz >= b.lower_hz && hz <= b.upper_hz);

// Rules currently in force for a licence, as drawn in the "Amatør" lane.
export function activeRules(licence) {
  const day = today();
  return model.rules.filter((r) => r.licence === licence && ruleActive(r, day));
}

// Band plan segments covering a frequency, narrowest first.
export function planAt(seg, hz) {
  const bp = seg.amateur && seg.amateur.band_plan;
  if (!bp) return [];
  return bp.segments.filter((p) => p.lower_hz <= hz && hz <= p.upper_hz)
    .sort((a, b) => (a.upper_hz - a.lower_hz) - (b.upper_hz - b.lower_hz));
}

// A channel covers its stated bandwidth, or 12,5 kHz when the regulation gives none.
const channelHalf = (p) => (p.channel_bandwidth_hz || 12500) / 2;

const covers = (p, lo, hi) => p.ranges.some((r) => (lo === hi ? r[0] <= lo && lo <= r[1] : r[0] < hi && r[1] > lo))
  || p.channels.some((c) => c + channelHalf(p) >= lo && c - channelHalf(p) <= hi);

// Licence-exempt provisions touching a frequency (lo === hi) or a range.
export const exemptIn = (lo, hi = lo) => model.exempt.filter((p) => covers(p, lo, hi));
export const masksIn = (lo, hi = lo) => model.exemptMasks.filter((p) => covers(p, lo, hi));
export const conditionsFor = (section) => model.exemptConditions.filter((c) => c.section === section);

// Licences in Nkom's list that touch the range and have not expired.
export const licenceActive = (l, day = today()) => l.expires >= day;
export const licencesIn = (lo, hi = lo, day = today()) =>
  model.licences.filter((l) => l.lower_hz <= hi && l.upper_hz >= lo && licenceActive(l, day));

// Bands for sea and air that touch the range, and the single frequencies in it.
// For one frequency, a named frequency within a channel's width counts.
export function seaAirIn(lo, hi = lo) {
  const slack = lo === hi ? (lo < 30e6 ? 500 : 12500) : 0;
  return {
    bands: model.seaAir.bands.filter((b) => b.lower_hz <= hi && b.upper_hz >= lo),
    points: model.seaAir.points.filter((p) => p.hz >= lo - slack && p.hz <= hi + slack),
  };
}

// Airport frequencies in the range. The AIP prints voice channels by name,
// up to 5 kHz from the frequency itself (118.305 is on 118.3 MHz), so for one
// frequency those within 5 kHz count.
export function airportsIn(lo, hi = lo) {
  const slack = lo === hi ? 5000 : 0;
  return model.airports.filter((a) => a.hz >= lo - slack && a.hz <= hi + slack);
}

export const zonesIn = (lo, hi = lo) => model.zones.filter((z) => z.lower_hz <= hi && z.upper_hz >= lo);

export function mergeIntervals(list) {
  const out = [];
  for (const [lo, hi] of [...list].sort((p, q) => p[0] - q[0])) {
    if (out.length && lo <= out[out.length - 1][1]) out[out.length - 1][1] = Math.max(out[out.length - 1][1], hi);
    else out.push([lo, hi]);
  }
  return out;
}

// "145,500", "7074 kHz", "144-146", "2 m" -> { hz } | { range } | { band } | null
export function parseQuery(text) {
  const t = text.trim();
  if (!t) return null;
  const key = (s) => s.toLowerCase().replace(/\s+/g, "").replace(".", ",");
  const band = model.bands.find((b) => key(b.name) === key(t).replace(/meter$/, "m"));
  if (band) return { band };
  const units = { hz: 1, khz: 1e3, mhz: 1e6, ghz: 1e9 };
  const flat = t.toLowerCase().replace(/\s+/g, "").replace(/,/g, ".");
  const r = flat.match(/^(\d+(?:\.\d+)?)[-–](\d+(?:\.\d+)?)(hz|khz|mhz|ghz)?$/);
  if (r) {
    const u = units[r[3] || "mhz"], lo = parseFloat(r[1]) * u, hi = parseFloat(r[2]) * u;
    return lo >= 1 && hi > lo && hi <= MAX_HZ ? { range: [lo, hi] } : null;
  }
  const m = flat.match(/^(\d+(?:\.\d+)?)(hz|khz|mhz|ghz)?$/);
  if (!m) return null;
  const hz = parseFloat(m[1]) * units[m[2] || "mhz"];
  return hz >= 1 && hz <= MAX_HZ ? { hz } : null;
}

// Search by name: airports and their units, licence holders and what they use
// the frequencies for, uses at sea and in the air, the amateur band plan and
// licence-exempt use. Every word must occur; "pmr446" also finds "PMR 446".
// An everyday name from the alias list also finds the holder it stands for.
// Returns { groups, notes }: groups of hits, each { title, detail, lo, hi }
// with lo === hi for a single frequency, and what the aliases say.
export function searchNames(text, day = today()) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const squashed = words.join("");
  if (squashed.length < 2) return { groups: [], notes: [] };
  const aliases = model.aliases.filter((a) => words.length === 1 && a.words.includes(words[0]));
  const alias = (l) => aliases.some((a) => l.holder_filed.includes(a.holder) && (!a.use || a.use === l.use));
  const bandName = (lo) => { const b = bandAt(lo); return b ? `${b.name}-båndet` : ""; };
  // A band plan part matches on a line of its usage, else on its mode or kind.
  const planHit = (p) => {
    const lines = [].concat(p.usage || []).filter((line) => has(line));
    const title = lines.length ? lines.join("; ") : has(p.mode, PLAN_KINDS[p.cls]) ? p.mode : null;
    return title && { title, detail: bandName(p.lo), lo: p.lo, hi: p.hi };
  };
  const has = (...fields) => {
    const texts = fields.filter(Boolean).map((f) => f.toLowerCase());
    const hay = texts.join(" ");
    // Without spaces only for names with a number in them, and within one field,
    // or letters from two neighbouring words would make up a hit.
    return words.every((w) => hay.includes(w)) || (/\d/.test(squashed) && texts.some((t) => t.replace(/\s+/g, "").includes(squashed)));
  };
  const byFreq = (p, q) => p.lo - q.lo || p.hi - q.hi;
  const groups = [
    ["Flyplasser", model.airports.filter((a) => has(a.airport, a.icao, a.what))
      // Per airport, with voice ahead of the navigation aids.
      .sort((p, q) => p.airport.localeCompare(q.airport, "nb") || (p.kind === "voice" ? 0 : 1) - (q.kind === "voice" ? 0 : 1) || p.hz - q.hz)
      .map((a) => ({ title: `${a.airport}: ${a.what}`, detail: "", lo: a.hz, hi: a.hz }))],
    ["Tillatelser", model.licences.filter((l) => l.expires >= day && (alias(l) || has(l.holder, l.use, l.area)))
      .map((l) => ({ title: l.holder, detail: l.use, lo: l.lower_hz, hi: l.upper_hz })).sort(byFreq)],
    ["Sjøfart og luftfart", [
      ...model.seaAir.points.filter((p) => has(p.use)).map((p) => ({ title: p.use, detail: "", lo: p.hz, hi: p.hz })),
      ...model.seaAir.bands.filter((b) => has(b.use)).map((b) => ({ title: b.use, detail: "", lo: b.lower_hz, hi: b.upper_hz })),
    ].sort(byFreq)],
    ["Båndplan for radioamatører", [
      ...[...model.planSegs, ...model.planPoints].map(planHit).filter(Boolean),
      ...model.channels.filter((c) => has(c.name, c.section, c.mode, ...[].concat(c.usage || [])))
        .map((c) => ({ title: `${c.section}: ${c.name}`, detail: c.mode || "", lo: c.frequency_hz, hi: c.frequency_hz })),
    ].sort(byFreq)],
    ["Uten egen tillatelse", model.exempt.filter((p) => has(p.title, p.text)).map((p) => {
      const all = p.ranges.length ? p.ranges.flat() : p.channels;
      return { title: p.title, detail: p.ref, lo: Math.min(...all), hi: Math.max(...all) };
    }).sort(byFreq)],
  ];
  return { groups: groups.filter(([, hits]) => hits.length).map(([name, hits]) => ({ name, hits })), notes: aliases.map((a) => a.says) };
}

export const bandHash = (name) => name.toLowerCase().replace(/\s+/g, "");
