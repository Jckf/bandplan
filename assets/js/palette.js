// Colours and Norwegian labels for the groups drawn in the spectrum.
// The groups themselves are assigned in tools/build_bandplan.py.

// Every colour here carries dark text (--on-colour) at 4.5:1 or better and stands
// out from the lane behind it at 3:1 or better. Check both when changing one.
export const SERVICE_GROUPS = {
  amateur: ["Amatør", "#f5a800"],
  mobile: ["Mobil", "#4fa3c7"],
  fixed: ["Fast tjeneste (faste radiolinjer)", "#8d9ce6"],
  broadcasting: ["Kringkasting", "#e9887e"],
  maritime: ["Maritim", "#45b3a3"],
  aeronautical: ["Luftfart", "#8fb7e8"],
  radionavigation: ["Radionavigasjon", "#b7c96b"],
  radiolocation: ["Radiolokalisering", "#bd97d9"],
  satellite: ["Satellitt", "#d48fb5"],
  science: ["Romforskning og jordutforskning", "#b9c6cf"],
  astronomy: ["Radioastronomi", "#8a98a8"],
  other: ["Annet", "#9aa7a0"],
};

export const PLAN_GROUPS = {
  cw: ["Telegrafi", "#9bd1e5"],
  narrow: ["Smalbånd og digitalt", "#6fb7a8"],
  all: ["Alle modulasjonstyper", "#f2d398"],
  fm: ["FM, DV og repeatere", "#e58f65"],
  beacon: ["Radiofyr", "#b08ce0"],
  satellite: ["Satellittsamband", "#7fa6f8"],
  tv: ["Amatør-TV", "#d7a3c4"],
  guard: ["Vernebånd", "#c7ced1"],
  other: ["Annet", "#9aa7a0"],
};

// When the amateur band names collide on the spectrum, these are placed first.
export const BAND_PRIORITY = ["2 m", "80 m", "20 m", "70 cm", "40 m", "10 m", "6 m", "160 m", "23 cm", "15 m", "3 cm", "30 m", "17 m", "13 cm", "12 m", "4 m", "60 m"];

export const LANES = [
  { key: "itu_region1", label: "ITU", what: "internasjonal tildeling for Region 1 (Europa, Afrika og deler av Asia)", h: 44 },
  { key: "eca", label: "CEPT", what: "felles europeisk tildeling", h: 44 },
  { key: "norway", label: "Nkom", what: "tildeling i Norge etter Nkoms frekvensplan", h: 60 },
  { key: "users", label: "Brukere", what: "hvem som har tillatelse til frekvensene i Nkoms oversikt, bånd og frekvenser for sjøfart og luftfart, og flyplassenes frekvenser", h: 40 },
  { key: "regulation", label: "Amatør", what: "der radioamatører kan sende etter forskrift om radioamatørvirksomhet", h: 34 },
  { key: "plan", label: "Båndplan", what: "anbefalt bruk av amatørbåndene, fra NRRL og IARU", h: 40 },
  { key: "exempt", label: "Fribruk", what: "der alle kan bruke utstyr som oppfyller kravene, uten egen tillatelse, etter fribruksforskriften", h: 30 },
];

export const STATUS = {
  primary: ["Primær", "Amatører har samme rett som de andre primærtjenestene i båndet."],
  secondary: ["Sekundær", "Du må ikke forstyrre primærtjenester, og må tåle forstyrrelser fra dem."],
};

export const EXEMPT_COLOUR = "#8fd6a4";

// What the licence-exempt lane can show, by purpose: the sections of the
// regulation (fribruksforskriften) in each group, and whether the group is
// shown until the visitor chooses otherwise. A section that is not listed
// here lands in the first group, so a new one is not hidden.
export const EXEMPT_GROUPS = [
  { key: "radio", label: "Samband", what: "walkie-talkie og tale: PMR446, privatradio, jaktradio, babycall og snorløse telefoner",
    sections: ["§ 6", "§ 40", "§ 41", "§ 42"], shown: true },
  { key: "data", label: "Nettverk og data", what: "trådløse nettverk, kortdistanseutstyr (SRD), måleravlesning og dataforbindelser",
    sections: ["§ 5", "§ 7", "§ 8", "§ 11", "§ 12"], shown: true },
  { key: "audio", label: "Lyd og bilde", what: "små FM-sendere, trådløse mikrofoner og lydutstyr, hjelpeutstyr for hørselshemmede og videolinker",
    sections: ["§ 10", "§ 14", "§ 15", "§ 16", "§ 17"], shown: true },
  { key: "control", label: "Fjernstyring, alarm og sporing", what: "fjernstyring, alarmer, peileutstyr, radiobrikker (RFID) og differensiell GPS",
    sections: ["§ 9", "§ 21", "§ 22", "§ 24", "§ 30", "§ 36"], shown: true },
  { key: "radar", label: "Radar, måling og transport", what: "radar og målere for nivå, bevegelse og fart, ultrabredbånd (UWB), og utstyr i kjøretøy, på vei og på jernbane",
    sections: ["§ 13", "§ 23", "§ 25", "§ 25a", "§ 26", "§ 31", "§ 31a", "§ 31b", "§ 31c", "§ 31d", "§ 32", "§ 34a", "§ 34b", "§ 35", "§ 35a", "§ 46"], shown: false },
  { key: "seaair", label: "Sjø, luft og satellitt", what: "radar og nødutstyr på fartøy, mobilnett om bord i skip og fly, og satellitterminaler",
    sections: ["§ 27", "§ 28", "§ 29", "§ 29a", "§ 37", "§ 37a", "§ 38", "§ 39", "§ 43", "§ 43a", "§ 43b", "§ 43c", "§ 44"], shown: true },
  { key: "body", label: "Induktivt og medisinsk", what: "induktive systemer, medisinske implantater og medisinsk telemetri",
    sections: ["§ 18", "§ 19", "§ 20"], shown: false },
];
export const exemptGroupOf = (section) => (EXEMPT_GROUPS.find((gr) => gr.sections.includes(section)) || EXEMPT_GROUPS[0]).key;

