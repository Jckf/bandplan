#!/usr/bin/env python3
"""Fetches fribruksforskriften from Lovdata and turns it into data.

Fribruksforskriften (FOR-2012-01-19-77) holds Norway's general authorisations:
frequency use that needs no individual licence. Every numbered paragraph,
lettered item or table that names frequencies becomes one "provision" with
its frequency ranges or channels and the regulation's own wording.

    python3 tools/licence_exempt.py          # fetch and write data/nkom/licence-exempt.json
    python3 tools/licence_exempt.py --list   # also print one line per provision, for review

Only the frequencies and the headline limit are interpreted. Everything else
is kept as the regulation's text, so a reader always sees the real conditions.
"""
import datetime
import html
import json
import pathlib
import re
import sys
import urllib.request

DATA = pathlib.Path(__file__).resolve().parent.parent / "data"
OUT = DATA / "nkom" / "licence-exempt.json"
URL = "https://lovdata.no/dokument/SF/forskrift/2012-01-19-77"
UA = "bandplan-build/1.0"
MAX_HZ = 3_000_000_000_000

# The source occasionally prints a decimal point instead of a comma.
NUM = r"\d+(?:[ \u00a0]\d{3})*(?:[,.]\d+)?"
UNIT = r"(?:Hz|kHz|MHz|GHz)"
MULT = {"Hz": 1, "kHz": 1e3, "MHz": 1e6, "GHz": 1e9}
RANGE = rf"({NUM})(?: ?({UNIT}))?[–-]({NUM})(?: ?({UNIT}))?"
SEP = r"(?:, | og | samt | eller |; |/| )"
RANGE_LIST = re.compile(rf"(?<![\d,])(?:{RANGE}(?: \([^)]*\))?{SEP})*{RANGE}")
POINT_LIST = re.compile(rf"(?:[Ss]enterfrekvens\w*|[Ff]rekvensene)(?: for \w+)? ((?:{NUM}(?: ?{UNIT})?(?:, | og | samt ))*{NUM} ?{UNIT})")
TABLE_RANGE = re.compile(rf"^({NUM}) ?({UNIT})? ?< ?f ?≤ ?({NUM}) ?({UNIT})")
TABLE_POINT = re.compile(rf"^({NUM})(?:/({NUM}))? ?({UNIT})$")
LIMIT = re.compile(
    r"(?:[Mm]aksimal\w*|[Nn]ominell)[^.:;]*?((?:[–+-] ?)?\d+(?:,\d+)? ?(?:mW|µW|μW|nW|W|dBm|dBW|dBμA/m|dBµA/m)"
    r"(?:/\d* ?[kM]?Hz)?(?: e\.i\.r\.p\.| e\.r\.p\.)?)")

# Paragraphs that mention frequencies without permitting their use.
NOT_PROVISIONS = {
    ("§ 34b", 2),   # detection thresholds for listen-before-talk
    ("§ 35", 2),    # exclusion zones around radio astronomy sites
    ("§ 35", 3),    # limits for unwanted emissions
    ("§ 44", 4),    # bands where terminals on aircraft must be kept from connecting
    ("§ 44", None),
    ("§ 44", 5),
}
# Chapters whose sections are not general authorisations in the ordinary sense.
GENERAL_CHAPTERS = ("Kap. I.", "Kap. XVI.")
REGISTRATION_CHAPTER = "Kap. II."


def num(s):
    return float(s.replace(" ", "").replace("\u00a0", "").replace(",", "."))


def hz(value, unit):
    return round(num(value) * MULT[unit])


def clean(markup):
    markup = re.sub(r'<sup class=" fotnoteref">.*?</sup>', "", markup, flags=re.S)
    markup = re.sub(r"<sup[^>]*>(.*?)</sup>", lambda m: {"2": "²", "3": "³"}.get(m.group(1).strip("\u200b"), m.group(1)), markup)
    markup = re.sub(r"<br ?/?>", " ", markup)
    text = html.unescape(re.sub(r"<[^>]+>", "", markup))
    return re.sub(r"\s+", " ", text.replace("\u200b", "").replace("\xa0", " ")).strip()


