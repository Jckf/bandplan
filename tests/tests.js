// Checks of the logic that decides what the page says, and of the page itself
// in a frame. Open tests/index.html from a local web server. The result is also left in window.testResults.

import { model, load, parseQuery, segFor, rulesAt, ruleActive, exemptIn, exemptView, mergeIntervals, licencesIn, seaAirIn, airportsIn } from "../assets/js/model.js";
import { searchNames } from "../assets/js/search.js";
import { frequencyVerdict, rangeVerdict } from "../assets/js/verdict.js";
import { fmtFreq, fmtRange, fmtChannel, num } from "../assets/js/format.js";
import { MARKERS, LANES, EXEMPT_GROUPS } from "../assets/js/palette.js";

const results = [];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function check(name, got, want) {
  const ok = same(got, want);
  results.push({ name, ok, detail: ok ? "" : `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}` });
}

const MHZ = 1e6;

await load("../data/bandplan.json");

// Formatting
check("decimal comma", num(145.5), "145,5");
check("kHz below 30 MHz", fmtFreq(7.074 * MHZ), "7074 kHz");
check("range in MHz", fmtRange(144 * MHZ, 146 * MHZ), "144–146 MHz");
check("a narrow range is a channel", fmtChannel(138.0375 * MHZ, 138.0625 * MHZ), "138,05 MHz, 25 kHz båndbredde (138,0375–138,0625 MHz)");
check("a wide range is its edges", fmtChannel(791 * MHZ, 801 * MHZ), "791–801 MHz, 10 MHz bredt");

// What the search field understands
check("frequency defaults to MHz", parseQuery("145,500"), { hz: 145.5 * MHZ });
check("decimal point", parseQuery("145.5"), { hz: 145.5 * MHZ });
check("unit kHz", parseQuery("7074 kHz"), { hz: 7.074 * MHZ });
check("unit GHz", parseQuery("10 GHz"), { hz: 10e9 });
check("range", parseQuery("144-146"), { range: [144 * MHZ, 146 * MHZ] });
check("band name", parseQuery("2 m").band.name, "2 m");
check("band name without space", parseQuery("70cm").band.name, "70 cm");
check("nonsense", parseQuery("abc"), null);
check("zero", parseQuery("0"), null);
check("backwards range", parseQuery("146-144"), null);
check("above the range of the page", parseQuery("400 GHz"), null);
check("top of the range", parseQuery("300 GHz"), { hz: 300e9 });

// Band edges
check("lower edge of 2 m is in the band", rulesAt(segFor(144 * MHZ)).length > 0, true);
check("upper edge of 2 m is in the band", rulesAt(segFor(146 * MHZ)).length > 0, true);
check("just above 2 m is not", rulesAt(segFor(146 * MHZ + 1)).length, 0);

// Dated rules
check("rule not yet in force", ruleActive({ valid_from: "2028-01-01" }, "2027-12-31"), false);
check("rule in force on its first day", ruleActive({ valid_from: "2028-01-01" }, "2028-01-01"), true);
check("rule in force on its last day", ruleActive({ valid_until: "2027-12-31" }, "2027-12-31"), true);
check("rule run out", ruleActive({ valid_until: "2027-12-31" }, "2028-01-01"), false);