// Screen widths the scripts need to know about. The same widths are in style.css.
export const NARROW_SCREEN = "(max-width: 860px)";   // one column; band shortcuts above the spectrum
export const WIDE_SCREEN = "(min-width: 1300px)";    // room for the side panel beside the page

export const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Names for parts of the spectrum, shown as rows above the lanes. Each source
// draws the lines in its own place, so the same letter can mean different ranges.
// Bands are [abbreviation, lower edge, upper edge in Hz, Norwegian name if any].
// ITU stops at EHF: nothing is allocated above 275 GHz.
const G = 1e9;
const NAMES = [
  ["itu", "ITU", "ITUs inndeling i tierpotenser, som HF og VHF", [
    ["VLF", 3e3, 3e4], ["LF", 3e4, 3e5, "langbølge"], ["MF", 3e5, 3e6, "mellombølge"],
    ["HF", 3e6, 3e7, "kortbølge"], ["VHF", 3e7, 3e8, "ultrakortbølge"],
    ["UHF", 3e8, 3e9], ["SHF", 3e9, 3e10], ["EHF", 3e10, 3e11]]],
  ["ieee", "IEEE", "bokstavnavn på radarbånd etter IEEE-standard 521", [
    ["L", 1 * G, 2 * G], ["S", 2 * G, 4 * G], ["C", 4 * G, 8 * G], ["X", 8 * G, 12 * G],
    ["Ku", 12 * G, 18 * G], ["K", 18 * G, 27 * G], ["Ka", 27 * G, 40 * G],
    ["V", 40 * G, 75 * G], ["W", 75 * G, 110 * G], ["mm", 110 * G, 300 * G]]],
  ["waveguide", "Bølgeleder", "bokstavnavn etter standard bølgeledere, som overlapper hverandre", [
    ["R", 1.7 * G, 2.6 * G], ["D", 2.2 * G, 3.3 * G], ["S", 2.6 * G, 3.95 * G], ["E", 3.3 * G, 4.9 * G],
    ["G", 3.95 * G, 5.85 * G], ["F", 4.9 * G, 7.05 * G], ["C", 5.85 * G, 8.2 * G], ["H", 7.05 * G, 10.1 * G],
    ["X", 8.2 * G, 12.4 * G], ["Ku", 12.4 * G, 18 * G], ["K", 18 * G, 26.5 * G], ["Ka", 26.5 * G, 40 * G],
    ["Q", 33 * G, 50 * G], ["U", 40 * G, 60 * G], ["V", 50 * G, 75 * G], ["E", 60 * G, 90 * G],
    ["W", 75 * G, 110 * G], ["F", 90 * G, 140 * G], ["D", 110 * G, 170 * G]]],
  ["satellite", "Satellitt", "vanlige bånd for satellittsamband, ned fra og opp til satellitten. Grensene varierer mellom regioner og systemer", [
    ["L", 1.525 * G, 1.661 * G], ["S opp", 1.98 * G, 2.01 * G], ["S ned", 2.17 * G, 2.2 * G],
    ["C ned", 3.7 * G, 4.2 * G], ["C opp", 5.925 * G, 6.425 * G],
    ["X ned", 7.25 * G, 7.75 * G], ["X opp", 7.9 * G, 8.4 * G],
    ["Ku ned", 10.7 * G, 12.75 * G], ["Ku opp", 14 * G, 14.5 * G],
    ["Ka ned", 17.7 * G, 21.2 * G], ["Ka opp", 27.5 * G, 31 * G]]],
  ["nato", "NATO", "NATOs bokstavnavn A til M, brukt i elektronisk krigføring", [
    ["A", 0, 0.25 * G], ["B", 0.25 * G, 0.5 * G], ["C", 0.5 * G, 1 * G], ["D", 1 * G, 2 * G],
    ["E", 2 * G, 3 * G], ["F", 3 * G, 4 * G], ["G", 4 * G, 6 * G], ["H", 6 * G, 8 * G],
    ["I", 8 * G, 10 * G], ["J", 10 * G, 20 * G], ["K", 20 * G, 40 * G], ["L", 40 * G, 60 * G],
    ["M", 60 * G, 100 * G]]],
];

// Overlapping bands go on separate levels within their row.
export const MARKERS = NAMES.map(([key, label, what, list]) => {
  const ends = [];
  const bands = list.map(([abbr, lo, hi, name = null]) => {
    let level = ends.findIndex((end) => end <= lo);
    if (level < 0) level = ends.length;
    ends[level] = hi;
    return { abbr, name, lo, hi, level };
  });
  return { key, label, what, bands, levels: ends.length };
});
