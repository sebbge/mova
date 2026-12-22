"""Department pieces: outline, lines by company and terminals as SVG paths, plus their bounds.
Needs shapely and the API. Run pnpm format after:
  python pieces.py [uy-mo uy-ca ...]"""

import itertools
import json
import math
import os
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import shapely

from departments import SQL, WEB, parse

API = os.environ.get("PUBLIC_API_URL", "http://127.0.0.1:3000")
OUT = WEB / "src/lib/landing/pieces.json"

# viewBox units
SPAN = 2000
MARGIN = 8
SMOOTHING = 12
DETAIL = 4
COAST = 40
EDGE = 16
STEP = 6
NEAR = 10
RUN_MIN = 28
PIN_GAP = 40
WEIGHT, WEIGHT_FEW = 9, 13
GAP = 2

FEW = 40  # lines
ISLAND_MIN = 0.032
CROP_BELOW = 0.55
CROP_MARGIN = 0.13


def get(path):
    with urllib.request.urlopen(API + path, timeout=60) as res:
        return json.load(res)


def network():
    routes = get("/routes")
    areas = {r["route_id"]: r["area"] for r in routes}
    lines = {(r["route_id"].split("-")[0], r["route_short_name"]) for r in routes if r["area"]}
    slugs = get("/catalog")["companies"]

    def trace(key):
        provider, line = key
        courses = get(f"/line/courses/{provider}/{urllib.parse.quote(line, safe='')}")
        side = courses and (courses[0].get("outbound") or courses[0].get("inbound"))
        if not side:
            return None
        variant = side["variant"].split("-", 1)[1]
        shape = get(f"/variant/{provider}/{urllib.parse.quote(variant, safe='')}")["shape"]
        company = slugs.get((side.get("company") or "").upper(), "unknown")
        return shape and {"area": areas[side["route_id"]], "company": company, "path": shape["coordinates"]}

    with ThreadPoolExecutor(8) as pool:
        return [t for t in pool.map(trace, sorted(lines)) if t]


def blur(values, sigma):
    reach = math.ceil(3 * sigma)
    kernel = np.exp(-((np.arange(-reach, reach + 1) / sigma) ** 2) / 2)
    padded = np.pad(values, ((reach, reach), (0, 0)), mode="edge")
    return np.stack([np.convolve(axis, kernel / kernel.sum(), "valid") for axis in padded.T], 1)


def majority(flags, reach=4):
    padded = np.pad(flags.astype(int), reach, mode="edge")
    return np.convolve(padded, np.ones(2 * reach + 1, int), "valid") > reach


def snap(net, points):
    spots = shapely.points(points)
    return shapely.get_coordinates(shapely.shortest_line(net, spots))[::2], shapely.distance(net, spots)


def pairs(points):
    return "".join(f"{' ' if i and x >= 0 else ''}{x}{'' if y < 0 else ' '}{y}" for i, (x, y) in enumerate(points))


def polyline(points):
    p = np.rint(points).astype(int)
    p = p[np.r_[True, np.any(np.diff(p, axis=0), axis=1)]]
    return f"M{pairs(p[:1])}l{pairs(np.diff(p, axis=0))}"


def blob(points):
    p = np.rint(points[:-1] / 2).astype(int) * 2
    middles = (p + np.roll(p, -1, 0)) // 2
    steps = np.diff(middles, axis=0, append=middles[:1])
    return f"M{pairs(middles[:1])}q{pairs([p[1] - middles[0], steps[0]])}t{pairs(steps[1:])}z"


