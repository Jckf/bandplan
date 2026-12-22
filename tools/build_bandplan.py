#!/usr/bin/env python3
"""Build the data files that are derived from external sources.

    tools/build_bandplan.py [--fetch]

--fetch downloads Nkom's allocation table (Frekvensportalen) and the European
Common Allocation table (EFIS) again and rewrites data/nkom/allocations.json
and data/cept/eca.json. Without it the existing files are reused.

data/bandplan.json is then built by layering the sources in order of authority:

  1. ITU Radio Regulations, Region 1   allocations (from the ECA table)
  2. CEPT European Common Allocation   allocations
  3. Nkom allocation table             allocations in Norway
  4. Nkom amateur regulation           binding transmit rights, power, bandwidth
  5. NRRL band plan, else IARU Region 1 band plan   recommended usage

The spectrum is split at every band edge of 1-4, so each segment has one set
of allocations and one set of amateur rules. Band plan segments are clipped
to what the regulation opens for transmission.
"""
import csv
import datetime
import html
import io
import itertools
import json
import pathlib
import re
import sys
import urllib.request
from decimal import Decimal

import airports
import licence_exempt

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
NKOM_API = "https://frekvens.nkom.no/frekvensportalen_service/rest/"
ECA_CSV = "https://efis.cept.org/reports/ReportDownloader?reportid=3"
UA = "bandplan-build/1.0"

# Band plan files, per publisher. Channel plans only add channels.
NRRL_PLANS = ["6m", "4m", "2m", "70cm", "23cm", "13cm", "9cm", "6cm", "3cm", "13mm"]
NRRL_CHANNEL_PLANS = ["hotspots", "crossband"]
IARU_PLANS = ["hf", "vhf", "uhf", "shf", "microwave"]

# Amateur bands as amateurs name them (NRRL's names where NRRL has a plan),
# keyed by the lower edge of the band in the regulation.
BAND_NAMES = {
    135_700: "2200 m", 472_000: "630 m", 1_810_000: "160 m", 3_500_000: "80 m",
    5_260_000: "60 m", 7_000_000: "40 m", 10_100_000: "30 m", 14_000_000: "20 m",
    18_068_000: "17 m", 21_000_000: "15 m", 24_740_000: "12 m", 28_000_000: "10 m",
    50_000_000: "6 m", 69_900_000: "4 m", 144_000_000: "2 m", 432_000_000: "70 cm",
    1_240_000_000: "23 cm", 2_300_000_000: "13 cm", 3_400_000_000: "9 cm",
    5_650_000_000: "6 cm", 10_250_000_000: "3 cm", 24_000_000_000: "13 mm",
    47_000_000_000: "6 mm", 76_000_000_000: "4 mm", 122_250_000_000: "2,5 mm",
    134_000_000_000: "2 mm", 241_000_000_000: "1,2 mm",
}

# Norwegian names for the ITU radio services. These are translations made for
# this project, following the terms used in Norwegian frequency regulation.
SERVICE_NB = {
    "aeronautical mobile-satellite": "Luftfartsmobil satellitt",
    "aeronautical mobile": "Luftfartsmobil",
    "aeronautical radionavigation": "Luftfartsradionavigasjon",
    "amateur-satellite": "Amatørsatellitt",
    "amateur": "Amatør",
    "broadcasting-satellite": "Kringkastingssatellitt",
    "broadcasting": "Kringkasting",
    "earth exploration-satellite": "Jordutforskning via satellitt",
    "fixed-satellite": "Fast satellitt",
    "fixed": "Fast tjeneste",
    "inter-satellite": "Intersatellitt",
    "land mobile": "Landmobil",
    "maritime mobile-satellite": "Maritim mobil satellitt",
    "maritime mobile": "Maritim mobil",
    "maritime radionavigation": "Maritim radionavigasjon",
    "meteorological aids": "Meteorologiske hjelpemidler",
    "meteorological-satellite": "Meteorologisk satellitt",
    "mobile-satellite except maritime mobile satellite": "Mobil satellitt unntatt maritim mobil satellitt",
    "mobile-satellite": "Mobil satellitt",
    "mobile except aeronautical mobile": "Mobil unntatt luftfartsmobil",
    "mobile": "Mobil",
    "radio astronomy": "Radioastronomi",
    "radiodetermination-satellite": "Radiobestemmelse via satellitt",
    "radiolocation": "Radiolokalisering",
    "radionavigation-satellite": "Radionavigasjon via satellitt",
    "radionavigation": "Radionavigasjon",
    "space operation": "Romdrift",
    "space research": "Romforskning",
    "standard frequency and time signal-satellite": "Standardfrekvens og tidssignal via satellitt",
    "standard frequency and time signal": "Standardfrekvens og tidssignal",
}
QUALIFIER_NB = {
    "earth-to-space": "jord til rom", "space-to-earth": "rom til jord",
    "space-to-space": "rom til rom", "active": "aktiv", "passive": "passiv",
    "deep space": "fjernt rom", "r": "R", "or": "OR",
    "distress and calling": "nød og anrop",
    "distress and calling via dsc": "nød og anrop via DSC",
    "radiobeacons": "radiofyr", "satellite identification": "satellittidentifikasjon",
}
# Colour group for each service, by its base name.
SERVICE_CLASS = [
    ("amateur", "amateur"), ("aeronautical", "aeronautical"), ("maritime", "maritime"),
    ("broadcasting", "broadcasting"), ("radionavigation", "radionavigation"),
    ("radiodetermination", "radionavigation"), ("radiolocation", "radiolocation"),
    ("radio astronomy", "astronomy"), ("space", "science"), ("earth exploration", "science"),
    ("meteorological", "science"), ("satellite", "satellite"), ("fixed", "fixed"),
    ("mobile", "mobile"), ("standard frequency", "other"),
]

