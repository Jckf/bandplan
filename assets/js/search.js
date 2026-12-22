// The search by name, for text in the search field that is not a frequency,
// a range or an amateur band.

import { model, today, bandAt, licenceActive } from "./model.js";
import { PLAN_GROUPS } from "./palette.js";

// Search by name: airports and their units, licence holders and what they use
// the frequencies for, uses at sea and in the air, the amateur band plan and
// licence-exempt use. Every word must occur; "pmr446" also finds "PMR 446".
// An everyday name from the alias list also finds the holder it stands for.
// Returns { groups, notes }: groups of hits, each { title, detail, lo, hi }
// with lo === hi for a single frequency, and what the aliases say.
// What to look up for a hit: its frequency or range, in MHz.
export const hitQuery = (h) => (h.lo === h.hi ? String(h.lo / 1e6) : `${h.lo / 1e6}-${h.hi / 1e6}`);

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
    const title = lines.length ? lines.join("; ") : has(p.mode, PLAN_GROUPS[p.cls][0]) ? p.mode : null;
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
    ["Tillatelser", model.licences.filter((l) => licenceActive(l, day) && (alias(l) || has(l.holder, l.use, l.area)))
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
    ["Fribruk: uten egen tillatelse", model.exempt.filter((p) => has(p.title, p.text)).map((p) => {
      const all = p.ranges.length ? p.ranges.flat() : p.channels;
      return { title: p.title, detail: p.ref, lo: Math.min(...all), hi: Math.max(...all) };
    }).sort(byFreq)],
  ];
  return { groups: groups.filter(([, hits]) => hits.length).map(([name, hits]) => ({ name, hits })), notes: aliases.map((a) => a.says) };
}
