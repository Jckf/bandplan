// The answer and the detail blocks below the spectrum.

import { esc, num, fmtFreq, fmtRange, fmtSize, fmtDate, freqUnit, listAnd } from "./format.js";
import { model, exemptIn, masksIn, conditionsFor, zonesIn, licencesIn, seaAirIn, airportsIn } from "./model.js";
import { PLAN_GROUPS, STATUS } from "./palette.js";
import { frequencyVerdict, rangeVerdict, LICENCE, powerUnit } from "./verdict.js";

const LEVELS = {
  itu_region1: "ITUs tabell for Region 1",
  eca: "den europeiske tabellen",
  norway: "Nkoms frekvensplan",
};

// Both regulations leave out part of the spectrum around Ny-Ålesund.
const zoneNote = (lo, hi = lo) => zonesIn(lo, hi).map((z) =>
  ` Gjelder ikke innenfor ${z.radius_km} km fra ${esc(z.place)} sentrum på Svalbard (${fmtRange(z.lower_hz, z.upper_hz)}).`).join("");

const statusWord = (s) => STATUS[s][0].toLowerCase();
const capital = (s) => s[0].toUpperCase() + s.slice(1);

// Turns the build script's note codes into sentences.
function noteText(n) {
  if (n.code === "not_allocated") {
    if (n.level === "norway") return "Forskriften åpner for amatører her, men Nkoms frekvensplan har ingen tildeling til amatørtjenesten.";
    if (n.level === "eca") return "Dette er en norsk ordning. Amatørtjenesten står ikke i den europeiske tabellen her.";
    return "ITUs tabell for Region 1 har ingen tildeling til amatørtjenesten her. En fotnote for enkelte land kan likevel tillate det.";
  }
  if (n.code === "status_differs") {
    return `${capital(LEVELS[n.level])} har amatørtjenesten som ${statusWord(n.status)}, mens forskriften sier ${n.regulation.map(statusWord).join("/")}.`
      + (n.level === "norway" ? " Forskriften gjelder." : "");
  }
  if (n.code === "not_opened") {
    if (!n.levels.length) return "Bare amatørsatellittjenesten står i tabellene her. Forskriften åpner ikke for sending.";
    return `Amatørtjenesten står i ${listAnd(n.levels.map((l) => LEVELS[l]))}, men forskriften åpner ikke dette området for sending.`;
  }
  return "";
}

