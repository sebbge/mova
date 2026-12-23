"""Interdepartmental routes and stops for the landing map: each known course along the MTOP roads.
Needs shapely and the API. Run pnpm format after."""

import heapq
import json
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from itertools import pairwise

import numpy as np
import shapely

from departments import HEADER, WEB, project
from pieces import Ribbons, get, polyline

OUT = WEB / "src/lib/landing/national.ts"

ROADS = "https://geoservicios.mtop.gub.uy/geoserver/inf_tte_ttelog_terrestre/ows"
LAYER = "inf_tte_ttelog_terrestre:v_camineria_nacional"

PROVIDER = "inter"
NODE_DECIMALS = 4
DETOUR = 2.5
SCALE = 4
WEIGHT = 5
DETAIL = 1.2


def download():
    query = urllib.parse.urlencode({
        "service": "WFS",
        "version": "2.0.0",
        "request": "GetFeature",
        "typeNames": LAYER,
        "outputFormat": "application/json",
        "srsName": "EPSG:4326",
    })
    with urllib.request.urlopen(f"{ROADS}?{query}", timeout=300) as res:
        return json.load(res)["features"]


def courses():
    lines = {r["route_short_name"] for r in get("/routes") if r["route_id"].startswith(f"{PROVIDER}-")}

    def stops(variant):
        found = get(f"/variant/{PROVIDER}/{variant.split('-', 1)[1]}")["stops"]
        return [s for s in found if s.get("area")]

    with ThreadPoolExecutor(8) as pool:
        found = pool.map(lambda s: get(f"/line/courses/{PROVIDER}/{urllib.parse.quote(s, safe='')}"), sorted(lines))
        sides = [side for course in found for c in course for side in (c.get("outbound"), c.get("inbound")) if side]
        return list(pool.map(stops, sorted({v for side in sides for v in side["variants"]})))


class Roads:
    def __init__(self, features):
        self.links = defaultdict(list)
        for f in features:
            cost = 1 if f["properties"]["jurisdiccion"] == "NACIONAL" else DETOUR
            for line in (f["geometry"] or {}).get("coordinates", []):
                path = [project(p) for p in line]
                length = cost * sum(np.hypot(*np.subtract(a, b)) for a, b in pairwise(path))
                a, b = (tuple(round(c, NODE_DECIMALS) for c in p[:2]) for p in (line[0], line[-1]))
                self.links[a].append((b, length, path))
                self.links[b].append((a, length, path[::-1]))
        self.nodes = list(self.links)
        self.tree = shapely.STRtree(shapely.points([project(n) for n in self.nodes]))

    def nearest(self, stop):
        return self.nodes[self.tree.nearest(shapely.Point(project((stop["lng"], stop["lat"]))))]

    def path(self, start, end):
        best, back, queue = {start: 0}, {}, [(0, start)]
        while queue:
            cost, node = heapq.heappop(queue)
            if node == end:
                break
            if cost > best[node]:
                continue
            for other, length, path in self.links[node]:
                if cost + length < best.get(other, np.inf):
                    best[other] = cost + length
                    back[other] = node, path
                    heapq.heappush(queue, (cost + length, other))
        steps = []
        while end in back:
            end, path = back[end]
            steps.append(path)
        return [p for path in reversed(steps) for p in path]


def main():
    trips = courses()
    stops = {s["stop_id"]: s for trip in trips for s in trip}
    legs = {tuple(sorted((a["stop_id"], b["stop_id"]))) for trip in trips for a, b in pairwise(trip)}
    roads = Roads(download())
    nodes = {id: roads.nearest(s) for id, s in stops.items()}
    spots = {id: project((s["lng"], s["lat"])) for id, s in stops.items()}
    paths = [[spots[a], *roads.path(nodes[a], nodes[b]), spots[b]] for a, b in sorted(legs)]
    lines = [line for p in paths if (line := shapely.LineString(np.array(p) * SCALE)).length > WEIGHT]
    routes = [
        polyline(shapely.get_coordinates(shapely.LineString(points).simplify(DETAIL)))
        for points in Ribbons({PROVIDER: lines}, WEIGHT).lines(PROVIDER)
    ]
    dots = sorted({f"M{round(x * SCALE)} {round(y * SCALE)}h0" for x, y in spots.values()})
    OUT.write_text(
        HEADER.replace("departments.py", "national.py")
        + f"export const NATIONAL_SCALE = {1 / SCALE};\n"
        + f"export const NATIONAL_ROUTES = '{''.join(routes)}';\n"
        + f"export const NATIONAL_STOPS = '{''.join(dots)}';\n",
        encoding="utf-8",
        newline="\n",
    )
    print(f"{len(trips)} courses, {len(legs)} legs, {len(routes)} roads, {len(dots)} stops, {OUT.stat().st_size} B")


if __name__ == "__main__":
    main()
