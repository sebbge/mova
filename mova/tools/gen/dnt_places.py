"""Coordinates for the places of the DNT long-distance timetable, into lugares.csv.
Rows with `fuente=manual` are kept.

    python mova/tools/gen/dnt_places.py
"""

import csv
import io
import json
import math
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "mova/lib/providers/dnt/data/lugares.csv"
CKAN = "https://catalogodatos.gub.uy/api/3/action/package_show?id="
DATASET = "ministerio-de-transporte-y-obras-publicas-horarios-de-omnibus-en-lineas-interdepartamentales"
IDE = "https://direcciones.ide.uy/api/v1/geocode/candidates?"
OVERPASS = "https://overpass-api.de/api/interpreter"
STATIONS = '[out:json];area["ISO3166-1"="UY"]->.uy;nwr(area.uy)[amenity=bus_station];out center;'
NOMINATIM = "https://nominatim.openstreetmap.org/search?"
UA = {"User-Agent": "osm-extract/1.0"}
TERMINAL_RADIUS_M = 3000


def fetch(url, data=None):
    with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=UA), timeout=120) as r:
        return r.read()


def get(url, data=None):
    return json.loads(fetch(url, data))


def resources():
    return {r["url"].rsplit("/", 1)[-1]: r["url"] for r in get(CKAN + DATASET)["result"]["resources"]}


def rows(url):
    return list(csv.DictReader(io.StringIO(fetch(url).decode("latin-1")), delimiter=";"))


def meters(a, b):
    dy = (a[0] - b[0]) * 111_320
    dx = (a[1] - b[1]) * 111_320 * math.cos(math.radians(a[0]))
    return math.hypot(dx, dy)


def minutes(hour):
    h, m = hour.split(":")
    return int(h) * 60 + int(m)


def locality(name, department):
    q = urllib.parse.urlencode({"q": f"{name}, {department}", "limit": 10})
    for c in get(IDE + q):
        if c["type"] == "LOCALIDAD" and c["departamento"] == department and c["lat"]:
            return c["lat"], c["lng"]
    return None


def abroad(name, department, country):
    q = urllib.parse.urlencode({"q": f"{name.replace('(RA)', '')}, {department}, {country}", "format": "json", "limit": 1})
    time.sleep(1.1)
    hit = get(NOMINATIM + q)
    return (float(hit[0]["lat"]), float(hit[0]["lon"])) if hit else None


def stations():
    found = get(OVERPASS, urllib.parse.urlencode({"data": STATIONS}).encode())["elements"]
    return [(e.get("lat") or e["center"]["lat"], e.get("lon") or e["center"]["lon"]) for e in found]


def shifts(timetable):
    by = defaultdict(list)
    for r in timetable:
        by[(r["Cod_Empresa"], r["Id.Turno"])].append(r)
    out = {}
    for shift, passes in by.items():
        start = minutes(passes[0]["H.Salida"])
        out[shift] = sorted(((r["Cod_Lugar"], (minutes(r["Hora"]) - start) % 1440) for r in passes), key=lambda x: x[1])
    return out


def interpolate(passes_by_shift, coords):
    """Junctions and kilometre marks, between their neighbours of the shift by time."""
    guess = defaultdict(list)
    for passes in passes_by_shift.values():
        for i, (place, t) in enumerate(passes):
            if place in coords:
                continue
            before = next(((p, tt) for p, tt in reversed(passes[:i]) if p in coords), None)
            after = next(((p, tt) for p, tt in passes[i + 1 :] if p in coords), None)
            if not before or not after or after[1] == before[1]:
                continue
            f = (t - before[1]) / (after[1] - before[1])
            a, b = coords[before[0]], coords[after[0]]
            guess[place].append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f))
    return {p: (sum(x[0] for x in xs) / len(xs), sum(x[1] for x in xs) / len(xs)) for p, xs in guess.items()}


def main():
    urls = resources()
    timetable = rows(next(url for name, url in urls.items() if name.startswith("horarios_largadistancia")))
    catalog = {
        r["Cod_Lugar"]: {"NOMBRE_LUGAR": r["Lugar"], "DEPTO_LUGAR": r["Depto.Lugar"], "PAIS_LUGAR": "URUGUAY"}
        for r in timetable
    } | {r["ID_LUGAR"]: r for r in rows(urls["codigos_lugares.csv"])}

    with OUT.open(encoding="utf-8") as f:
        previous = {r["cod_lugar"]: r for r in csv.DictReader(f, delimiter=";")}
    coords, source, stop = {}, {}, {}

    def keep(kind):
        for code, r in previous.items():
            if r["fuente"] == kind:
                coords[code], source[code] = (float(r["lat"]), float(r["lon"])), kind

    keep("manual")
    stop.update({code: previous[code]["parada"] for code in coords})
    used = sorted({r["Cod_Lugar"] for r in timetable} | coords.keys(), key=int)
    try:
        terminals = stations()
    except urllib.error.URLError as e:
        print(f"overpass: {e}; previous terminals kept")
        terminals = []
        keep("osm-terminal")

    for code in used:
        if code in coords:
            continue
        name, department, country = (catalog[code][k] for k in ("NOMBRE_LUGAR", "DEPTO_LUGAR", "PAIS_LUGAR"))
        if country != "URUGUAY":
            point = abroad(name, department, country)
            if point:
                coords[code], source[code] = point, "nominatim"
            continue
        point = locality(name, department)
        if not point:
            continue
        near = min(terminals, key=lambda t: meters(t, point), default=None)
        if near and meters(near, point) <= TERMINAL_RADIUS_M:
            coords[code], source[code] = near, "osm-terminal"
        else:
            coords[code], source[code] = point, "ide-localidad"

    for code, point in interpolate(shifts(timetable), coords).items():
        coords[code], source[code] = point, "interpolado"

    count = defaultdict(int)
    with OUT.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, delimiter=";", lineterminator="\n")
        w.writerow(["cod_lugar", "nombre", "parada", "depto", "pais", "lat", "lon", "fuente"])
        for code in used:
            c, kind = catalog[code], source.get(code, "")
            lat, lon = (f"{x:.6f}" for x in coords[code]) if code in coords else ("", "")
            name = stop.get(code) or ("TERMINAL " + c["NOMBRE_LUGAR"] if kind == "osm-terminal" else "")
            w.writerow([code, c["NOMBRE_LUGAR"], name, c["DEPTO_LUGAR"], c["PAIS_LUGAR"], lat, lon, kind])
            count[kind or "not found"] += 1
    print(dict(count), f"-> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