function ruleHtml(r, showLicence) {
  const [name, why] = STATUS[r.status];
  const period = r.valid_from ? `gjelder fra ${fmtDate(r.valid_from)}`
    : r.valid_until ? `gjelder til og med ${fmtDate(r.valid_until)}` : "";
  const head = [showLicence ? capital(LICENCE[r.licence]) : "", fmtRange(...r.regulation_band_hz), period].filter(Boolean).join(", ");
  return `<div class="rule"><h3>${esc(head)}</h3>
    <dl class="facts">
      <dt>Status</dt><dd>${name}<span class="expl">${why}</span></dd>
      <dt>Maks effekt</dt><dd>${num(r.max_power_w)} ${powerUnit(r)}${r.max_power_eme_ms_w ? `, ${num(r.max_power_eme_ms_w)} W for EME og MS` : ""}</dd>
      <dt>Maks båndbredde</dt><dd>${fmtSize(r.max_bandwidth_hz)}</dd>
    </dl>
    ${r.conditions.length ? `<ul class="plain">${r.conditions.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}</div>`;
}

function rulesBlock(title, rules, showLicence) {
  if (!rules.length) return "";
  const lo = Math.min(...rules.map((r) => r.regulation_band_hz[0])), hi = Math.max(...rules.map((r) => r.regulation_band_hz[1]));
  const sections = [...new Set(rules.map((r) => r.section))].join(" og ");
  return `<section class="block lead"><h2>${title}</h2>
    ${rules.map((r) => ruleHtml(r, showLicence)).join("")}
    <p class="src">Bindende. <a href="${esc(model.sources.regulation.url)}">Forskrift om radioamatørvirksomhet</a> ${sections}. Ved forstyrrelser skal effekten ned til 100 W.${zoneNote(lo, hi)}</p></section>`;
}

function chainRow(title, sub, list) {
  const items = list.length ? list.map((al) => {
    const sv = model.services[al.service];
    const name = sv.class === "amateur" ? `<span class="am">${esc(sv.nb)}</span>` : esc(sv.nb);
    return `<span class="${al.status === "primary" ? "pri" : "sec"}">${name}${al.status === "secondary" ? " (sekundær)" : ""}</span>`;
  }).join(", ") : "Ikke tildelt";
  return `<tr><th>${title}<span>${sub}</span></th><td>${items}</td></tr>`;
}

function chainBlock(title, pick, note) {
  return `<section class="block"><h2>${title}</h2>
    <table class="chain">${chainRow("Nkom", "Norge", pick("norway"))}</table>
    <p class="src">${note}</p>
    <details class="compare"><summary>Sammenlign med ITU og CEPT</summary>
      <table class="chain">
        ${chainRow("ITU", "Region 1", pick("itu_region1"))}
        ${chainRow("CEPT", "Europa", pick("eca"))}
      </table></details></section>`;
}

// ---- Licence-exempt use (fribruksforskriften) ----

const tableHtml = (rows) => `<div class="tablewrap"><table class="grid">${rows.map((r, i) =>
  `<tr>${r.map((c) => (i === 0 ? `<th>${esc(c)}</th>` : `<td${r.length === 1 ? ' colspan="9"' : ""}>${esc(c)}</td>`)).join("")}</tr>`).join("")}</table></div>`;

const exemptFreqs = (p, lo = 0, hi = Infinity) => {
  const near = p.ranges.filter((r) => r[1] >= lo && r[0] <= hi);
  if (near.length) return near.map((r) => fmtRange(...r)).join(", ");
  if (p.ranges.length) return p.ranges.map((r) => fmtRange(...r)).join(", ");
  const half = (p.channel_bandwidth_hz || 12500) / 2;
  const chans = p.channels.filter((c) => c + half >= lo && c - half <= hi);
  return (chans.length ? chans : p.channels).slice(0, 6).map((c) => fmtFreq(c)).join(", ") + (p.channels.length > 6 && !chans.length ? " …" : "");
};

// One provision: what it is for and its headline limit, with the regulation's wording folded away.
function provisionHtml(p, lo, hi, nested = false) {
  const conds = conditionsFor(p.section);
  const facts = `${exemptFreqs(p, lo, hi)}${p.limit ? `, inntil ${esc(p.limit)}` : ""}${p.requires_registration ? ", må registreres hos Nkom" : ""}`;
  return `<details class="provision"><summary>${nested ? facts : `<b>${esc(p.title)}</b><span>${facts}</span>`}</summary>
    ${p.intro ? `<p>${esc(p.intro)}</p>` : ""}
    <p>${p.letter ? `${esc(p.letter)}. ` : ""}${esc(p.text)}</p>
    ${p.list ? `<ul class="plain">${p.list.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}
    ${(p.tables || []).map(tableHtml).join("")}
    ${(p.footnotes || []).map((f) => `<p class="src">Fotnote: ${esc(f)}</p>`).join("")}
    ${conds.length ? `<p class="src">Resten av ${esc(p.section)} gjelder også:</p>${conds.map((c) =>
      `${c.text ? `<p class="src">${c.paragraph ? `(${c.paragraph}) ` : ""}${esc(c.text)}</p>` : ""}${c.list ? `<ul class="plain src">${c.list.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}${(c.tables || []).map(tableHtml).join("")}`).join("")}` : ""}
    <p class="src">Fribruksforskriften ${esc(p.ref)}.</p></details>`;
}

// Provisions with the same heading in the regulation are shown as one line that opens.
function groupHtml(title, list, lo, hi) {
  if (list.length === 1) return provisionHtml(list[0], lo, hi);
  const sorted = [...list].sort((a, b) => (a.ranges[0] || a.channels)[0] - (b.ranges[0] || b.channels)[0]);
  return `<details class="provision"><summary><b>${esc(title)}</b><span>${list.length} bestemmelser med ulike delbånd og grenser</span></summary>
    ${sorted.map((p) => provisionHtml(p, lo, hi, true)).join("")}</details>`;
}

const EXEMPT_MAX = 40;

function exemptBlock(lo, hi = lo) {
  const found = exemptIn(lo, hi);
  // The ultra-wideband masks alone are not worth a block: they cover most of the spectrum.
  if (!found.length) return "";
  const masks = masksIn(lo, hi);
  const src = model.sources.licence_exempt;
  const point = lo === hi;
  const groups = new Map();
  for (const p of found) groups.set(p.title, [...(groups.get(p.title) || []), p]);
  const sorted = [...groups].sort((a, b) => a[0].localeCompare(b[0], "nb"));
  const uwb = masks.length ? `<p class="src">I tillegg tillater ${esc(listAnd([...new Set(masks.map((m) => m.section))]))} ultrabredbåndsutstyr (UWB) med svært lav effekt over store deler av spekteret.</p>` : "";
  return `<section class="block"><h2>Fribruk: uten egen tillatelse</h2>
    <p>${point ? "På denne frekvensen" : "I dette området"} kan hvem som helst bruke utstyr som oppfyller kravene, til formålene under, uten lisens. Klikk på en linje for å se vilkårene.</p>
    ${sorted.slice(0, EXEMPT_MAX).map(([title, list]) => groupHtml(title, list, point ? 0 : lo, point ? Infinity : hi)).join("")}
    ${sorted.length > EXEMPT_MAX ? `<p class="src">Viser ${EXEMPT_MAX} av ${sorted.length} formål. Velg et smalere område for å se resten.</p>` : ""}
    ${uwb}
    <p class="src">Bindende. <a href="${esc(src.url)}">Fribruksforskriften</a>, sist endret ved ${esc(src.last_amended || "")}. Tekst fra Lovdata. Bruken er ikke beskyttet mot forstyrrelser, og dette er ikke amatørradio: amatørlisensen gir ingen ekstra rettigheter her.${zoneNote(lo, hi)}</p></section>`;
}

// Who holds licences here in Nkom's list, and what sea and air use the
// frequencies for. Open when the list is short.
const DIRECTION = { up: " (opplink)", down: " (nedlink)" };
// Nkom lists a date far ahead where a licence has no end.
const until = (l) => (l.expires >= "2090" ? "uten sluttdato" : `til ${fmtDate(l.expires)}`);

// The abbreviations the AIP uses for an airport's units and aids, explained
// where one of them is shown.
const AIR_TERMS = [
  [/\bTWR\b/, "TWR: tårn"], [/\bAPP\b/, "APP: innflyging"], [/\bSMC\b/, "SMC: bakkekontroll"], [/\bCLR\b/, "CLR: klarering"],
  [/\bATIS\b/, "ATIS: automatisk flyplassinformasjon"], [/\bAFIS\b/, "AFIS: flygeinformasjon fra flyplassen"],
  [/\bLOC\b/, "LOC: retningssender i ILS"], [/\bGP\b/, "GP: glidebane i ILS"], [/\bVOR\b/, "VOR: retningsfyr"],
  [/\bDME\b/, "DME: avstandsmåler"], [/\bNDB\b/, "NDB: rundstrålende radiofyr"], [/(^|: )L /, "L: radiofyr ved rullebanen"],
  [/\bRWY\b/, "RWY: rullebane"],
];
function airTerms(texts) {
  const used = AIR_TERMS.filter(([re]) => texts.some((t) => re.test(t))).map(([, says]) => says);
  return used.length ? `<p class="src">${used.join(". ")}.</p>` : "";
}
function usersBlock(lo, hi = lo) {
  const licences = licencesIn(lo, hi).sort((p, q) => p.lower_hz - q.lower_hz || p.holder.localeCompare(q.holder, "nb"));
  const { bands, points } = seaAirIn(lo, hi);
  // Airports: one line each, with their frequencies in the range.
  const byAirport = new Map();
  for (const a of airportsIn(lo, hi)) byAirport.set(a.icao, [...(byAirport.get(a.icao) || []), a]);
  const fields = [...byAirport.values()].sort((p, q) => p[0].airport.localeCompare(q[0].airport, "nb")).map((list) =>
    `<li><b>${esc(list[0].airport)}</b> (${esc(list[0].icao)}): ${list.map((a) => `${esc(a.what)} ${esc(a.published.replace(".", ","))}`).join("; ")}</li>`).join("");
  if (!licences.length && !bands.length && !points.length && !fields) return "";
  const where = (l) => (l.national ? "hele landet" : l.area || "deler av landet");
  const byHolder = new Map();
  for (const l of licences) byHolder.set(l.holder, [...(byHolder.get(l.holder) || []), l]);
  const holders = [...byHolder].map(([holder, list]) => `<li><b>${esc(holder)}</b><ul class="plain">${list.map((l) =>
    `<li>${fmtRange(l.lower_hz, l.upper_hz)}${DIRECTION[l.direction] || ""}: ${esc(l.use)}, ${esc(where(l))}, ${until(l)}</li>`).join("")}</ul></li>`).join("");
  const sea = [
    ...points.map((p) => `<li><b>${fmtFreq(p.hz)}</b>: ${esc(p.use)} <span class="ref">ITU ${esc(p.footnote)}</span></li>`),
    ...bands.map((b) => `<li>${fmtRange(b.lower_hz, b.upper_hz)}: ${esc(b.use)}</li>`),
  ].join("");
  const count = byHolder.size + points.length + bands.length + byAirport.size;
  return `<details class="block users"${count <= 6 ? " open" : ""}><summary>Tillatelser og faste frekvenser</summary>
    ${holders ? `<h3>Tillatelser</h3><ul class="plain">${holders}</ul>` : ""}
    ${sea ? `<h3>Sjøfart og luftfart</h3><ul class="plain">${sea}</ul>` : ""}
    ${fields ? `<h3>Flyplasser</h3><ul class="plain">${fields}</ul>${airTerms([...byAirport.values()].flat().map((a) => a.what))}` : ""}
    <p class="src">Tillatelsene er fra <a href="${esc(model.sources.licences.url)}">Nkoms oversikt</a>, hentet ${fmtDate(model.sources.licences.retrieved)}. Den har ikke alle tillatelser i Norge. Bånd for sjøfart og luftfart er fra Nkoms frekvensplan, og enkeltfrekvensene fra ITUs radioreglement.
      Flyplassenes frekvenser er fra <a href="${esc(model.sources.airports.url)}">Avinors AIP Norge</a>, utgaven som gjelder fra ${fmtDate(model.sources.airports.edition)}. Talefrekvensene står som kanalnavn, slik de stilles inn i flyet.</p></details>`;
}

function usesBlock(segs) {
  const apps = [...new Set(segs.flatMap((s) => s.applications))].sort();
  if (!apps.length) return "";
  return `<details class="block"><summary>Bruk i Norge</summary><p lang="en">${apps.map(esc).join(", ")}</p><p class="src">Fra Nkoms frekvensportal, som oppgir dette på engelsk.</p></details>`;
}

const planHead = (p) => {
  const range = p.plan_segment_hz || [p.lower_hz, p.upper_hz];
  return range[0] === range[1] ? fmtFreq(range[0]) : fmtRange(...range);
};

const planWidth = (p) => (p.max_bandwidth_hz != null ? fmtSize(p.max_bandwidth_hz) : p.max_bandwidth_note);

const editionText = (bp) => `Veiledende. ${esc(bp.publisher)}${bp.edition ? `, utgaven «${esc(bp.edition)}»` : ""}.`
  + (bp.publisher.startsWith("IARU") ? " IARUs båndplan er på engelsk." : "")
  + (bp.newer_alternative ? ` ${esc(bp.newer_alternative.publisher)} har en nyere plan for båndet (${bp.newer_alternative.year}), og den kan avvike fra denne.` : "");

// ------------------------------------------------------------ one frequency

function renderFrequency(ui, verdict, body) {
  const hz = ui.sel;
  const { answer, cls, why, seg, all, mine, plan } = frequencyVerdict(hz, ui.licence);
  const am = seg.amateur;

  const [u, unit] = freqUnit(hz);
  verdict.innerHTML = `<p class="freq">${num(hz / u)}<small>${unit}</small></p>
    <p class="answer ${cls}">${answer}</p>
    <p class="why">${why}</p>`;

  const shown = mine.length ? mine : all;
  let planBlock = "";
  const bp = am && am.band_plan;
  if (shown.length && bp) {
    const lo = plan.length ? Math.min(...plan.map((p) => p.lower_hz)) : seg.lower_hz;
    const hi = plan.length ? Math.max(...plan.map((p) => p.upper_hz)) : seg.upper_hz;
    const chans = (bp.channels || []).filter((c) => c.frequency_hz >= lo && c.frequency_hz <= hi);
    const parts = plan.map((p) => `<div class="rule"><h3>${planHead(p)}, ${esc(p.mode || PLAN_GROUPS[p.class][0])}</h3>
        ${planWidth(p) ? `<dl class="facts"><dt>Maks båndbredde</dt><dd>${esc(planWidth(p))}</dd></dl>` : ""}
        ${p.usage && p.usage.length ? `<ul class="plain">${p.usage.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div>`).join("");
    const chanHtml = chans.length ? `<div class="rule"><h3>Kanaler i dette segmentet</h3><ul class="plain">${chans.map((c) =>
      `<li>${fmtFreq(c.frequency_hz)}${c.name ? ` (${esc(c.name)})` : ""}${c.mode ? `, ${esc(c.mode)}` : ""}${c.usage ? `, ${esc(c.usage)}` : ""}</li>`).join("")}</ul></div>` : "";
    planBlock = `<section class="block"><h2>Båndplan</h2>
      ${parts || "<p>Båndplanen har ikke noe eget segment akkurat her.</p>"}${chanHtml}
      <p class="src">${editionText(bp)}</p></section>`;
  } else if (shown.length) {
    planBlock = `<section class="block"><h2>Båndplan</h2><p>Verken NRRL eller IARU har en båndplan for dette området. Det er en norsk ordning utenfor de internasjonale amatørbåndene.</p></section>`;
  }

  const notes = am ? am.notes.map(noteText).filter(Boolean) : [];

  body.innerHTML = `
    <div>${rulesBlock("Regler", shown, !mine.length)}${planBlock}${exemptBlock(hz)}</div>
    <div>
      ${chainBlock("Hvem bruker frekvensen", (k) => seg.allocations[k], `Gjelder ${fmtRange(seg.lower_hz, seg.upper_hz)}.`)}
      ${notes.length ? `<section class="block"><h2>Der kildene spriker</h2><ul class="notes">${notes.map((n) => `<li>${n}</li>`).join("")}</ul></section>` : ""}
      ${usersBlock(hz)}
      ${usesBlock([seg])}
      ${seg.footnotes.length ? `<details class="block footnotes" id="fn"><summary>Fotnoter (${seg.footnotes.length})</summary><p class="src" id="fn-status">Henter fotnoter …</p><dl id="fn-list" lang="en"></dl></details>` : ""}
    </div>`;

  const fn = body.querySelector("#fn");
  if (fn) fn.addEventListener("toggle", () => {
    if (fn.open && !fn.dataset.loaded) showFootnotes(seg.footnotes, fn, body.querySelector("#fn-status"), body.querySelector("#fn-list"));
  });
}

let footnotes = null;

async function showFootnotes(ids, box, status, list) {
  box.dataset.loaded = "1";
  status.hidden = false; status.textContent = "Henter fotnoter …";
  try {
    if (!footnotes) {
      const [nkom, eca] = await Promise.all(["data/nkom/allocations.json", "data/cept/eca.json"].map((u) => fetch(u).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })));
      footnotes = { ...nkom.footnotes, ...eca.footnotes };
    }
    list.innerHTML = ids.map((id) => `<dt>${esc(id)}</dt><dd>${esc(footnotes[id.trim()] || "Teksten finnes ikke i kildene.")}</dd>`).join("");
    status.hidden = true;
  } catch {
    delete box.dataset.loaded;   // closing and opening again retries
    status.textContent = "Kunne ikke hente fotnotene. Lukk og åpne for å prøve igjen.";
  }
}

