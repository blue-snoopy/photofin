#!/usr/bin/env python3
"""Build landmarks.json (bundled landmark database) from Wikidata (CC0).

Usage: python3 tools/build_landmarks.py landmarks.json
Each landmark: [qid, name, lat, lon, radius_m, parent_index_or_-1, kind]
Photos are matched to the nearest landmark whose radius covers them; a
"resort" (an item that several landmarks are part of, like Walt Disney World)
catches photos between its parks.
"""
import json
import math
import sys
import time
import urllib.parse
import urllib.request

UA = "photofin-landmark-build/0.1 (https://github.com/blue-snoopy/photofin)"
ENDPOINT = "https://query.wikidata.org/sparql"

# (kind, class QID, use subclasses, min sitelinks, default radius m)
CATEGORIES = [
    ("park", "Q194195", True, 3, 900),      # amusement / theme / water parks
    ("zoo", "Q43501", True, 5, 500),
    ("aquarium", "Q2281788", True, 5, 250),
    ("stadium", "Q483110", True, 12, 300),
    ("arena", "Q641226", False, 12, 200),
    ("national park", "Q46169", True, 5, 8000),
    ("museum", "Q33506", False, 30, 150),
    ("art museum", "Q207694", False, 30, 150),
    ("tower", "Q12518", True, 40, 500),
    ("bridge", "Q12280", True, 35, 400),
    ("monument", "Q4989906", False, 25, 150),
    ("castle", "Q23413", False, 20, 300),
    ("palace", "Q16560", False, 25, 300),
    ("cathedral", "Q2977", False, 30, 150),
    ("church", "Q16970", False, 50, 120),
    ("skyscraper", "Q11303", False, 25, 120),
    ("square", "Q174782", False, 30, 200),
    ("urban park", "Q22698", False, 20, 600),
    ("botanical garden", "Q167346", False, 15, 400),
    ("beach", "Q40080", False, 15, 800),
    ("ski resort", "Q130003", False, 10, 2500),
    ("waterfall", "Q34038", False, 25, 600),
    ("lighthouse", "Q39715", False, 20, 200),
    ("archaeological site", "Q839954", False, 30, 500),
    ("tourist attraction", "Q570116", False, 12, 300),
    ("world heritage", None, False, 0, 1000),   # P1435 = World Heritage Site
]


def sparql(q, tries=4):
    url = ENDPOINT + "?" + urllib.parse.urlencode({"query": q, "format": "json"})
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/sparql-results+json"})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)["results"]["bindings"]
        except Exception as e:  # noqa: BLE001 — retry on timeouts / 429
            print(f"  retry {i + 1}: {e}", file=sys.stderr)
            time.sleep(10 * (i + 1))
    raise SystemExit("Wikidata query failed")


def query(kind, cls, sub, minsl):
    if cls is None:
        match = "?i wdt:P1435 wd:Q9259 ."
    else:
        match = f"?i wdt:P31{'/wdt:P279*' if sub else ''} wd:{cls} ."
    return f"""SELECT ?i ?label ?c ?sl ?area ?unit ?p WHERE {{
      {match}
      ?i wdt:P625 ?c ; wikibase:sitelinks ?sl .
      FILTER(?sl >= {minsl})
      OPTIONAL {{ ?i p:P2046/psv:P2046 [ wikibase:quantityAmount ?area ; wikibase:quantityUnit ?unit ] }}
      OPTIONAL {{ ?i wdt:P361 ?p }}
      ?i rdfs:label ?label . FILTER(LANG(?label) = "en")
    }}"""


# area units -> km²
UNITS = {"Q712226": 1, "Q35852": 0.01, "Q81292": 0.00404686, "Q25343": 1e-6, "Q232291": 2.58999, "Q857027": 1e-4}


def area_km2(b):
    try:
        a = float(b["area"]["value"])
        f = UNITS.get(b.get("unit", {}).get("value", "").rsplit("/", 1)[-1])
        return a * f if f else None
    except (KeyError, ValueError):
        return None


def add_rows(items, rows, kind, rad):
    n = 0
    for b in rows:
        qid = b["i"]["value"].rsplit("/", 1)[1]
        c = b["c"]["value"]
        if not c.startswith("Point("):
            continue
        lon, lat = map(float, c[6:-1].split())
        it = items.get(qid)
        if not it:
            it = items[qid] = {"q": qid, "name": b["label"]["value"], "lat": lat, "lon": lon, "r": rad,
                               "kind": kind, "sl": int(b["sl"]["value"]), "parents": set(), "area": None}
            n += 1
        a = area_km2(b)
        if a and 0 < a < 50000 and not it["area"]:
            it["area"] = a
            it["r"] = max(rad * 0.4, min(math.sqrt(a / math.pi) * 1000 * 1.15, 30000))
        if "p" in b:
            it["parents"].add(b["p"]["value"].rsplit("/", 1)[1])
    return n


