#!/usr/bin/env python3
"""Checks the hand-maintained source files and the generated bandplan.json.

Run after editing anything under data/ or tools/:

    python3 tools/build_bandplan.py && python3 tools/check.py

Exits non-zero and lists every problem found.
"""
import itertools
import json
import pathlib
import re
import sys

DATA = pathlib.Path(__file__).resolve().parent.parent / "data"
MAX_HZ = 3_000_000_000_000
problems = []


def load(rel):
    return json.loads((DATA / rel).read_text(encoding="utf-8"))


def check(ok, message):
    if not ok:
        problems.append(message)


def check_range(where, lo, hi, allow_point=False):
    ok = isinstance(lo, int) and isinstance(hi, int) and lo >= 0 and hi <= MAX_HZ and (lo < hi or (allow_point and lo == hi))
    check(ok, f"{where}: bad range {lo}–{hi}")
    return ok


def check_regulation():
    reg = load("nkom/amateur-regulation.json")
    for cls, lic in reg["licence_classes"].items():
        check(lic.get("section"), f"regulation {cls}: no section")
        rows = sorted(lic["bands"], key=lambda r: (r["lower_hz"], r.get("valid_from") or ""))
        for r in rows:
            where = f"regulation {cls} {r['lower_hz']}"
            check_range(where, r["lower_hz"], r["upper_hz"])
            check(r["status"] in ("primary", "secondary"), f"{where}: status {r['status']!r}")
            check(r["max_power_w"] > 0 and r["max_bandwidth_hz"] > 0, f"{where}: power or bandwidth missing")
            check(r["max_bandwidth_hz"] <= r["upper_hz"] - r["lower_hz"], f"{where}: bandwidth wider than the band")
        # Rows in force at the same time must not overlap.
        for a in rows:
            for b in rows:
                if a is b or a["lower_hz"] > b["lower_hz"]:
                    continue
                same_time = (a.get("valid_until") or "9999") >= (b.get("valid_from") or "0000") and \
                            (b.get("valid_until") or "9999") >= (a.get("valid_from") or "0000")
                check(not (same_time and b["lower_hz"] < a["upper_hz"]),
                      f"regulation {cls}: {a['lower_hz']} and {b['lower_hz']} overlap")
    # The limited licence may never allow more than the full licence.
    full = reg["licence_classes"]["full"]["bands"]
    for r in reg["licence_classes"]["limited"]["bands"]:
        cover = [f for f in full if f["lower_hz"] <= r["lower_hz"] and r["upper_hz"] <= f["upper_hz"]]
        check(cover, f"limited band {r['lower_hz']} is not inside a full-licence band")
        check(all(r["max_power_w"] <= f["max_power_w"] for f in cover),
              f"limited band {r['lower_hz']} allows more power than the full licence")


def check_plans():
    for path in sorted([*DATA.glob("nrrl/*.json"), *DATA.glob("iaru-r1/*.json")]):
        rel = path.relative_to(DATA)
        plan = json.loads(path.read_text(encoding="utf-8"))
        check(plan.get("source", {}).get("url"), f"{rel}: no source url")
        for band in plan["bands"]:
            lo, hi = band.get("lower_hz"), band.get("upper_hz")
            for s in band.get("segments", []):
                where = f"{rel} {band['band']} {s['lower_hz']}"
                if not check_range(where, s["lower_hz"], s["upper_hz"], allow_point=True):
                    continue
                if lo is not None:
                    check(lo <= s["lower_hz"] and s["upper_hz"] <= hi, f"{where}: segment outside its band")
                bw = s.get("max_bandwidth_hz")
                check(bw is None or bw > 0, f"{where}: bandwidth {bw}")
            for c in band.get("channels", []):
                for key, value in c.items():
                    if key.endswith("_hz") and value is not None:
                        check(isinstance(value, int) and 0 < value <= MAX_HZ, f"{rel} channel {c.get('name')}: {key}={value}")