def sentences(text):
    return re.split(r"(?<=[.:]) (?=[A-ZÆØÅ])", text)


def ranges_in(text):
    out = []
    for m in RANGE_LIST.finditer(text):
        items = list(re.finditer(RANGE, m.group(0)))
        unit = None
        if not items[-1].group(4):
            continue
        for it in reversed(items):
            a, unit_a, b, unit_b = it.groups()
            unit = unit_b or unit
            lo, hi = hz(a, unit_a or unit), hz(b, unit)
            if lo < hi:
                out.append([lo, hi])
    return outermost(out)


def outermost(ranges):
    """Sorted, without duplicates and without ranges that lie inside another one."""
    unique = sorted({tuple(r) for r in ranges})
    return [list(r) for r in unique if not any(o != r and o[0] <= r[0] and r[1] <= o[1] for o in unique)]


def points_in(text):
    out = set()
    for m in POINT_LIST.finditer(text):
        unit = None
        for it in reversed(list(re.finditer(rf"({NUM})(?: ?({UNIT}))?", m.group(1)))):
            unit = it.group(2) or unit
            out.add(hz(it.group(1), unit))
    return sorted(out)


def first_with(text, finder):
    """Frequencies from the first sentence that has any: later sentences
    usually describe exceptions and neighbouring bands."""
    for s in sentences(text):
        found = finder(s)
        if found:
            return found
    return []


def table_frequencies(tables):
    """Ranges from tables with a frequency column, and channels from tables of centre frequencies.
    Also says whether the table is an emission mask: limits for the whole spectrum
    rather than a band that is opened."""
    ranges, points, mask = [], set(), False
    for rows in tables:
        head = [c.lower() for c in rows[0]] if rows else []
        col = next((i for i, c in enumerate(head) if "frekvensområde" in c or "frekvensbånd" in c), None)
        for row in rows[1:] if col is not None else rows:
            if col is not None:
                cell = row[col] if col < len(row) else ""
                mask = mask or bool(re.match(r"(f ?[≤>]|[<>]|Under |Over )", cell))
                m = TABLE_RANGE.match(cell)
                if m:
                    lo, hi = hz(m.group(1), m.group(2) or m.group(4)), hz(m.group(3), m.group(4))
                    if lo < hi:
                        ranges.append([lo, hi])
                elif cell[:1].isdigit():
                    ranges += ranges_in(cell)
                continue
            for cell in row:
                m = TABLE_POINT.match(cell)
                if m:
                    points.add(hz(m.group(1), m.group(3)))
                    if m.group(2):
                        points.add(hz(m.group(2), m.group(3)))
    ranges = sorted({tuple(r) for r in ranges})
    if ranges and ranges[-1][1] > 10 * ranges[0][0] and len(ranges) > 4:
        mask = True
    return [list(r) for r in ranges], sorted(points), mask


def limit_in(text):
    m = LIMIT.search(text)
    if not m:
        return None
    value = re.sub(r"^([–+-]) ", r"\1", m.group(1)).replace("µ", "μ")
    return re.sub(r"(\d)(?=[a-zA-Zμ])", r"\1 ", value, count=1)


def channel_bandwidth(text):
    m = re.search(rf"båndbredde(?: per kanal)? er ({NUM}) ?(kHz|MHz)", text)
    return hz(m.group(1), m.group(2)) if m else None