def main(dst):
    items = {}
    for kind, cls, sub, minsl, rad in CATEGORIES:
        rows = sparql(query(kind, cls, sub, minsl))
        n = add_rows(items, rows, kind, rad)
        print(f"{kind:20} {len(rows):6} rows, {n:6} new", file=sys.stderr)
        time.sleep(2)

    # fetch "part of" parents we don't have yet (e.g. Universal Orlando Resort) so they can group their parks
    counts = {}
    for it in items.values():
        for p in it["parents"]:
            counts[p] = counts.get(p, 0) + 1
    missing = [p for p, n in counts.items() if n >= 2 and p not in items]
    for i in range(0, len(missing), 200):
        vals = " ".join(f"wd:{q}" for q in missing[i:i + 200])
        rows = sparql(f"""SELECT ?i ?label ?c ?sl ?area ?unit WHERE {{ VALUES ?i {{ {vals} }}
          ?i wdt:P625 ?c ; wikibase:sitelinks ?sl .
          OPTIONAL {{ ?i p:P2046/psv:P2046 [ wikibase:quantityAmount ?area ; wikibase:quantityUnit ?unit ] }}
          ?i rdfs:label ?label . FILTER(LANG(?label) = "en") }}""")
        print(f"{'parents':20} {len(rows):6} rows, {add_rows(items, rows, 'group', 1000):6} new", file=sys.stderr)
        time.sleep(2)

    # parents that are themselves landmarks become "resorts" covering their children
    children = {}
    for it in items.values():
        for p in it["parents"]:
            if p in items and p != it["q"]:
                children.setdefault(p, []).append(it)
    for pq, kids in children.items():
        if len(kids) < 2:
            continue
        par = items[pq]
        par["kind"] = "resort"
        far = max(haversine(par, k) + k["r"] for k in kids)
        par["r"] = min(max(par["r"] if par["area"] else 0, far + 1500), 25000)

    # a "group" parent with fewer than 2 children isn't useful on its own
    items = {q: it for q, it in items.items() if it["kind"] != "group"}

    # fold small landmarks that sit inside a theme park or zoo into it (The Seas with Nemo → Epcot)
    vals = list(items.values())
    absorbers = [x for x in vals if x["kind"] in ("park", "zoo")]
    drop = set()
    for it in vals:
        if it["kind"] == "resort":
            continue
        for big in absorbers:
            # the container must be more prominent (more Wikipedia languages): area data is unreliable
            # and only fold things that are part of it or minor, never a sister park (Islands of Adventure ≠ Universal Studios)
            if (big is not it and big["sl"] > it["sl"] and haversine(big, it) < big["r"]
                    and (big["q"] in it["parents"] or it["sl"] < 10)):
                drop.add(it["q"])
                break
    items = {q: it for q, it in items.items() if q not in drop}
    print(f"folded {len(drop)} landmarks into the parks/zoos around them", file=sys.stderr)

    # landmarks without a resort parent but inside a resort's area join it (DisneyQuest → Walt Disney World)
    resorts = [x for x in items.values() if x["kind"] == "resort"]
    for it in items.values():
        if it["kind"] == "resort" or any(p in items and items[p]["kind"] == "resort" for p in it["parents"]):
            continue
        inside = [r for r in resorts if haversine(r, it) < r["r"] * 0.8]
        if inside:
            it["parents"].add(min(inside, key=lambda r: haversine(r, it) / r["r"])["q"])
    order = sorted(items.values(), key=lambda x: (-x["sl"], x["q"]))
    idx = {it["q"]: i for i, it in enumerate(order)}
    out = []
    for it in order:
        par = next((idx[p] for p in sorted(it["parents"]) if p in idx and items[p]["kind"] == "resort" and p != it["q"]), -1)
        out.append([it["q"], it["name"], round(it["lat"], 5), round(it["lon"], 5), round(it["r"]), par, it["kind"]])
    json.dump({"source": "Wikidata (CC0)", "built": time.strftime("%Y-%m-%d"), "landmarks": out},
              open(dst, "w"), separators=(",", ":"), ensure_ascii=False)
    print(f"{dst}: {len(out)} landmarks, {sum(1 for x in out if x[6] == 'resort')} resorts", file=sys.stderr)


def haversine(a, b):
    r = math.pi / 180
    d = math.sin((b["lat"] - a["lat"]) * r / 2) ** 2 + math.cos(a["lat"] * r) * math.cos(b["lat"] * r) * math.sin((b["lon"] - a["lon"]) * r / 2) ** 2
    return 12742000 * math.asin(math.sqrt(d))


if __name__ == "__main__":
    main(sys.argv[1])