def check_generated():
    plan = load("bandplan.json")
    segs = plan["segments"]
    check(segs[0]["lower_hz"] == 0 and segs[-1]["upper_hz"] == MAX_HZ, "bandplan: does not span 0 Hz – 3000 GHz")
    for a, b in itertools.pairwise(segs):
        check(a["upper_hz"] == b["lower_hz"], f"bandplan: gap or overlap at {a['upper_hz']}")
    classes = {"cw", "narrow", "all", "fm", "beacon", "satellite", "tv", "guard", "other"}
    for s in segs:
        where = f"bandplan {s['lower_hz']}"
        for level in ("itu_region1", "eca", "norway"):
            for al in s["allocations"][level]:
                check(al["service"] in plan["services"], f"{where}: service {al['service']!r} has no Norwegian name")
                check(al["status"] in ("primary", "secondary"), f"{where}: status {al['status']!r}")
        am = s["amateur"]
        if not am:
            continue
        check(am["transmit"] == bool(am["regulation"]), f"{where}: transmit flag does not follow the regulation")
        if not am["regulation"]:
            check(am["band_plan"] is None, f"{where}: band plan where the regulation is closed")
            continue
        for r in am["regulation"]["rules"]:
            lo, hi = r["regulation_band_hz"]
            check(lo <= s["lower_hz"] and s["upper_hz"] <= hi, f"{where}: rule does not cover the segment")
            check(r.get("section"), f"{where}: rule without section")
        for p in (am["band_plan"] or {}).get("segments", []):
            check(p["class"] in classes, f"{where}: band plan class {p.get('class')!r}")
            check(s["lower_hz"] <= p["lower_hz"] <= p["upper_hz"] <= s["upper_hz"], f"{where}: band plan part outside the segment")
    opened = sorted((s["lower_hz"], s["upper_hz"]) for s in segs if s["amateur"] and s["amateur"]["transmit"])
    for b in plan["bands"]:
        inside = [o for o in opened if b["lower_hz"] <= o[0] and o[1] <= b["upper_hz"]]
        check(sum(hi - lo for lo, hi in inside) == b["upper_hz"] - b["lower_hz"], f"band {b['name']}: not fully open")
    check(sum(hi - lo for lo, hi in opened) == sum(b["upper_hz"] - b["lower_hz"] for b in plan["bands"]),
          "bandplan: open segments outside the named bands")
    exempt = plan["licence_exempt"]["provisions"]
    check(len(exempt) >= 150, f"licence-exempt: only {len(exempt)} provisions")
    for p in exempt:
        where = f"licence-exempt {p['ref']}"
        check(p["kind"] in ("band", "channels", "mask"), f"{where}: kind {p['kind']!r}")
        check(bool(p["ranges"]) != bool(p["channels"]), f"{where}: needs either ranges or channels")
        check(p["text"] and p["title"], f"{where}: no text")
        for lo, hi in p["ranges"]:
            check_range(where, lo, hi)
        for c in p["channels"]:
            check(isinstance(c, int) and 0 < c <= MAX_HZ, f"{where}: channel {c}")
    licences, sea = plan["licences"], plan["sea_air"]
    check(len(licences) >= 300, f"licences: only {len(licences)} ranges")
    for l in licences:
        where = f"licence of {l['holder']} at {l['lower_hz']}"
        check_range(where, l["lower_hz"], l["upper_hz"])
        check(l["holder"] and l["use"] and len(l["expires"]) == 10, f"{where}: incomplete")
        check(l["holder"].lower().replace(",", "") == l["holder_filed"].lower(), f"{where}: the name for reading is not the name as filed")
        check(l["direction"] in (None, "up", "down"), f"{where}: direction {l['direction']!r}")
    # Nødnett and the railway's GSM-R are long-standing licences; if they vanish the source has changed shape.
    held = {(l["holder_filed"], l["lower_hz"], l["upper_hz"], l["direction"]) for l in licences}
    check(any(h[1:] == (380_000_000, 385_000_000, "up") and "DSB" in h[0] for h in held), "licences: Nødnett 380–385 MHz is missing")
    check(any(h[1:] == (921_000_000, 925_000_000, "down") and "BANE NOR" in h[0] for h in held), "licences: GSM-R 921–925 MHz is missing")
    for b in sea["bands"]:
        check_range(f"sea and air band {b['use']}", b["lower_hz"], b["upper_hz"])
        check(b["kind"] in ("maritime", "aeronautical"), f"sea and air band {b['use']}: kind {b['kind']!r}")
    points = {p["hz"]: p for p in sea["frequencies"]}
    for hz, kind in ((156_800_000, "maritime"), (121_500_000, "aeronautical"), (2_182_000, "maritime"), (518_000, "maritime")):
        check(hz in points and points[hz]["kind"] == kind, f"sea and air: {hz} Hz is missing")
    for alias in plan["search_aliases"]:
        check(alias["words"] and all(w == w.lower().strip() and " " not in w for w in alias["words"]), f"alias {alias['words']}: words must be single and lower case")
        check(alias["says"] and any(alias["holder"] in l["holder_filed"] and alias.get("use", l["use"]) == l["use"] for l in licences),
              f"alias {alias['words']}: no licence of a holder containing {alias['holder']!r} for that use")
    fields = plan["airports"]
    check(len({a["icao"] for a in fields}) >= 40, "airports: fewer than 40 airports have frequencies")
    for a in fields:
        where = f"airport {a['icao']} {a['published']}"
        check(a["airport"] and a["what"] and a["kind"] in ("voice", "navigation"), f"{where}: incomplete")
        check("<" not in a["airport"] and "<" not in a["what"], f"{where}: markup in the text")
        # Voice is VHF or military UHF; navigation aids run from NDB at 190 kHz to ILS glide path below 336 MHz.
        lo, hi = (117_975_000, 400_000_000) if a["kind"] == "voice" else (190_000, 336_000_000)
        check(lo <= a["hz"] <= hi, f"{where}: outside the range for {a['kind']}")
    # Spot checks against the regulation text, to catch a parser that has drifted.
    known = {"§ 8 (11)": ([[433_050_000, 434_790_000]], "10 mW e.r.p."),
             "§ 8 (14)": ([[862_000_000, 863_000_000]], "25 mW e.r.p."),
             "§ 40 (3)": ([[446_000_000, 446_200_000]], "500 mW e.r.p."),
             "§ 11 (7)": ([[2_400_000_000, 2_483_500_000]], "100 mW e.i.r.p.")}
    for p in exempt:
        if p["ref"] in known:
            ranges, limit = known.pop(p["ref"])
            check(p["ranges"] == ranges and p["limit"] == limit, f"licence-exempt {p['ref']}: expected {ranges} {limit}")
    check(not known, f"licence-exempt: missing {sorted(known)}")
    check(plan["exclusion_zones"] and all(z["lower_hz"] < z["upper_hz"] for z in plan["exclusion_zones"]), "bandplan: exclusion zones missing")
    names = [b["name"] for b in plan["bands"]]
    check(len(names) == len(set(names)), "bandplan: duplicate band names")


def check_offline_list():
    """The service worker's install list must name real files, and every script, font and stylesheet."""
    root = DATA.parent
    listed = set(re.findall(r'^  "([^"]+)",$', (root / "sw.js").read_text(encoding="utf-8"), re.M))
    for path in listed - {"./"}:
        check((root / path).is_file(), f"sw.js: {path} does not exist")
    needed = [p.relative_to(root).as_posix() for pattern in ("assets/js/*.js", "assets/fonts/*.woff2", "assets/*.css")
              for p in root.glob(pattern)]
    for path in needed:
        check(path in listed, f"sw.js: {path} is not in the install list")
    manifest = json.loads((root / "manifest.webmanifest").read_text(encoding="utf-8"))
    for icon in manifest["icons"]:
        check((root / icon["src"]).is_file(), f"manifest: {icon['src']} does not exist")


def main():
    check_offline_list()
    check_regulation()
    check_plans()
    check_generated()
    for p in problems:
        print(p)
    print(f"{len(problems)} problems" if problems else "All checks passed")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