// ------------------------------------------------------------------ a range

function unionServices(segs, key) {
  const seen = new Map();
  for (const s of segs) for (const al of s.allocations[key]) {
    const k = al.service.toLowerCase();
    const e = seen.get(k);
    if (!e) seen.set(k, { ...al });
    else if (al.status === "primary") e.status = "primary";
  }
  return [...seen.values()].sort((p, q) => (p.status === q.status ? 0 : p.status === "primary" ? -1 : 1));
}

const PLAN_ROWS_MAX = 60;

function renderRange(ui, verdict, body, zoomTo) {
  const { lo, hi } = ui.range;
  const { answer, cls, why, segs, mine, full } = rangeVerdict(lo, hi, ui.licence);

  const [u, unit] = freqUnit(hi);
  verdict.innerHTML = `<p class="freq">${num(lo / u)}–${num(hi / u)}<small>${unit}</small></p>
    <p class="answer ${cls}">${answer}</p>
    <p class="why">${why ? `${why} ` : ""}Området er ${fmtSize(hi - lo)} bredt.</p>
    <p><button type="button" class="plainbtn" id="zoom-range">Zoom til området</button></p>`;
  verdict.querySelector("#zoom-range").addEventListener("click", () => zoomTo(lo, hi));

  const plan = new Map(), chans = new Map(), editions = new Map();
  for (const s of segs) {
    const bp = s.amateur && s.amateur.band_plan;
    if (!bp) continue;
    for (const p of bp.segments) {
      const point = p.lower_hz === p.upper_hz;
      if (p.upper_hz < lo || p.lower_hz > hi || (!point && (p.upper_hz <= lo || p.lower_hz >= hi))) continue;
      const orig = p.plan_segment_hz || [p.lower_hz, p.upper_hz];
      plan.set(`${orig}|${p.mode}`, { ...p, orig });
      editions.set(bp.publisher, editionText(bp));
    }
    for (const c of bp.channels || []) if (c.frequency_hz >= lo && c.frequency_hz <= hi) chans.set(`${c.frequency_hz}|${c.name}`, c);
  }
  const rows = [...plan.values()].sort((p, q) => p.orig[0] - q.orig[0] || p.orig[1] - q.orig[1]);
  const chanList = [...chans.values()].sort((p, q) => p.frequency_hz - q.frequency_hz);
  const planBlock = rows.length ? `<section class="block"><h2>Båndplan i området</h2>
      <table class="chain plan">${rows.slice(0, PLAN_ROWS_MAX).map((p) => `<tr>
          <th>${planHead(p)}<span>${esc([p.mode || PLAN_GROUPS[p.class][0], planWidth(p)].filter(Boolean).join(", "))}</span></th>
          <td>${(p.usage || []).map(esc).join("<br>")}</td></tr>`).join("")}</table>
      ${rows.length > PLAN_ROWS_MAX ? `<p class="src">Viser de ${PLAN_ROWS_MAX} første av ${rows.length} segmenter. Velg et smalere område for å se resten.</p>` : ""}
      ${chanList.length ? `<p class="src">${chanList.length} ${chanList.length === 1 ? "kanal" : "kanaler"} fra NRRLs kanalplaner i området${chanList.length <= 30 ? `: ${chanList.map((c) => fmtFreq(c.frequency_hz) + (c.name ? ` (${esc(c.name)})` : "")).join(", ")}` : ""}.</p>` : ""}
      <p class="src">${[...editions.values()].join(" ")}</p></section>` : "";

  const shown = mine.length ? mine : full;
  body.innerHTML = `
    <div>${rulesBlock("Regler i området", shown, !mine.length)}${planBlock}${exemptBlock(lo, hi)}</div>
    <div>${chainBlock("Hvem bruker frekvensene", (k) => unionServices(segs, k),
      `Samlet for hele området, som dekker ${segs.length} ${segs.length === 1 ? "segment" : "segmenter"}. En tjeneste står som primær hvis den er det i minst ett av dem. Klikk på en frekvens for detaljer.`)}
      ${usersBlock(lo, hi)}
      ${usesBlock(segs)}</div>`;
}