// The answer for one frequency
const answer = (mhz, licence = "full", day = "2026-12-21") => frequencyVerdict(mhz * MHZ, licence, day).answer;
check("145,5 MHz", answer(145.5), "Du kan sende her");
check("145,5 MHz with limited licence", answer(145.5, "limited"), "Du kan sende her");
check("14,1 MHz is a beacon segment", answer(14.1), "Tillatt, men satt av til radiofyr");
check("29,515 MHz is a guard band", answer(29.515), "Tillatt, men satt av som vernebånd");
check("1270 MHz with limited licence", answer(1270, "limited"), "Krever full lisens");
check("100 MHz", answer(100), "Ikke åpent for radioamatører");
check("100 MHz names the licence requirement", frequencyVerdict(100 * MHZ, "full").why.includes("frekvenstillatelse fra Nkom"), true);
check("433,5 MHz points to licence-free use", frequencyVerdict(433.5 * MHZ, "limited", "2026-12-21").cls, "yes");
check("3500 MHz says the plan has the amateur service where the regulation does not", /den europeiske tabellen og Nkoms frekvensplan.*forskriften som gjelder/.test(frequencyVerdict(3500 * MHZ, "full").why), true);
check("3405 MHz is in the part the regulation opens", answer(3405), "Du kan sende her");
check("866 MHz points to licence-free use", frequencyVerdict(866 * MHZ, "full").why.includes("uten egen tillatelse"), true);
check("1270 MHz before 2028: 300 W", frequencyVerdict(1270 * MHZ, "full", "2027-12-31").why.includes("300 W"), true);
check("1270 MHz from 2028: 0,02 W", frequencyVerdict(1270 * MHZ, "full", "2028-01-01").why.includes("0,02 W"), true);

// A frequency whose only rule starts later must not be reported as open.
{
  const seg = segFor(1270 * MHZ), kept = seg.amateur.regulation.rules;
  seg.amateur.regulation.rules = kept.filter((r) => r.valid_from);
  check("only a future rule", answer(1270, "full", "2027-06-01"), "Ikke åpent ennå");
  seg.amateur.regulation.rules = kept.filter((r) => r.valid_until);
  check("only a rule that has run out", answer(1270, "full", "2028-06-01"), "Ikke lenger åpent");
  seg.amateur.regulation.rules = kept;
}

// The answer for a range
const rangeAnswer = (lo, hi, licence = "full") => rangeVerdict(lo * MHZ, hi * MHZ, licence, "2026-12-21").answer;
check("144–146 MHz", rangeAnswer(144, 146), "Du kan sende i hele området");
check("140–150 MHz", rangeAnswer(140, 150), "Du kan sende i deler av området");
check("140–150 MHz lists the open part", rangeVerdict(140 * MHZ, 150 * MHZ, "full", "2026-12-21").why, "Åpent med full lisens: 144–146 MHz.");
check("1240–1300 MHz with limited licence", rangeAnswer(1240, 1300, "limited"), "Krever full lisens");
check("100–101 MHz", rangeAnswer(100, 101), "Ikke åpent for radioamatører");
check("3450–3550 MHz says the same of a range", /Nkoms frekvensplan i dette området/.test(rangeVerdict(3450 * MHZ, 3550 * MHZ, "full", "2026-12-21").why), true);

// Licence-exempt use
check("433,5 MHz has licence-exempt provisions", exemptIn(433.5 * MHZ).length > 0, true);
check("145,5 MHz has none", exemptIn(145.5 * MHZ).length, 0);
check("PMR446", exemptIn(446.1 * MHZ).some((p) => p.limit === "500 mW e.r.p."), true);
// The kinds of licence-exempt use the lane can show.
const grouped = EXEMPT_GROUPS.flatMap((gr) => gr.sections);
check("every licence-exempt section is in one group", [[...new Set(model.exempt.map((p) => p.section))].filter((s) => !grouped.includes(s)), grouped.length], [[], new Set(grouped).size]);
check("PMR446 is radio for talking", exemptIn(446.1 * MHZ).map((p) => p.group), ["radio"]);
const shownAt = (mhz, groups) => exemptView(new Set(groups)).spans.filter((s) => s.lo <= mhz * MHZ && mhz * MHZ <= s.hi).flatMap((s) => s.provisions.map((p) => p.title));
const usual = EXEMPT_GROUPS.filter((gr) => gr.shown).map((gr) => gr.key);
check("inductive systems are left out until asked for", [shownAt(0.1, usual), shownAt(0.1, ["body"]).includes("Induktive systemer")], [[], true]);
check("wireless networks are shown from the start", shownAt(2440, usual).includes("Trådløse nettverk"), true);

