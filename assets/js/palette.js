// Colours and Norwegian labels for the groups drawn in the spectrum.
// The groups themselves are assigned in tools/build_bandplan.py.

export const SERVICE_GROUPS = {
  amateur: ["Amatør", "#f5a800"],
  mobile: ["Mobil", "#4fa3c7"],
  fixed: ["Fast tjeneste (faste radiolinjer)", "#6c7fd1"],
  broadcasting: ["Kringkasting", "#d9655b"],
  maritime: ["Maritim", "#2f8f83"],
  aeronautical: ["Luftfart", "#8fb7e8"],
  radionavigation: ["Radionavigasjon", "#b7c96b"],
  radiolocation: ["Radiolokalisering", "#a67bc5"],
  satellite: ["Satellitt", "#d48fb5"],
  science: ["Romforskning og jordutforskning", "#7c8c99"],
  astronomy: ["Radioastronomi", "#5e6a75"],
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
  guard: ["Vernekanal", "#c7ced1"],
  other: ["Annet", "#9aa7a0"],
};

export const LANES = [
  { key: "itu_region1", label: "ITU", what: "internasjonal tildeling for Region 1 (Europa, Afrika og deler av Asia)", h: 44 },
  { key: "eca", label: "CEPT", what: "felles europeisk tildeling", h: 44 },
  { key: "norway", label: "Nkom", what: "tildeling i Norge etter Nkoms frekvensplan", h: 44 },
  { key: "regulation", label: "Amatør", what: "der radioamatører kan sende etter forskrift om radioamatørvirksomhet", h: 34 },
  { key: "plan", label: "Båndplan", what: "anbefalt bruk av amatørbåndene, fra NRRL og IARU", h: 40 },
  { key: "exempt", label: "Fribruk", what: "der alle kan bruke godkjent utstyr uten egen tillatelse, etter fribruksforskriften", h: 30 },
];

export const STATUS = {
  primary: ["Primær", "Amatører har samme rett som de andre primærtjenestene i båndet."],
  secondary: ["Sekundær", "Du må ikke forstyrre primærtjenester, og må tåle forstyrrelser fra dem."],
};

export const EXEMPT_COLOUR = "#8fd6a4";

export const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// The ITU's named bands within the range of the allocation tables: one per decade
// from 3 kHz. [abbreviation, Norwegian everyday name or null, lower edge in Hz];
// each band ends where the next begins and the last at 3000 GHz.
export const ITU_BANDS = [
  ["VLF", null, 3e3],
  ["LF", "langbølge", 3e4],
  ["MF", "mellombølge", 3e5],
  ["HF", "kortbølge", 3e6],
  ["VHF", "ultrakortbølge", 3e7],
  ["UHF", null, 3e8],
  ["SHF", null, 3e9],
  ["EHF", null, 3e10],
  ["THF", null, 3e11],
].map(([abbr, name, lo]) => ({ abbr, name, lo, hi: lo * 10 }));