class Ribbons:
    """Lines of each company side by side on the streets they share."""

    def __init__(self, own, weight):
        self.near = max(NEAR, weight)
        self.pitch = weight + GAP
        streets = {company: self.once(lines) for company, lines in own.items()}
        self.order = sorted(streets, key=lambda c: -sum(s.length for s in streets[c]))
        self.paths, self.nets = {}, {}
        for company in self.order:
            self.paths[company] = [self.aligned(s) for s in streets[company]]
            self.nets[company] = shapely.multilinestrings([shapely.linestrings(p) for p in self.paths[company]])
            shapely.prepare(self.nets[company])
        axis = self.rarest()
        self.steps = {}
        for company, paths in self.paths.items():
            paths = self.paths[company] = [p if (p[-1] - p[0]) @ axis > 0 else p[::-1] for p in paths]
            steps = np.vstack([np.stack([p[:-1], p[1:]], 1) for p in paths])
            self.steps[company] = shapely.STRtree(shapely.linestrings(steps)), steps[:, 1] - steps[:, 0]

    def once(self, lines):
        streets, covered = [], shapely.Polygon()
        for line in sorted(lines, key=lambda s: -s.length):
            rest = shapely.multilinestrings([*self.onward(line)]).difference(covered)
            fresh = [part for part in shapely.get_parts(shapely.line_merge(rest)) if part.length > RUN_MIN]
            streets += fresh
            covered = shapely.union_all([covered, *(part.buffer(self.near, quad_segs=3) for part in fresh)])
        return sorted(streets, key=lambda s: -s.length)

    def onward(self, line):
        points = shapely.get_coordinates(shapely.segmentize(line.simplify(0.6), STEP))
        apart = np.linalg.norm(points[:, None] - points[None], axis=2)
        apart[np.triu_indices(len(points), -4 * self.near // STEP)] = np.inf
        again = majority(apart.min(1) < self.near)
        for back, run in itertools.groupby(range(len(points)), key=lambda i: again[i]):
            run = list(run)
            if not back and len(run) > 1:
                yield shapely.linestrings(points[run])

    def aligned(self, street):
        points = shapely.get_coordinates(shapely.segmentize(street, STEP))
        if self.nets:
            spots, far = zip(*(snap(net, points) for net in self.nets.values()))
            best = np.argmin(far, 0)
            spot, far = np.array(spots)[best, np.arange(len(points))], np.min(far, 0)
            points = np.where((majority(far < self.near) & (far < 2 * self.near))[:, None], spot, points)
        return points

    def rarest(self):
        steps = np.vstack([np.diff(p, axis=0) for paths in self.paths.values() for p in paths])
        turns = np.degrees(np.arctan2(steps[:, 1], steps[:, 0])) % 180
        lengths = np.histogram(turns, 36, (0, 180), weights=np.hypot(*steps.T))[0]
        crowd = sum(np.roll(lengths, k) for k in range(-2, 3))
        angle = math.radians(5 * int(np.argmin(crowd)) + 2.5)
        return np.array([-math.sin(angle), math.cos(angle)])

    def shifts(self, company, points):
        spots, rank = shapely.points(points), self.order.index(company)
        beside = [c == company or majority(shapely.dwithin(self.nets[c], spots, GAP * 2)) for c in self.order]
        beside = np.stack([np.broadcast_to(b, len(points)) for b in beside]).astype(int)
        slot = beside[:rank].sum(0) - (beside.sum(0) - 1) / 2
        ahead = np.gradient(blur(points, 1.5), axis=0)
        ahead /= np.linalg.norm(ahead, axis=1, keepdims=True) + 1e-9
        leader = np.argmax(beside, 0)
        for i, (tree, steps) in enumerate(self.steps[c] for c in self.order[:rank]):
            against = (steps[tree.nearest(spots)] * ahead).sum(1) < 0
            slot = np.where((leader == i) & majority(against), -slot, slot)
        return blur(np.stack([-ahead[:, 1], ahead[:, 0]], 1) * slot[:, None] * self.pitch, 2)

    def lines(self, company):
        drawn = [blur(points, 0.9) + self.shifts(company, points) for points in self.paths[company]]
        shapes = [shapely.linestrings(points) for points in drawn]
        for i, points in enumerate(drawn if len(drawn) > 1 else []):
            others = shapely.multilinestrings(shapes[:i] + shapes[i + 1 :])
            ends, far = snap(others, points[[0, -1]])
            joined = far < 4 * self.near
            drawn[i] = np.vstack([ends[:1][joined[:1]], points, ends[1:][joined[1:]]])
        return [shapely.get_coordinates(shapely.linestrings(points).simplify(0.8)) for points in drawn]


class Piece:
    def __init__(self, polys, traces, stops):
        outers = [np.array(poly[0]) for poly in polys]
        south, north = (f(np.concatenate(outers)[:, 1]) for f in (np.min, np.max))
        self.scale = np.array([math.cos(math.radians((south + north) / 2)), -1])
        self.origin = np.zeros(2)

        paths = [np.array(t["path"]) for t in traces]
        land = self.land(outers)
        if paths:
            land = self.crop(land, shapely.union_all([shapely.linestrings(self.project(p)) for p in paths]))
        x0, y0, x1, y1 = shapely.union_all(self.mainland(land)).bounds
        zoom = SPAN / max(x1 - x0, y1 - y0)
        self.scale *= zoom
        self.origin = (np.array([x0, y0]) * zoom - MARGIN) / self.scale
        self.size = [round((x1 - x0) * zoom) + 2 * MARGIN, round((y1 - y0) * zoom) + 2 * MARGIN]

        land = shapely.transform(land, lambda p: (p - [x0, y0]) * zoom + MARGIN)
        land = land.buffer(-SMOOTHING).buffer(2 * SMOOTHING).buffer(-SMOOTHING)
        parts = [shapely.Polygon(p.exterior) for p in self.mainland(land)]
        self.outlines = [shapely.get_coordinates(p.exterior.simplify(DETAIL)) for p in parts]

        inside = shapely.union_all(parts).buffer(-EDGE)
        own = defaultdict(list)
        for trace, path in zip(traces, paths):
            own[trace["company"]] += self.runs(self.project(path), inside)
        self.weight = WEIGHT if len(traces) >= FEW else WEIGHT_FEW
        self.ribbons = Ribbons(own, self.weight) if own else None
        self.pins = self.spread(stops, inside)

    def project(self, points):
        return (points - self.origin) * self.scale

    def land(self, outers):
        return shapely.union_all([shapely.Polygon(self.project(o)).buffer(0) for o in outers])

    @staticmethod
    def mainland(land):
        x0, y0, x1, y1 = land.bounds
        return [p for p in shapely.get_parts(land) if p.area > (ISLAND_MIN * max(x1 - x0, y1 - y0)) ** 2]

    @staticmethod
    def crop(land, lines):
        x0, y0, x1, y1 = lines.intersection(land).bounds
        left, bottom, right, top = land.bounds
        if (x1 - x0) * (y1 - y0) >= CROP_BELOW * (right - left) * (top - bottom):
            return land
        margin = max(x1 - x0, y1 - y0) * CROP_MARGIN
        corner = margin * 1.4
        inset = corner - margin
        return land.intersection(shapely.box(x0 + inset, y0 + inset, x1 - inset, y1 - inset).buffer(corner))

    @staticmethod
    def runs(path, inside):
        spots = shapely.points(path)
        off = shapely.distance(spots, inside)
        for near, run in itertools.groupby(range(len(path)), key=lambda i: off[i] < COAST):
            kept = [i for i in run if not off[i]]
            if not near or len(kept) < 2:
                continue
            pulled = shapely.shortest_line(inside, spots[kept[0] : kept[-1] + 1])
            line = shapely.linestrings(shapely.get_coordinates(pulled)[::2])
            if line.length > RUN_MIN:
                yield line

    def spread(self, stops, inside):
        pins = []
        spots, far = snap(inside, self.project(np.array([(s["lng"], s["lat"]) for s in stops]).reshape(-1, 2)))
        for x, y in spots[far < COAST]:
            if all(math.dist((x, y), p) > PIN_GAP for p in pins):
                pins.append((round(x), round(y)))
        return pins

    def rings(self):
        outlines = [shapely.get_coordinates(shapely.linestrings(o).simplify(SMOOTHING))[:-1] for o in self.outlines]
        return [[round(float(c), 4) for p in o / self.scale + self.origin for c in p] for o in outlines]

    def data(self):
        west, north = self.origin
        east, south = np.array(self.size) / self.scale + self.origin
        ribbons = self.ribbons
        return {
            "size": self.size,
            "bounds": [[round(float(v), 5) for v in p] for p in ((west, south), (east, north))],
            "land": "".join(map(blob, self.outlines)),
            "weight": self.weight,
            "lines": {c: "".join(map(polyline, ribbons.lines(c))) for c in ribbons.order} if ribbons else {},
            "pins": self.pins,
            "rings": self.rings(),
        }


def main():
    areas = dict(parse(SQL.read_text(encoding="utf-8")))
    pieces = json.loads(OUT.read_text()) if OUT.exists() else {}
    traces = network()
    for code in sys.argv[1:] or sorted(areas):
        own = [t for t in traces if t["area"] == code]
        national = [s for s in get(f"/stops?area={code}") if s["id"].startswith("uy-") and not s.get("lineless")]
        pieces[code] = Piece(areas[code], own, [s for s in national if s.get("terminal") or not own]).data()
        print(f"{code}: {len(own)} lines, {len(json.dumps(pieces[code])) / 1024:.1f} KB")
    OUT.write_text(json.dumps(dict(sorted(pieces.items()))), newline="\n")


if __name__ == "__main__":
    main()
