#!/usr/bin/env python3
"""Fetches the radio frequencies of Norwegian airports from Avinor's AIP.

AIP Norway has one page per aerodrome. This reads two tables from each:
AD 2.18, ATS communication facilities (tower, approach, ATIS and so on), and
AD 2.19, radio navigation and landing aids (ILS localizer and glide path,
VOR, NDB). Only the edition in force is read.

    python3 tools/airports.py          # fetch and write data/avinor/airports.json
    python3 tools/airports.py --list   # also print one line per frequency, for review

The AIP changes on fixed dates 28 days apart (the AIRAC cycle), though a given
frequency usually stands for years. Voice frequencies are printed as 8.33 kHz
channel names, which is what a pilot dials: 118.305 is the channel on 118.3000 MHz.
"""
import datetime
import html.parser
import json
import pathlib
import re
import sys
import time
import urllib.parse
import urllib.request

DATA = pathlib.Path(__file__).resolve().parent.parent / "data"
OUT = DATA / "avinor" / "airports.json"
START = "https://aim-prod.avinor.no/no/AIP/"
UA = "bandplan-build/1.0"
PAUSE = 0.4   # seconds between pages

FREQ = re.compile(r"(\d+(?:\.\d+)?)\s*(MHZ|KHZ)", re.I)
UNIT = {"MHZ": 1_000_000, "KHZ": 1_000}


def download(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.geturl(), r.read().decode("utf-8", "replace")


class Tables(html.parser.HTMLParser):
    """Collects the cell texts of table rows. The AIP hides database keys in
    spans of class sdParams, which are left out."""

    def __init__(self):
        super().__init__()
        self.rows, self.row, self.cell, self.hidden = [], None, None, 0

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            self.cell = []
        elif tag == "span" and (self.hidden or "sdParams" in (dict(attrs).get("class") or "")):
            self.hidden += 1

    def handle_endtag(self, tag):
        if tag == "span" and self.hidden:
            self.hidden -= 1
        elif tag in ("td", "th") and self.cell is not None:
            self.row.append(" ".join("".join(self.cell).split()))
            self.cell = None
        elif tag == "tr" and self.row is not None:
            self.rows.append(self.row)
            self.row = None

    def handle_data(self, data):
        if self.cell is not None and not self.hidden:
            self.cell.append(data)


def text_of(fragment):
    p = Tables()
    p.row, p.cell = [], []
    p.feed(fragment)
    return " ".join("".join(p.cell).split())


def table(page, icao, section):
    """The body rows of one numbered section's first table, or [] if it has none."""
    start = page.find(f'id="{icao}-AD-2.{section}"')
    if start < 0:
        return []
    nxt = page.find(f'id="{icao}-AD-2.{section + 1}"', start)
    end = page.find("</table>", start)
    if end < 0 or (0 < nxt < end):
        return []
    p = Tables()
    p.feed(page[start:end])
    return [r for r in p.rows[2:] if len(r) >= 4]   # two header rows


def parse(page, icao):
    title = re.search(rf"<h3[^>]*>(\s*{icao}.*?)</h3>", page, re.S)
    name = text_of(title.group(1)) if title else icao
    name = re.sub(r"\s*/\s*", " / ", re.sub(rf"^{icao}[\s\u2014-]*", "", name)).strip() or icao
    comms, service, callsign = [], "", ""
    for r in table(page, icao, 18):
        # A row without a service is a further frequency of the one above.
        service, callsign = r[0] or service, r[1] or callsign
        for value, unit in FREQ.findall(r[2]):
            comms.append({"service": service, "callsign": callsign,
                          "frequency_hz": round(float(value) * UNIT[unit.upper()]),
                          "published": f"{value} {unit.upper().replace('HZ', 'Hz')}",
                          "hours": r[3] or None})
    navaids = []
    for r in table(page, icao, 19):
        kind = re.sub(r"\s*\((?:VAR|DECL)[^)]*\)", "", r[0]).strip()
        for value, unit in FREQ.findall(r[2]):   # a DME on its own has a channel, not a frequency
            navaids.append({"type": kind, "ident": r[1] or None,
                            "frequency_hz": round(float(value) * UNIT[unit.upper()]),
                            "published": f"{value} {unit.upper().replace('HZ', 'Hz')}"})
    return {"icao": icao, "name": name, "communication": comms, "navigation_aids": navaids}


def fetch():
    history_url, history = download(START)
    current = re.search(r'href="((\d{4}-\d{2}-\d{2})-AIRAC/html/)index-[\w-]+\.html"', history)
    if not current:
        raise SystemExit("airports: no edition in force on Avinor's AIP page")
    base = urllib.parse.urljoin(history_url, current.group(1)) + "eAIP/"
    _, menu = download(base + "EN-menu-en-GB.html")
    codes = sorted(set(re.findall(r"EN-AD-2\.(EN[A-Z]{2})-en-GB\.html", menu)))
    if len(codes) < 40:
        raise SystemExit(f"airports: only {len(codes)} aerodromes in the AIP menu")
    airports = []
    for icao in codes:
        time.sleep(PAUSE)
        _, page = download(f"{base}EN-AD-2.{icao}-en-GB.html")
        airports.append(parse(page, icao))
    return {
        "source": {
            "publisher": "Avinor",
            "title": "AIP Norge, AD 2: ATS communication facilities (2.18) and radio navigation and landing aids (2.19)",
            "url": START,
            "edition": current.group(2),
            "retrieved": datetime.date.today().isoformat(),
            "note": "Voice frequencies are 8.33 kHz channel names as printed, not exact carrier frequencies.",
        },
        "airports": airports,
    }


def main():
    data = fetch()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    n = sum(len(a["communication"]) + len(a["navigation_aids"]) for a in data["airports"])
    print(f"{len(data['airports'])} airports, {n} frequencies, edition {data['source']['edition']}")
    if "--list" in sys.argv:
        for a in data["airports"]:
            for c in a["communication"]:
                print(f"{a['icao']} {a['name']:<32} {c['published']:>12}  {c['service']:<10} {c['callsign']}")
            for c in a["navigation_aids"]:
                print(f"{a['icao']} {a['name']:<32} {c['published']:>12}  {c['type']:<10} {c['ident'] or ''}")


if __name__ == "__main__":
    main()