PRECEDENCE = [
    {"level": 1, "organization": "ITU", "document": "Radio Regulations, Region 1 allocations",
     "binding": "on states", "field": "allocations.itu_region1"},
    {"level": 2, "organization": "CEPT", "document": "European Common Allocation table (ERC Report 25)",
     "binding": "no", "field": "allocations.eca"},
    {"level": 3, "organization": "Nkom", "document": "Frekvensportalen allocation table",
     "binding": "describes allocations; does not by itself authorise amateur transmission",
     "field": "allocations.norway"},
    {"level": 4, "organization": "Nkom", "document": "FOR-2026-03-23-465, forskrift om radioamatørvirksomhet",
     "binding": "yes", "field": "amateur.regulation"},
    {"level": 5, "organization": "NRRL, else IARU Region 1", "document": "Band plans",
     "binding": "no; § 7 says transmissions should follow them", "field": "amateur.band_plan"},
    {"level": 6, "organization": "Nkom", "document": "FOR-2012-01-19-77, fribruksforskriften",
     "binding": "yes; general authorisations for anyone, independent of the amateur rules (levels 4-5)",
     "field": "licence_exempt"},
]


def download(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def clean(s):
    return " ".join(html.unescape(s).split())


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def dump(obj, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


# --- Nkom allocation table -------------------------------------------------

def fetch_nkom():
    raw = json.loads(download(NKOM_API + "allocations"))
    updated = datetime.datetime.fromtimestamp(
        json.loads(download(NKOM_API + "updatedate")) / 1000, datetime.UTC)
    footnotes = {}

    def refs(fns):
        out = []
        for f in fns:
            n = f["number"].strip()
            footnotes[n] = clean(f["description"])
            out.append(n)
        return out

    bands = []
    for b in sorted(raw, key=lambda b: (b["lowerFrequency"], b["higherFrequency"])):
        bands.append({
            "lower_hz": b["lowerFrequency"],
            "upper_hz": b["higherFrequency"],
            "allocations": [
                {"service": t["term"],
                 "status": "primary" if t["primary"] else "secondary",
                 "footnotes": refs(t["footnotes"])}
                for t in b["terms"] if t["term"] != "Not allocated"],
            "footnotes": refs(b["footnotes"]),
            "applications": [
                {"lower_hz": a["lowerFrequency"], "upper_hz": a["higherFrequency"],
                 "application": a["term"], "comment": clean(a["shortComments"]) or None}
                for a in b["applications"]],
        })
    return {
        "source": {
            "publisher": "Nasjonal kommunikasjonsmyndighet (Nkom)",
            "title": "Frekvensportalen – frekvensplan (nasjonal allokeringstabell)",
            "url": "https://frekvens.nkom.no/#/main",
            "api": NKOM_API + "allocations",
            "table_updated": updated.date().isoformat(),
            "retrieved": datetime.date.today().isoformat(),
        },
        "footnotes": dict(sorted(footnotes.items())),
        "bands": bands,
    }


# --- Nkom frequency licences -----------------------------------------------

def fetch_licences():
    """The licences Nkom lists in Frekvensportalen. The entries Nkom files under
    its own name stand for the two regulations, which are transcribed separately."""
    raw = json.loads(download(NKOM_API + "rightofuseinfos"))
    out = []
    for r in raw:
        if r["company"].startswith("Nkom-"):
            continue
        if r["duplex"]:
            ranges = {"uplink_hz": [r["uplinkLowerFrequency"], r["uplinkHigherFrequency"]],
                      "downlink_hz": [r["downlinkLowerFrequency"], r["downlinkHigherFrequency"]]}
        else:
            ranges = {"simplex_hz": [r["lowerFrequency"], r["higherFrequency"]]}
        out.append({
            "licence": r["rightofuseinfono"], "holder": clean(r["company"]),
            "application": r["application"], **ranges,
            "national": bool(r["nationalcoverage"]), "area": clean(r["localcoverage"]) or None,
            "expires": r["expiry"][:10], "comment": clean(r["shortComments"]) or None,
        })
    out.sort(key=lambda e: (min(v[0] for k, v in e.items() if k.endswith("_hz")), e["holder"], e["licence"]))
    return {
        "source": {
            "publisher": "Nasjonal kommunikasjonsmyndighet (Nkom)",
            "title": "Frekvensportalen – tillatelser",
            "url": "https://frekvens.nkom.no/#/spektrum",
            "api": NKOM_API + "rightofuseinfos",
            "retrieved": datetime.date.today().isoformat(),
            "note": "Not every licence in Norway: Nkom lists the spectrum licences and a selection of others.",
        },
        "licences": out,
    }


# What the licence is used for, as shown on the page: [Norwegian text, colour group].
LICENCE_USES = {
    "PMR": ("Landmobil radio (PMR)", "mobile"), "PMR/PAMR": ("Landmobil radio (PMR)", "mobile"),
    "Land Mobile": ("Landmobil radio", "mobile"), "TETRA": ("TETRA-nett", "mobile"),
    "MFCN": ("Mobilnett", "mobile"), "Digital cellular": ("Mobilnett", "mobile"),
    "GSM-R": ("GSM-R, jernbanens mobilnett", "mobile"),
    "PPDR": ("Nød- og beredskapssamband", "mobile"),
    "Fixed": ("Radiolinje", "fixed"), "T-DAB": ("DAB-radio", "broadcasting"),
    "DVB-T": ("Digitalt bakkenett for TV", "broadcasting"),
    "PMSE": ("Trådløs produksjon (PMSE)", "broadcasting"),
    "AIS": ("AIS, automatisk identifikasjon av skip", "maritime"),
    "Maritime communications": ("Maritim kommunikasjon", "maritime"),
    "AES": ("Jordstasjon på luftfartøy", "satellite"),
    "Radiolocation (civil)": ("Radar", "radiolocation"),
    "Telemetry/Telecommand (civil)": ("Telemetri og fjernstyring", "other"),
}

# Uses in Nkom's allocation table that belong to sea and air: [Norwegian text, kind].
SEA_AIR_USES = {
    "Maritime communications": ("Maritim kommunikasjon", "maritime"),
    "DSC": ("Digitalt selektivt anrop (DSC)", "maritime"),
    "NAVTEX": ("Navtex", "maritime"), "AIS": ("AIS, automatisk identifikasjon av skip", "maritime"),
    "EPIRBs": ("Nødpeilesendere for sjø og luft", "maritime"), "Maritime radar": ("Skipsradar", "maritime"),
    "Beacons (maritime)": ("Radiofyr for sjøfart", "maritime"),
    "On-board communications": ("Samband om bord på skip", "maritime"),
    "Aeronautical communications": ("Luftfartskommunikasjon", "aeronautical"),
    "Aeronautical navigation": ("Flynavigasjon", "aeronautical"),
    "Beacons (aeronautical)": ("Radiofyr for luftfart (NDB)", "aeronautical"),
    "ILS": ("Instrumentlandingssystem (ILS)", "aeronautical"), "VOR": ("VOR-fyr", "aeronautical"),
    "GBAS": ("Bakkebasert satellittstøtte for landing (GBAS)", "aeronautical"),
    "MLS": ("Mikrobølgelandingssystem (MLS)", "aeronautical"),
    "Altimeters": ("Radiohøydemålere", "aeronautical"),
    "Aeronautical telemetry": ("Telemetri for luftfart", "aeronautical"),
    "Airborne doppler navigation aids": ("Dopplernavigasjon i fly", "aeronautical"),
}


# Nkom files most holders in capitals. These parts of a name keep them, the
# small words lose theirs, and the names below are written the way the holder does.
HOLDER_UPPER = {"AS", "ASA", "SF", "HF", "KF", "SA", "TV", "LKAB", "NEP", "TC", "KSU", "NORCE", "(DSB)"}
HOLDER_SMALL = {"OG", "FOR", "I", "AV"}
HOLDER_NAMES = {
    "DIREKTORATET FOR SAMFUNNSSIKKERHET OG BEREDSKAP (DSB)": "Direktoratet for samfunnssikkerhet og beredskap (DSB)",
    "NORSK RIKSKRINGKASTING AS": "Norsk rikskringkasting AS",
    "BANE NOR SF": "Bane NOR SF",
    "STATENS VEGVESEN": "Statens vegvesen",
    "OSLO KOMMUNE VANN- OG AVLØPSETATEN": "Oslo kommune, Vann- og avløpsetaten",
    "GLOBALCONNECT AS": "GlobalConnect AS",
    "CARGONET AS": "CargoNet AS",
}


def holder_name(filed):
    """A holder's name for reading. Names not filed in capitals are kept."""
    if filed in HOLDER_NAMES:
        return HOLDER_NAMES[filed]
    if filed != filed.upper():
        return filed
    def word(w):
        if w in HOLDER_UPPER:
            return w
        if w in HOLDER_SMALL:
            return w.lower()
        return "-".join(part.capitalize() for part in w.split("-"))
    return " ".join(word(w) for w in filed.split(" "))


def licence_spans(licences):
    """One entry per frequency range of each licence."""
    out = []
    for e in licences["licences"]:
        use, group = LICENCE_USES.get(e["application"], (e["application"], "other"))
        for key, direction in (("simplex_hz", None), ("uplink_hz", "up"), ("downlink_hz", "down")):
            if key not in e:
                continue
            lo, hi = e[key]
            if not 0 < lo < hi:
                raise SystemExit(f"licence {e['licence']} of {e['holder']}: bad range {lo}-{hi}")
            out.append({"lower_hz": lo, "upper_hz": hi, "holder": holder_name(e["holder"]), "holder_filed": e["holder"],
                        "use": use, "group": group,
                        "direction": direction, "national": e["national"], "area": e["area"],
                        "expires": e["expires"], "comment": e["comment"]})
    return sorted(out, key=lambda x: (x["lower_hz"], x["upper_hz"], x["holder"]))


def sea_air(nkom, safety):
    """Bands Nkom marks for maritime or aeronautical use, and the single
    frequencies the ITU footnotes name for distress, safety and navigation."""
    spans = {}
    for b in nkom["bands"]:
        for a in b["applications"]:
            if a["application"] in SEA_AIR_USES:
                spans.setdefault(a["application"], []).append([a["lower_hz"], a["upper_hz"]])
    bands = [{"lower_hz": lo, "upper_hz": hi, "use": SEA_AIR_USES[app][0], "kind": SEA_AIR_USES[app][1]}
             for app, iv in spans.items() for lo, hi in merge_intervals(iv)]
    points = []
    for f in safety["frequencies"]:
        text = nkom["footnotes"].get(f["footnote"], "")
        for khz in f["khz"]:
            # The footnotes give a frequency in kHz or in MHz; it must stand there as a whole number.
            shown = "|".join(re.escape(t) for t in (f"{khz:g} kHz", f"{khz / 1000:g} MHz"))
            if not re.search(rf"(?<![\d.])(?:{shown})", text):
                raise SystemExit(f"{khz} kHz is not in ITU footnote {f['footnote']} as Nkom publishes it")
        points += [{"hz": round(khz * 1000), "use": f["label"], "kind": f["kind"], "footnote": f["footnote"]}
                   for khz in f["khz"]]
    return {"bands": sorted(bands, key=lambda b: (b["lower_hz"], b["upper_hz"])),
            "frequencies": sorted(points, key=lambda p: p["hz"])}


def airport_frequencies(aip):
    """One entry per frequency of each airport unit or navigation aid. A unit
    listed under several services on one frequency becomes one entry, and the
    emergency frequencies every tower guards (121.5 and 243 MHz) are left to
    the safety frequencies."""
    out = []
    for a in aip["airports"]:
        units = {}   # (frequency, call sign) -> [as printed, services]
        for c in a["communication"]:
            if c["frequency_hz"] in (121_500_000, 243_000_000):
                continue
            unit = units.setdefault((c["frequency_hz"], c["callsign"]), [c["published"], []])
            if c["service"] not in unit[1]:
                unit[1].append(c["service"])
        rows = [(hz, published, f"{callsign} ({', '.join(services)})" if callsign else ", ".join(services), "voice")
                for (hz, callsign), (published, services) in units.items()]
        aids = {(n["frequency_hz"], n["published"], f"{n['type']}{' ' + n['ident'] if n['ident'] else ''}", "navigation")
                for n in a["navigation_aids"]}
        for hz, published, what, kind in rows + sorted(aids):
            out.append({"hz": hz, "published": published, "icao": a["icao"], "airport": a["name"], "what": what, "kind": kind})
    return sorted(out, key=lambda e: (e["hz"], e["icao"], e["what"]))


# --- CEPT European Common Allocation table ---------------------------------

UNITS = {"Hz": 1, "kHz": 10**3, "MHz": 10**6, "GHz": 10**9}
FOOTNOTE_REFS = re.compile(r"\(((?:\s*(?:5\.\w+|ECA\w+)\s*,?)+)\)\s*$")


def hz(text):
    value, unit = text.split()
    return int(Decimal(value) * UNITS[unit])


def id_list(text):
    return [x.strip() for x in text.split(",") if x.strip()]


def parse_allocations(text):
    """'FIXED(5.64), Amateur(5.67A)' -> services. Upper case means primary."""
    parts, depth, cur = [], 0, ""
    for c in text:
        depth += (c == "(") - (c == ")")
        if c == "," and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += c
    parts.append(cur)
    out = []
    for p in (p.strip() for p in parts):
        if not p or p == "Not allocated":
            continue
        m = FOOTNOTE_REFS.search(p)
        name = p[:m.start()].strip() if m else p
        out.append({"service": name,
                    "status": "primary" if name.split()[0].isupper() else "secondary",
                    "footnotes": id_list(m.group(1)) if m else []})
    return out


def fetch_eca():
    text = download(ECA_CSV).decode("utf-8-sig")
    rows = [r for r in csv.reader(io.StringIO(text), delimiter=";") if r]
    # The file is several tables in a row; each later one starts with a BOM.
    sections, cur = [], None
    for r in rows:
        if cur is None or r[0].startswith("\ufeff"):
            cur = {"header": [c.lstrip("\ufeff").strip('"') for c in r], "rows": []}
            sections.append(cur)
        else:
            cur["rows"].append(r)

    bands = {}
    for r in sections[0]["rows"]:
        key = (hz(r[0]), hz(r[1]))
        b = bands.setdefault(key, {
            "lower_hz": key[0], "upper_hz": key[1],
            "itu_region1": {"allocations": parse_allocations(r[2]), "footnotes": id_list(r[3])},
            "eca": {"allocations": parse_allocations(r[4]), "footnotes": id_list(r[5])},
            "applications": [],
        })
        if r[7]:
            b["applications"].append({
                "application": r[7], "harmonisation_measure": r[6] or None,
                "standard": r[8] or None, "note": clean(r[9]) or None})

    footnotes, documents = {}, {}
    for s in sections[1:]:
        target = {"footnotenumber": footnotes, "shortTitle": documents}.get(s["header"][0])
        if target is not None:
            for r in s["rows"]:
                target[r[0].strip()] = clean(r[1])

    return {
        "source": {
            "publisher": "CEPT / European Communications Office (ECO)",
            "title": "European Table of Frequency Allocations and Applications (ECA Table, ERC Report 25)",
            "url": "https://efis.cept.org/sitecontent.jsp?sitecontent=ecatable",
            "csv": ECA_CSV,
            "retrieved": datetime.date.today().isoformat(),
            "note": "itu_region1 is the ITU Radio Regulations Region 1 allocation as given in "
                    "the ECA table (footnotes limited to those applicable to CEPT).",
        },
        "footnotes": footnotes,
        "documents": documents,
        "bands": [bands[k] for k in sorted(bands)],
    }


# --- Layering ----------------------------------------------------------------

def overlaps(a, lo, hi):
    return a["lower_hz"] < hi and lo < a["upper_hz"]


def covering(bands, lo, hi):
    return next((b for b in bands if overlaps(b, lo, hi)), None)


def amateur_status(allocations):
    """{'Amateur': 'primary', 'Amateur-Satellite': ...} with normalised names."""
    out = {}
    for a in allocations:
        if a["service"].lower().startswith("amateur"):
            name = a["service"].lower().replace("amateur-satellite", "Amateur-Satellite")
            out[name.replace("amateur", "Amateur")] = a["status"]
    return out


def services(allocations):
    return [{"service": a["service"], "status": a["status"]} for a in allocations]


def describe_service(name):
    """Norwegian name and colour group for an ITU service name; fails if unknown."""
    parts = re.findall(r"\(([^)]*)\)", name)
    base = re.sub(r"\s*\([^)]*\)", "", name).strip().lower()
    if base not in SERVICE_NB:
        raise SystemExit(f"No Norwegian name for service {name!r}")
    quals = []
    for q in parts:
        k = q.strip().lower()
        if k in QUALIFIER_NB:
            quals.append(QUALIFIER_NB[k])
        elif re.fullmatch(r"[\d .]+ ?[km]hz", k):
            quals.append(re.sub(r"(?i)([km])hz", lambda m: m.group(1).lower().replace("m", "M") + "Hz", q.strip()))
        else:
            raise SystemExit(f"No Norwegian name for qualifier {q!r} in {name!r}")
    cls = next(c for key, c in SERVICE_CLASS if key in base)
    return {"nb": SERVICE_NB[base] + "".join(f" ({q})" for q in quals), "class": cls}


BEACON_USAGE = re.compile(
    r"(kun|eksklusivt( for)?) radiofyr|^radiofyr|^koordinerte radiofyr|^midlertidig og private radiofyr"
    r"|beacons? (only|exclusive|exclusively)|^coordinated beacons|^temporary and personal beacons"
    r"|beacons?, exclusively|^beacons \(reserved", re.I)
CW_MODES = {"cw", "telegrafi", "telegraphy", "telegrafi/eme",
            "eksklusivt telegrafi (foruten fyrprosjektet)"}


def classify_mode(seg):
    """What a band plan segment is for. Fails on wording it does not know."""
    m = (seg.get("mode") or "").strip().lower()
    usage = seg.get("usage") or []
    first = usage[0].lower() if usage else ""
    if "beacon" in m or any(BEACON_USAGE.search(u) for u in usage):
        return "beacon"
    if "guard" in m:
        return "guard"
    if re.search(r"sat+el", m) or re.search(r"sat+el|^space ?(kommunikasjon|communication)", first):
        return "satellite"
    if "atv" in m:
        return "tv"
    if m in CW_MODES:
        return "cw"
    if re.search(r"narrow|mgm|smalbånd|weak signal", m) and not re.search(r"ssb|all", m):
        return "narrow"
    if re.search(r"fm|digital voice", m):
        return "fm"
    if re.search(r"all|ssb", m):
        return "all"
    if not m:
        return "other"
    raise SystemExit(f"Unknown band plan mode {seg.get('mode')!r}")


def load_plans():
    plans = []
    for publisher, folder, names, kind in (
            ("NRRL", "nrrl", NRRL_PLANS, "segments"),
            ("NRRL", "nrrl", NRRL_CHANNEL_PLANS, "channels"),
            ("IARU Region 1", "iaru-r1", IARU_PLANS, "segments")):
        for n in names:
            doc = load(DATA / folder / f"{n}.json")
            plans.append({"publisher": publisher, "kind": kind,
                          "file": f"data/{folder}/{n}.json",
                          "edition": doc["source"].get("edition"), "bands": doc["bands"]})
    return plans


def plan_segments(plan, lo, hi, top):
    """Segments of a plan inside [lo, hi), clipped. top: hi is a band's upper edge."""
    out = []
    for band in plan["bands"]:
        for s in band["segments"]:
            point = s["lower_hz"] == s["upper_hz"]
            if point:
                f = s["lower_hz"]
                if not (lo <= f < hi or (top and f == hi)):
                    continue
            elif not overlaps(s, lo, hi):
                continue
            c = dict(s, lower_hz=max(s["lower_hz"], lo), upper_hz=min(s["upper_hz"], hi),
                     **{"class": classify_mode(s)})
            if (c["lower_hz"], c["upper_hz"]) != (s["lower_hz"], s["upper_hz"]):
                c["plan_segment_hz"] = [s["lower_hz"], s["upper_hz"]]
            out.append(c)
    return out


def plan_channels(plan, lo, hi):
    out = []
    for band in plan["bands"]:
        for ch in band.get("channels", []):
            for key, f in ch.items():
                if not (key.startswith("frequency_") or key == "input_hz"):
                    continue
                if isinstance(f, int) and lo <= f < hi and not any(
                        o["frequency_hz"] == f and o["name"] == ch.get("name")
                        and o["plan"] == plan["file"] for o in out):
                    out.append({"plan": plan["file"], "section": band.get("section"),
                                "name": ch.get("name"), "frequency_hz": f,
                                "mode": ch.get("mode"), "usage": ch.get("usage") or None})
    return out


def edition_year(edition):
    """The latest year named in an edition text such as "Oppdatert pr jan 2019", or 0."""
    return max((int(y) for y in re.findall(r"\b(?:19|20)\d\d\b", edition or "")), default=0)


def band_plan_for(plans, lo, hi, top):
    """NRRL where it has a plan for the range, otherwise IARU Region 1."""
    chosen = None
    for publisher in ("NRRL", "IARU Region 1"):
        for p in plans:
            if p["publisher"] == publisher and p["kind"] == "segments":
                segs = plan_segments(p, lo, hi, top)
                if segs:
                    chosen = {"binding": False, "publisher": publisher, "file": p["file"],
                              "edition": p["edition"], "segments": segs}
                    break
        if chosen:
            break
    if chosen and chosen["publisher"] == "NRRL":
        # NRRL's plans take precedence, but say so when IARU has a newer one for the same range.
        for p in plans:
            if (p["publisher"] == "IARU Region 1" and p["kind"] == "segments" and plan_segments(p, lo, hi, top)
                    and edition_year(p["edition"]) > edition_year(chosen["edition"])):
                chosen["newer_alternative"] = {"publisher": p["publisher"], "year": edition_year(p["edition"])}
    extra_segments, channels = [], []
    for p in plans:
        if p["kind"] == "channels":
            channels += plan_channels(p, lo, hi)
            extra_segments += [dict(s, plan=p["file"]) for s in plan_segments(p, lo, hi, top)]
    if chosen is None and not channels:
        return None
    if chosen is None:
        chosen = {"binding": False, "publisher": "NRRL", "file": None, "edition": None,
                  "segments": []}
    chosen["segments"] += extra_segments
    chosen["channels"] = sorted(channels, key=lambda c: c["frequency_hz"])
    return chosen


def notes_for(reg_rules, itu, eca, norway):
    """Where the levels disagree, as codes the website turns into text."""
    notes = []
    reg = sorted({r["status"] for r in reg_rules})
    n, e, i = norway.get("Amateur"), eca.get("Amateur"), itu.get("Amateur")
    if reg_rules:
        for level, status in (("norway", n), ("eca", e), ("itu_region1", i)):
            if not status:
                notes.append({"code": "not_allocated", "level": level})
            elif reg != [status]:
                notes.append({"code": "status_differs", "level": level,
                              "regulation": reg, "status": status})
    else:
        levels = [l for l, s in (("itu_region1", i), ("eca", e), ("norway", n)) if s]
        notes.append({"code": "not_opened", "levels": levels})
    return notes


def merge_intervals(iv):
    out = []
    for lo, hi in sorted(iv):
        if out and lo <= out[-1][1]:
            out[-1][1] = max(out[-1][1], hi)
        else:
            out.append([lo, hi])
    return out


def outside(plans, open_iv):
    """Parts of band plan segments that the regulation does not open."""
    out = []
    for p in plans:
        for band in p["bands"]:
            for s in band["segments"]:
                lo, hi = s["lower_hz"], s["upper_hz"]
                if lo == hi:
                    rest = [] if any(a <= lo <= b for a, b in open_iv) else [[lo, hi]]
                else:
                    rest, at = [], lo
                    for a, b in open_iv:
                        if b <= at or a >= hi:
                            continue
                        if a > at:
                            rest.append([at, a])
                        at = max(at, b)
                    if at < hi:
                        rest.append([at, hi])
                for a, b in rest:
                    out.append({"publisher": p["publisher"], "file": p["file"],
                                "lower_hz": a, "upper_hz": b,
                                "plan_segment_hz": [lo, hi], "mode": s.get("mode")})
    return sorted(out, key=lambda o: (o["lower_hz"], o["upper_hz"], o["publisher"]))


def build(nkom, eca, reg, plans, exempt, licences, safety, aip):
    rules = [(cls, r) for cls in ("full", "limited")
             for r in reg["licence_classes"][cls]["bands"]]
    edges = set()
    for bands in (nkom["bands"], eca["bands"], [r for _, r in rules]):
        edges |= {b[k] for b in bands for k in ("lower_hz", "upper_hz")}
    edges = sorted(edges)
    open_iv = merge_intervals([r["lower_hz"], r["upper_hz"]] for _, r in rules)
    tops = {b for _, b in open_iv}

    segments = []
    for lo, hi in itertools.pairwise(edges):
        nb, eb = covering(nkom["bands"], lo, hi), covering(eca["bands"], lo, hi)
        alloc = {
            "itu_region1": eb["itu_region1"]["allocations"] if eb else [],
            "eca": eb["eca"]["allocations"] if eb else [],
            "norway": nb["allocations"] if nb else [],
        }
        footnotes = set()
        for b, keys in ((nb, [None]), (eb, ["itu_region1", "eca"])):
            for k in keys if b else []:
                part = b[k] if k else b
                footnotes |= set(part["footnotes"])
                footnotes |= {f for a in part["allocations"] for f in a["footnotes"]}
        apps = sorted({a["application"] for a in nb["applications"]} - {"-"}) if nb else []
        seg = {
            "lower_hz": lo, "upper_hz": hi,
            "allocations": {k: services(v) for k, v in alloc.items()},
            "footnotes": sorted(footnotes),
            "applications": apps,
        }
        status = {k: amateur_status(v) for k, v in alloc.items()}
        mine = [dict(licence=cls, section=reg["licence_classes"][cls]["section"],
                     regulation_band_hz=[r["lower_hz"], r["upper_hz"]],
                     **{k: v for k, v in r.items() if k not in ("lower_hz", "upper_hz")})
                for cls, r in rules if overlaps(r, lo, hi)]
        if mine or any(status.values()):
            seg["amateur"] = {
                "transmit": bool(mine),
                "allocation": status,
                "regulation": {"binding": True, "source": reg["source"]["id"], "rules": mine} if mine else None,
                "band_plan": band_plan_for(plans, lo, hi, hi in tops) if mine else None,
                "notes": notes_for(mine, status["itu_region1"], status["eca"], status["norway"]),
            }
        else:
            seg["amateur"] = None
        segments.append(seg)

    names = sorted({a["service"] for s in segments for v in s["allocations"].values() for a in v})
    return {
        "generated": datetime.date.today().isoformat(),
        "description": "Frequency allocations for Norway, 0 Hz - 3000 GHz, layered by authority. "
                       "amateur.transmit is true where the regulation permits amateur transmission. "
                       "Footnote texts are in data/nkom/allocations.json and data/cept/eca.json.",
        "precedence": PRECEDENCE,
        "sources": {"eca": eca["source"], "nkom": nkom["source"], "regulation": reg["source"],
                    "licence_exempt": exempt["source"], "licences": licences["source"],
                    "airports": aip["source"]},
        "bands": [{"name": BAND_NAMES[lo], "lower_hz": lo, "upper_hz": hi,
                   "limited": any(cls == "limited" and overlaps(r, lo, hi) for cls, r in rules)}
                  for lo, hi in open_iv],
        "services": {n: describe_service(n) for n in names},
        "segments": segments,
        # Both regulations exclude this zone (amateur regulation § 2, fribruksforskriften § 1).
        "exclusion_zones": [{"lower_hz": 2_000_000_000, "upper_hz": 32_000_000_000,
                             "place": "Ny-Ålesund", "radius_km": 20,
                             "sources": ["FOR-2026-03-23-465 § 2", "FOR-2012-01-19-77 § 1"]}],
        "licence_exempt": {k: exempt[k] for k in ("provisions", "section_conditions", "general")},
        "licences": licence_spans(licences),
        "sea_air": sea_air(nkom, safety),
        "airports": airport_frequencies(aip),
        "band_plan_outside_regulation": outside(
            [p for p in plans if p["kind"] == "segments"], open_iv),
    }


def main():
    nkom_path, eca_path = DATA / "nkom" / "allocations.json", DATA / "cept" / "eca.json"
    fetch = "--fetch" in sys.argv
    if fetch or not nkom_path.exists():
        dump(fetch_nkom(), nkom_path)
    if fetch or not eca_path.exists():
        dump(fetch_eca(), eca_path)
    if fetch or not licence_exempt.OUT.exists():
        dump(licence_exempt.fetch(), licence_exempt.OUT)
    licences_path = DATA / "nkom" / "licences.json"
    if fetch or not licences_path.exists():
        dump(fetch_licences(), licences_path)
    if fetch or not airports.OUT.exists():
        try:
            dump(airports.fetch(), airports.OUT)
        except Exception as e:   # Avinor's site turns some automated clients away
            if not airports.OUT.exists():
                raise
            print(f"WARNING: the airport frequencies were not refreshed ({e}); keeping the saved copy", file=sys.stderr)
    nkom, eca = load(nkom_path), load(eca_path)
    reg = load(DATA / "nkom" / "amateur-regulation.json")
    plan = build(nkom, eca, reg, load_plans(), load(licence_exempt.OUT),
                 load(licences_path), load(DATA / "itu" / "safety-frequencies.json"), load(airports.OUT))
    # Everyday names for the search field; see the note in the file.
    plan["search_aliases"] = load(DATA / "search-aliases.json")["aliases"]
    dump(plan, DATA / "bandplan.json")
    tx = [s for s in plan["segments"] if s["amateur"] and s["amateur"]["transmit"]]
    print(f"{len(nkom['bands'])} Nkom bands, {len(eca['bands'])} ECA bands -> "
          f"{len(plan['segments'])} segments, {len(tx)} open for amateur transmission, "
          f"{sum(1 for s in tx if s['amateur']['band_plan'])} with a band plan, "
          f"{len(plan['band_plan_outside_regulation'])} band plan parts outside the regulation, "
          f"{len(plan['licence_exempt']['provisions'])} licence-exempt provisions, "
          f"{len(plan['licences'])} licensed ranges, "
          f"{len(plan['sea_air']['bands'])} sea and air bands, {len(plan['sea_air']['frequencies'])} safety frequencies, "
          f"{len(plan['airports'])} airport frequencies")


if __name__ == "__main__":
    main()