def table_rows(markup):
    return [[clean(c) for c in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", r, re.S)]
            for r in re.findall(r"<tr[^>]*>(.*?)</tr>", markup, re.S)]


ELEMENT = re.compile(
    r'<table data-id="AVSNITT_(?P<n>\d+)"[^>]*class="numeral[^>]*>(?P<numbered>.*?)</table>'
    r'|<p [^>]*class="morTag_[am][^>]*>(?P<plain>.*?)</p>'
    r'|<table data-level="1"[^>]*>(?P<lettered>.*?)</table>'
    r'|<div[^>]*class="lovdataDocumentTable[^>]*>\s*(?P<data><table.*?</table>)\s*</div>'
    r'|<table class="textList fotnote[^>]*>(?P<notes>.*?)</table>', re.S)


def parse_section(body):
    """Paragraphs of one section, each with its lettered items, tables and footnotes."""
    items, footnotes = [], {}
    for m in ELEMENT.finditer(body):
        if m.group("notes") is not None:
            for ref, text in re.findall(r'<td data-id="fotnote_(\d+)"[^>]*>.*?</td>\s*<td[^>]*>(.*?)</td>', m.group("notes"), re.S):
                if not clean(text).startswith(("Endret", "Tilføyd", "Opphevet")):
                    footnotes[ref] = clean(text)
            continue
        refs = re.findall(r'href="#fotnote_(\d+)"', m.group(0))
        if m.group("numbered") is not None:
            text = re.sub(r"^\(\d+\) ?", "", clean(m.group("numbered")))
            items.append({"paragraph": int(m.group("n")), "text": text, "letters": [], "tables": [], "refs": refs})
        elif m.group("plain") is not None:
            text = clean(m.group("plain"))
            # An unnumbered line right before lettered items introduces them.
            items.append({"paragraph": None, "text": text, "letters": [], "tables": [], "refs": refs})
        elif m.group("lettered") is not None:
            cells = re.findall(r"<td[^>]*>(.*?)</td>", m.group("lettered"), re.S)
            items[-1]["letters"].append({"letter": clean(cells[0]).rstrip("."), "text": clean(cells[1]), "refs": refs})
        else:
            if not items:
                items.append({"paragraph": None, "text": "", "letters": [], "tables": [], "refs": []})
            items[-1]["tables"].append(table_rows(m.group("data")))
            items[-1]["refs"] += refs
    return items, footnotes


def provision(section, item, chapter, footnotes, letter=None):
    text = letter["text"] if letter else item["text"]
    tables = [] if letter else item["tables"]
    # A paragraph that points to its table ("som angitt i tabellen") names the
    # frequencies there; ranges later in its text are exceptions and neighbours.
    lead = sentences(text)[0] if tables else text
    ranges = first_with(lead, ranges_in)
    channels = [] if ranges else first_with(lead, points_in)
    kind = "band" if ranges else "channels"
    if not ranges and not channels:
        ranges, channels, mask = table_frequencies(tables)
        kind = "mask" if ranges and mask else "band" if ranges else "channels"
    if not ranges and not channels:
        ranges = first_with(text, ranges_in)
        channels = [] if ranges else first_with(text, points_in)
        kind = "band" if ranges else "channels"
    if not ranges and not channels:
        return None
    refs = (letter["refs"] if letter else item["refs"] + [r for l in item["letters"] for r in l["refs"]])
    out = {
        "section": section["section"], "title": section["title"], "chapter": chapter,
        "paragraph": item["paragraph"], "letter": letter["letter"] if letter else None,
        "kind": kind, "ranges": ranges, "channels": channels,
        "limit": limit_in(text),
        "text": text,
    }
    out["ref"] = label(out)
    if channels:
        out["channel_bandwidth_hz"] = channel_bandwidth(text)
    if letter:
        out["intro"] = item["text"]
    elif item["letters"]:
        out["list"] = [f"{l['letter']}. {l['text']}" for l in item["letters"]]
    if tables:
        out["tables"] = tables
    notes = [footnotes[r] for r in dict.fromkeys(refs) if r in footnotes]
    if notes:
        out["footnotes"] = notes
    if chapter.startswith(REGISTRATION_CHAPTER):
        out["requires_registration"] = True
    return out


def parse(doc):
    start, end = doc.index('id="PARAGRAF_1"'), doc.index("Trenger du brukerveiledning")
    chapters = [(m.start(), clean(m.group(1))) for m in re.finditer(r"<h2[^>]*>(.*?)</h2>", doc, re.S) if start - 2000 < m.start() < end]
    general, provisions, conditions = [], [], []
    for m in re.finditer(r'<div data-id="PARAGRAF_([0-9a-z]+)" class="morTag_p paragraf"', doc):
        nxt = doc.find('<div data-id="PARAGRAF_', m.end())
        body = doc[m.end():nxt if nxt > 0 else end]
        title = clean(re.search(r'paragrafTittel ">(.*?)</span></span></h3>', body, re.S).group(1))
        chapter = [c for pos, c in chapters if pos < m.start()][-1]
        section = {"section": f"§ {m.group(1)}", "title": title}
        items, footnotes = parse_section(body)
        if chapter.startswith(GENERAL_CHAPTERS):
            text = " ".join(i["text"] for i in items if i["paragraph"] is None)
            numbered = [f"({i['paragraph']}) {i['text']}" for i in items if i["paragraph"] is not None]
            if text or numbered:
                general.append({**section, "text": " ".join([text, *numbered]).strip()})
            continue
        for item in items:
            key = (section["section"], item["paragraph"])
            found = []
            if key not in NOT_PROVISIONS:
                # Lettered items that name their own frequencies are provisions of their own.
                own = [l for l in item["letters"] if first_with(l["text"], ranges_in) or first_with(l["text"], points_in)]
                if own and "frekvensbånd" in item["text"].lower() and not first_with(item["text"], ranges_in):
                    found = [provision(section, item, chapter, footnotes, l) for l in own]
                else:
                    p = provision(section, item, chapter, footnotes)
                    found = [p] if p else []
            if found:
                provisions += found
            elif item["text"] or item["tables"]:
                # No frequencies of its own: a condition for the whole section.
                cond = {**section, "paragraph": item["paragraph"], "text": item["text"]}
                if item["letters"]:
                    cond["list"] = [f"{l['letter']}. {l['text']}" for l in item["letters"]]
                if item["tables"]:
                    cond["tables"] = item["tables"]
                conditions.append(cond)
    return general, provisions, conditions


def source(doc):
    amended = re.search(r"Sist endret</t[hd]>\s*<td[^>]*>(.*?)</td>", doc, re.S)
    return {
        "publisher": "Nasjonal kommunikasjonsmyndighet (Nkom)",
        "title": "Forskrift om generelle tillatelser til bruk av frekvenser (fribruksforskriften)",
        "id": "FOR-2012-01-19-77",
        "url": URL,
        "last_amended": clean(amended.group(1)) if amended else None,
        "retrieved": datetime.date.today().isoformat(),
        "note": "Parsed from Lovdata's consolidated text by tools/licence_exempt.py. Frequencies and the "
                "headline limit are extracted; all other conditions are the regulation's own wording.",
    }


def fetch():
    req = urllib.request.Request(URL, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        doc = r.read().decode("utf-8")
    general, provisions, conditions = parse(doc)
    for p in provisions:
        for lo, hi in p["ranges"]:
            if not 0 <= lo < hi <= MAX_HZ:
                raise SystemExit(f"{p['section']} ({p['paragraph']}): bad range {lo}–{hi}")
    if len(provisions) < 150:
        raise SystemExit(f"Only {len(provisions)} provisions found: Lovdata's markup has probably changed")
    return {"source": source(doc), "general": general, "provisions": provisions, "section_conditions": conditions}


def label(p):
    return p["section"] + (f" ({p['paragraph']})" if p["paragraph"] else "") + (f" {p['letter']}" if p["letter"] else "")


def main():
    data = fetch()
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(data['provisions'])} provisions, {len(data['section_conditions'])} section conditions, "
          f"{len(data['general'])} general sections -> {OUT.relative_to(DATA.parent)}")
    if "--list" in sys.argv:
        def mhz(v):
            return f"{v / 1e6:g}"
        for p in data["provisions"]:
            freqs = ", ".join(f"{mhz(a)}–{mhz(b)}" for a, b in p["ranges"]) or "ch " + ", ".join(map(mhz, p["channels"]))
            print(f"{label(p):14} {p['kind']:8} {p['limit']!s:22} {freqs[:110]}")
        for c in data["section_conditions"]:
            print(f"-- condition {label({**c, 'letter': None}):12} {c['text'][:110]}")


if __name__ == "__main__":
    main()
