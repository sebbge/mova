"""Ground with local service, for departments covered only in part.
Needs shapely and the API. Run pnpm format after."""

import shapely

from departments import HEADER, SQL, SVG_TOLERANCE, WEB, parse, point, project, simplify
from pieces import get

OUT = WEB / "src/lib/landing/covered.ts"
WHOLE = {"uy-mo", "uy-ca"}

# viewBox units
GROW = 0.8
ROUND = 1.6
DETAIL = 0.12
MIN_AREA = 10


def polygon(rings):
    return shapely.Polygon([project(p) for p in rings[0]]).buffer(0)


def local_stops(area):
    served = [s for s in get(f"/stops?area={area}") if s["services"] != ["inter"] and not s.get("lineless")]
    return shapely.MultiPoint([project((s["lng"], s["lat"])) for s in served])


def main():
    catalog = get("/catalog")
    national = {p["id"] for p in catalog["providers"] if p["authority"] == catalog["country"]["id"]}
    served = shapely.union_all([
        polygon(rings)
        for f in get("/coverage")["features"]
        if f["properties"]["provider"] not in national
        for rings in f["geometry"]["coordinates"]
    ])
    served = served.buffer(GROW + ROUND).buffer(-2 * ROUND).buffer(ROUND)

    outlines = simplify(dict(parse(SQL.read_text(encoding="utf-8"))), SVG_TOLERANCE)
    entries = []
    for region in catalog["regions"]:
        code = region["id"]
        if code in WHOLE or not (region["lines"] or region["live_only"]):
            continue
        ground = served.intersection(shapely.union_all([polygon([ring]) for ring in outlines[code]]))
        pieces = [p for p in shapely.get_parts(ground) if p.area > MIN_AREA]
        if not region["live_only"]:
            stops = local_stops(code)
            pieces = [p for p in pieces if p.intersects(stops)]
        parts = [p.exterior.simplify(DETAIL).coords[:-1] for p in pieces]
        entries.append(f"  '{code}': '{''.join('M' + 'L'.join(map(point, p)) + 'Z' for p in parts)}',")
        print(f"{code}: {len(parts)} parts, {len(entries[-1])} B")
    OUT.write_text(
        HEADER.replace("departments.py", "covered.py")
        + "export const COVERED_PATHS: Record<string, string> = {\n" + "\n".join(entries) + "\n};\n",
        encoding="utf-8",
        newline="\n",
    )


if __name__ == "__main__":
    main()