// -------------------------------------------------------------------- entry

// Starting points for the empty page: [what to look up, what the button says].
// What a search by name found: one list per kind of hit. A hit is a button
// that looks up its frequency or range. Long lists are cut, with the count.
const MAX_HITS = 40;
function renderSearch({ text, groups, notes }, verdict, body) {
  const total = groups.reduce((n, g) => n + g.hits.length, 0);
  verdict.innerHTML = `<p class="answer">${total} treff på «${esc(text)}»</p>
    ${notes.map((n) => `<p class="why">${esc(n)}</p>`).join("")}
    <p class="why">Velg et treff for å se frekvensen i spekteret.</p>`;
  const query = (h) => (h.lo === h.hi ? String(h.lo / 1e6) : `${h.lo / 1e6}-${h.hi / 1e6}`);
  body.innerHTML = `<div class="hits wide">${groups.map((g) => `<section><h2>${esc(g.name)}</h2><ul class="plain">${
    g.hits.slice(0, MAX_HITS).map((h) => `<li><button type="button" class="plainbtn" data-q="${query(h)}">${
      h.lo === h.hi ? fmtFreq(h.lo) : fmtRange(h.lo, h.hi)}</button><span><b>${esc(h.title)}</b>${h.detail ? `, ${esc(h.detail)}` : ""}</span></li>`).join("")}${
    g.hits.length > MAX_HITS ? `<li>og ${g.hits.length - MAX_HITS} til. Skriv mer for å snevre inn.</li>` : ""}</ul>${
    g.name === "Flyplasser" ? airTerms(g.hits.slice(0, MAX_HITS).map((h) => h.title)) : ""}</section>`).join("")}</div>`;
}

