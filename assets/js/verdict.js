// Decides the answer shown for a frequency or a range. No DOM in here.

import { num, fmtDate, fmtRange, listAnd } from "./format.js";
import { segFor, segsIn, rulesAt, ruleActive, planAt, exemptIn, mergeIntervals, today } from "./model.js";
import { STATUS } from "./palette.js";

export const LICENCE = { full: "full lisens", limited: "begrenset lisens" };

export const powerUnit = (r) => (r.power_reference === "e.i.r.p." ? "W e.i.r.p." : "W");

export const LEVELS = {
  itu_region1: "ITUs tabell for Region 1",
  eca: "den europeiske tabellen",
  norway: "Nkoms frekvensplan",
};

// The allocation tables give the amateur service more than the regulation
// opens for sending. The build script marks those segments with a note; this
// is the note of a segment, if it has one, and what it says.
export const notOpened = (seg) => (seg.amateur ? seg.amateur.notes.find((n) => n.code === "not_opened") : undefined);
export function notOpenedText(note, where = "på denne frekvensen") {
  if (!note.levels.length) return `Bare amatørsatellittjenesten står i frekvenstabellene ${where}. Forskriften åpner ikke for sending.`;
  return `Amatørtjenesten står i ${listAnd(note.levels.map((l) => LEVELS[l]))} ${where}, men forskrift om radioamatørvirksomhet åpner bare deler av det som er tildelt, og ikke dette. Det er forskriften som gjelder.`;
}

const EXEMPT_HINT = " Noe utstyr kan likevel brukes uten egen tillatelse, se under.";
const NEEDS_LICENCE = " Annen bruk krever frekvenstillatelse fra Nkom.";

// Rules that are not in force on the day: either they start later or they have run out.
function dated(rules, day) {
  const next = rules.filter((r) => r.valid_from && r.valid_from > day).sort((p, q) => (p.valid_from < q.valid_from ? -1 : 1))[0];
  return next
    ? { answer: "Ikke åpent ennå", cls: "no", why: `Forskriften åpner for amatørsending her fra ${fmtDate(next.valid_from)}.` }
    : { answer: "Ikke lenger åpent", cls: "no", why: "Forskriftens åpning for amatørsending her har løpt ut." };
}

/**
 * { answer, cls, why } plus what it was decided from: seg, all (every rule on
 * the frequency), mine (rules for this licence) and plan (band plan segments).
 */
export function frequencyVerdict(hz, licence, day = today()) {
  const seg = segFor(hz);
  const all = rulesAt(seg);
  const mine = all.filter((r) => r.licence === licence);
  const plan = planAt(seg, hz);
  const facts = { seg, all, mine, plan };
  const now = mine.find((r) => ruleActive(r, day));

  if (now) {
    const reserved = plan.find((p) => p.class === "beacon" || p.class === "guard");
    let why = `${STATUS[now.status][0]} status, inntil ${num(now.max_power_w)} ${powerUnit(now)} med ${LICENCE[licence]}.`;
    if (reserved && reserved.class === "beacon")
      return { ...facts, answer: "Tillatt, men satt av til radiofyr", cls: "warn", why: `${why} Båndplanen setter av dette området til radiofyr, så unngå å sende her.` };
    if (reserved)
      return { ...facts, answer: "Tillatt, men satt av som vernebånd", cls: "warn", why: `${why} Båndplanen holder dette området ledig, så unngå å sende her.` };
    if (plan.length && plan[0].class === "satellite") why += " Båndplanen setter av området til satellittsamband.";
    return { ...facts, answer: "Du kan sende her", cls: "yes", why };
  }
  if (mine.length) return { ...facts, ...dated(mine, day) };
  if (all.some((r) => ruleActive(r, day)))
    return { ...facts, answer: "Krever full lisens", cls: "no", why: "Båndet er åpent for radioamatører, men ikke med begrenset lisens." };
  if (all.length) return { ...facts, ...dated(all, day) };
  const note = notOpened(seg);
  return { ...facts, answer: "Ikke åpent for radioamatører", cls: "no",
    why: `${note ? notOpenedText(note) : "Forskriften åpner ikke for amatørsending på denne frekvensen."}${exemptIn(hz).length ? EXEMPT_HINT : ""}${NEEDS_LICENCE}` };
}

/** { answer, cls, why } plus segs, mine and full (rules per licence, one per regulation band). */
export function rangeVerdict(lo, hi, licence, day = today()) {
  const segs = segsIn(lo, hi);
  const rulesOf = (which) => {
    const seen = new Map();
    for (const s of segs) for (const r of rulesAt(s))
      if (r.licence === which) seen.set(`${r.regulation_band_hz}|${r.valid_from || ""}`, r);
    return [...seen.values()].sort((p, q) => p.regulation_band_hz[0] - q.regulation_band_hz[0]);
  };
  const mine = rulesOf(licence), full = rulesOf("full");
  const facts = { segs, mine, full };
  const open = mergeIntervals(mine.filter((r) => ruleActive(r, day))
    .map((r) => [Math.max(r.regulation_band_hz[0], lo), Math.min(r.regulation_band_hz[1], hi)]));
  const covered = open.reduce((n, [x, y]) => n + (y - x), 0);

  if (covered >= hi - lo) return { ...facts, answer: "Du kan sende i hele området", cls: "yes", why: "" };
  if (covered > 0)
    return { ...facts, answer: "Du kan sende i deler av området", cls: "yes",
      why: `Åpent med ${LICENCE[licence]}: ${open.map((iv) => fmtRange(...iv)).join(", ")}.` };
  if (full.some((r) => ruleActive(r, day)))
    return { ...facts, answer: "Krever full lisens", cls: "no", why: "Området har amatørbånd, men ingen som er åpne med begrenset lisens." };
  if (full.length) return { ...facts, ...dated(full, day) };
  // The tables that name the amateur service anywhere in the range, in the order of LEVELS.
  const notes = segs.map(notOpened).filter(Boolean);
  const levels = Object.keys(LEVELS).filter((l) => notes.some((n) => n.levels.includes(l)));
  return { ...facts, answer: "Ikke åpent for radioamatører", cls: "no",
    why: `${notes.length ? notOpenedText({ levels }, "i dette området") : "Forskriften åpner ikke for amatørsending i dette området."}${exemptIn(lo, hi).length ? EXEMPT_HINT : ""}${NEEDS_LICENCE}` };
}