// Helpers and tables
check("merge intervals", mergeIntervals([[5, 7], [1, 3], [2, 4]]), [[1, 4], [5, 7]]);
check("ITU names stop at EHF", MARKERS.find((m) => m.key === "itu").bands.at(-1).abbr, "EHF");
check("ITU names do not overlap", MARKERS.find((m) => m.key === "itu").levels, 1);
check("waveguide bands need two levels", MARKERS.find((m) => m.key === "waveguide").levels, 2);
check("every allocation level has a lane", ["itu_region1", "eca", "norway"].every((k) => LANES.some((l) => l.key === k)), true);
check("27 amateur bands", model.bands.length, 27);

// Licences, sea and air
check("Nødnett is DSB's", licencesIn(382 * MHZ, 382 * MHZ, "2027-01-01").map((l) => [l.use, l.direction]), [["Nød- og beredskapssamband", "up"]]);
check("an expired licence is left out", licencesIn(382 * MHZ, 382 * MHZ, "2099-01-01"), []);
check("121.5 MHz is the aeronautical emergency frequency", seaAirIn(121.5 * MHZ).points.map((p) => p.footnote), ["5.200"]);
check("a named frequency counts within a channel's width", seaAirIn(156.805 * MHZ).points.length, 1);
check("but not a channel away", seaAirIn(156.85 * MHZ).points.length, 0);
check("every airport has a name without markup", model.airports.filter((a) => !a.airport || /[<>]/.test(a.airport + a.what)), []);
check("a tower frequency is found from the frequency the channel is on", airportsIn(118.3 * MHZ).every((a) => a.published === "118.305 MHz") && airportsIn(118.3 * MHZ).length > 0, true);
check("a neighbouring channel is not the same frequency", airportsIn(118.31 * MHZ).filter((a) => a.published !== "118.310 MHz"), []);
check("a navigation aid is found on its own frequency only", [airportsIn(110.3 * MHZ).length > 0, airportsIn(110.305 * MHZ).length], [true, 0]);
check("the emergency frequency is not repeated per airport", airportsIn(121.5 * MHZ), []);
// Search by name
const found = (text) => Object.fromEntries(searchNames(text, "2027-01-01").groups.map((g) => [g.name, g.hits]));
check("an airport is found by its name", found("værnes").Flyplasser.some((h) => /Værnes Tower/.test(h.title) && h.lo === h.hi), true);
check("every word must match", Object.keys(found("værnes tower")).length === 1 && found("værnes tower").Flyplasser.every((h) => /Tower/.test(h.title)), true);
check("a licence holder is found", found("bane nor").Tillatelser.some((h) => h.lo === 876 * MHZ && h.hi === 880 * MHZ), true);
check("a type of use is found", found("beredskap").Tillatelser.length > 0, true);
check("an everyday name finds the holder it stands for", found("nødnett").Tillatelser.some((h) => h.lo === 380 * MHZ && /DSB/.test(h.title)), true);
check("and says why", searchNames("Nødnett").notes.length, 1);
check("Nødnett is the emergency network, not every licence of DSB", found("nødnett").Tillatelser.map((h) => [h.lo / MHZ, h.hi / MHZ]), [[380, 385], [390, 395]]);
check("holders are named for reading", found("bane nor").Tillatelser[0].title, "Bane NOR SF");
check("an alias is a whole search, not a part of one", searchNames("nødnett oslo").groups, []);
check("band plan usage is found", found("beacon")["Båndplan for radioamatører"].length > 0 && found("radiofyr")["Båndplan for radioamatører"].length > 0, true);
check("a repeater channel is found", found("repeater")["Båndplan for radioamatører"].some((h) => h.lo === h.hi), true);
check("PMR446 is found without the space", found("pmr446")["Fribruk: uten egen tillatelse"].some((h) => h.lo === 446 * MHZ), true);
check("letters from two neighbouring words are not a hit", found("tog").Flyplasser, undefined);
check("nothing for nonsense", searchNames("xyzzy").groups, []);
check("a frequency is not a name", parseQuery("værnes"), null);
check("maritime VHF around channel 16", seaAirIn(156.8 * MHZ).bands.some((b) => b.kind === "maritime"), true);

