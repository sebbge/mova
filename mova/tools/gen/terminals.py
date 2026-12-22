"""Bus terminal outlines from OpenStreetMap, into 0003_terminals.sql.
Only `amenity=bus_station` drawn as an area.

    python mova/tools/gen/terminals.py
"""

import json
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "mova/lib/transit/migrations/sources/0003_terminals.sql"
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
QUERY = '[out:json];area["ISO3166-1"="UY"]->.uy;way(area.uy)[amenity=bus_station];out geom tags;'
UA = {"User-Agent": "osm-extract/1.0"}
HEADER = "-- bus terminal outlines, OpenStreetMap (ODbL)\n-- by mova/tools/gen/terminals.py\n\n"


def overpass():
    data = urllib.parse.urlencode({"data": QUERY}).encode()
    for url in OVERPASS:
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=UA), timeout=120) as r:
                return json.load(r)["elements"]
        except Exception as e:
            print(f"{url}: {e}")
    raise SystemExit("no Overpass answered")


def quote(text):
    return "'" + text.replace("'", "''") + "'"


def main():
    rows = []
    for way in sorted(overpass(), key=lambda e: e["id"]):
        ring = [(round(p["lon"], 6), round(p["lat"], 6)) for p in way["geometry"]]
        if len(ring) < 4 or ring[0] != ring[-1]:
            continue
        wkt = "POLYGON((" + ",".join(f"{x} {y}" for x, y in ring) + "))"
        name = way.get("tags", {}).get("name", "")
        rows.append(f"  ('way/{way['id']}', {quote(name)}, ST_GeomFromText('{wkt}', 4326))")

    OUT.write_text(
        HEADER + "INSERT INTO terminals (osm_id, name, geom) VALUES\n" + ",\n".join(rows) + ";\n",
        encoding="utf-8",
        newline="\n",
    )
    print(f"{len(rows)} terminals -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