const EXAMPLES = [
  ["145,5", "145,500 MHz"],
  ["2 m", "2 m-båndet"],
  ["7074 kHz", "7074 kHz"],
  ["446,1", "PMR446"],
  ["Værnes", "Værnes"],
  ["863-870", "863–870 MHz"],
];

export function renderDetail(ui, verdict, body, zoomTo) {
  if (ui.range) return renderRange(ui, verdict, body, zoomTo);
  if (ui.sel != null) return renderFrequency(ui, verdict, body);
  if (ui.search) return renderSearch(ui.search, verdict, body);
  verdict.innerHTML = "";
  body.innerHTML = `<div class="intro wide"><h2>Velg en frekvens</h2>
    <p>Klikk i spekteret, velg et bånd eller skriv en frekvens eller et navn. Da ser du om du kan sende der, med hvilken effekt, hva båndplanen anbefaler og hvem du deler båndet med.</p>
    <p class="try">Prøv for eksempel ${EXAMPLES.map(([q, text]) => `<button type="button" class="plainbtn" data-q="${esc(q)}">${esc(text)}</button>`).join(" ")}</p></div>`;
}

export function renderError(body) {
  body.innerHTML = `<div class="intro wide"><h2>Kunne ikke laste båndplanen</h2><p>Dataene lot seg ikke hente. Last siden på nytt.</p></div>`;
}