// The page itself, in a frame: what the checks above cannot see, such as text
// drawn on the canvas, styles that went missing and controls that stopped working.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(test, ms = 5000) {
  for (let t = 0; t < ms && !test(); t += 50) await sleep(50);
  return !!test();
}
const frame = document.createElement("iframe");
frame.title = "The page under test";
frame.style.cssText = "display:block;width:1400px;height:800px;border:1px solid #ccc;margin-top:2rem";
const theme = localStorage.getItem("theme");
frame.src = "../index.html#2m";
document.body.append(frame);
await new Promise((resolve) => frame.addEventListener("load", resolve));
const win = frame.contentWindow;
let doc = win.document;
const $ = (sel) => doc.querySelector(sel);
const drawn = new Set();
// Notes every text drawn on a canvas. Again after the page in the frame is loaded anew.
function noteDrawn() {
  const fillText = win.CanvasRenderingContext2D.prototype.fillText;
  win.CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) { drawn.add(String(text)); return fillText.call(this, text, ...rest); };
}
noteDrawn();

check("page: answers for the band in the address", await until(() => $("#verdict .answer")) && $("#verdict .answer").textContent, "Du kan sende i hele området");
await sleep(700);   // the animated zoom
win.dispatchEvent(new win.Event("resize"));
doc.dispatchEvent(new win.Event("themechange"));   // redraws the canvas
check("page: power and status on the Amatør lane", drawn.has("300 W, primær"), true);
check("page: band name under the scale", drawn.has("2 m"), true);
check("page: no code or broken values in canvas text", [...drawn].filter((t) => /\bv\.\w|undefined|NaN|\[object/.test(t)), []);
check("page: plan wording is Norwegian", [...drawn].filter((t) => /all modes?|narrow band/i.test(t)), []);
check("page: tooltip floats over the spectrum", win.getComputedStyle($("#tip")).position, "absolute");
check("page: reload button is styled as a link", win.getComputedStyle($("#reload")).textDecorationLine, "underline");
check("page: 27 band shortcuts reachable", [doc.querySelectorAll("#bands button").length, win.getComputedStyle($("#bands")).display !== "none"], [27, true]);

$("#theme input[value=dark]").click();
check("page: dark appearance", doc.documentElement.dataset.theme, "dark");
$("#theme input[value=light]").click();
check("page: light appearance", doc.documentElement.dataset.theme, "light");
if (theme) localStorage.setItem("theme", theme); else localStorage.removeItem("theme");

$("#view-toggle").click();
check("page: side panel opens with a row per lane and name source", [$("#panel").hidden, doc.querySelectorAll("#lanes > label input, #markers input").length], [false, LANES.length + MARKERS.length]);
check("page: the kinds of licence-exempt use are folded away under their lane", [$("#exempt-groups").open, doc.querySelectorAll("#exempt-groups input").length, $("#exempt-groups").previousElementSibling.querySelector("input").value], [false, EXEMPT_GROUPS.length, "exempt"]);
$('#exempt-groups input[value="body"]').click();
check("page: a choice there is not taken for a lane", [win.localStorage.getItem("exempt").includes("body"), (win.localStorage.getItem("lanes") || "").includes("body")], [true, false]);
$('#exempt-groups input[value="body"]').click();
check("page: zooming to a selected range is on until switched off", $("#auto-zoom").checked, true);
doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
check("page: Escape closes the side panel", [$("#panel").hidden, $("main").inert], [true, false]);

// The reset button forgets what was chosen and loads the page again.
$("#view-toggle").click();
doc.querySelector('#lanes input[value="users"]').click();
$("#auto-zoom").click();
const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
$("#reset-settings").click();
await loaded;
doc = win.document;
noteDrawn();
await until(() => $("#verdict .answer"));
check("page: resetting the settings brings back the lanes and choices of a first visit",
  [["lanes", "markers", "exempt", "autozoom"].map((k) => win.localStorage.getItem(k)), $('#lanes input[value="users"]').checked, $("#auto-zoom").checked, $("#panel").hidden],
  [[null, null, null, null], false, true, true]);
if (theme) localStorage.setItem("theme", theme);   // the appearance chosen by whoever runs the tests in their own browser

// Search by name, on the page.
const search = async (text) => { $("#freq").value = text; $("#lookup").requestSubmit(); await sleep(300); };
const places = () => ["#strip", "main", ".dial-tools"].map((q) => Math.round($(q).getBoundingClientRect().top));
const still = places();
await search("xyzzy");
check("page: a search without hits says so, and nothing moves", [$("#lookup-error").hidden, places()], [false, still]);
await search("Værnes");
check("page: a name gives a list of hits", [$("#lookup-error").hidden, doc.querySelectorAll(".hits li button").length > 5, /TWR: tårn/.test($(".hits").textContent)], [true, true, true]);
[...doc.querySelectorAll(".hits li")].find((li) => /Tower/.test(li.textContent)).querySelector("button").click();
await sleep(300);
check("page: a hit looks up its frequency", [/MHz/.test($("#verdict .freq").textContent), /Værnes Tower/.test($("details.users").textContent)], [true, true]);

// Suggestions while typing.
const type = async (text) => { $("#freq").focus(); $("#freq").value = text; $("#freq").dispatchEvent(new win.Event("input", { bubbles: true })); await sleep(350); };
const press = (key) => $("#freq").dispatchEvent(new win.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
const options = () => [...doc.querySelectorAll('#suggest [role="option"]')];
await type("vær");
check("page: typing a name suggests hits, with the whole list one row away", [$("#suggest").hidden, options().length > 1, /^Vis alle \d+ treff$/.test(options().at(-1).textContent)], [false, true, true]);
press("ArrowDown");
check("page: the arrow key marks a suggestion", [options()[0].getAttribute("aria-selected"), $("#freq").getAttribute("aria-activedescendant")], ["true", options()[0].id]);
press("Enter");
await sleep(300);
check("page: Enter looks the suggestion up and closes the list", [$("#suggest").hidden, /Hz/.test($("#verdict .freq").textContent)], [true, true]);
await type("7074 khz");
check("page: a frequency is shown as it will be read", options().map((o) => o.textContent), ["7074 kHzSlå opp frekvensen"]);
press("Escape");
check("page: Escape closes the list", [$("#suggest").hidden, $("#freq").getAttribute("aria-expanded")], [true, "false"]);
await type("xyzzy");
check("page: no hits says so", [$("#suggest").textContent, options().length], ["Ingen treff", 0]);
press("Escape");

// The users lane, switched on in the side panel.
doc.querySelector('#lanes input[value="users"]').click();
await search("380-400");
check("page: the users lane names the holder, cut to fit", await until(() => [...drawn].some((t) => /^Direktoratet for .*…$/.test(t)), 3000), true);
doc.querySelector('#lanes input[value="users"]').click();
await search("2 m");
await sleep(700);

// Two quick presses on + zoom two steps, also while the first is still animating.
const span = () => { const m = $("#strip").getAttribute("aria-label").match(/viser ([\d,]+) MHz til ([\d,]+) MHz/); return m ? parseFloat(m[2].replace(",", ".")) - parseFloat(m[1].replace(",", ".")) : NaN; };
const before = span();
$("#zoom-in").click(); $("#zoom-in").click();
await sleep(900);
check("page: two quick zoom steps", Math.round((before / span()) * 10) / 10, 4);

const failed = results.filter((r) => !r.ok);
document.getElementById("summary").textContent = failed.length ? `${failed.length} of ${results.length} failed` : `All ${results.length} passed`;
document.getElementById("summary").className = failed.length ? "fail" : "ok";
document.getElementById("results").innerHTML = results.map((r) =>
  `<li class="${r.ok ? "ok" : "fail"}">${r.ok ? "ok" : "FAIL"}: ${r.name}${r.detail ? ` (${r.detail.replace(/</g, "&lt;")})` : ""}</li>`).join("");
window.testResults = { total: results.length, failed: failed.map((r) => `${r.name}: ${r.detail}`) };
