#!/usr/bin/env python3
"""Build static/world.json (projected SVG path data) for the Places map.

Inputs (TopoJSON, from npm, data public domain: Natural Earth / US Census):
  countries-50m.json  https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json
  states-10m.json     https://cdn.jsdelivr.net/npm/us-atlas@3/states-10m.json

Usage: python3 tools/build_map.py <dir with the json files> static/world.json
The projection (Natural Earth I) must match project() in static/app.js.
"""
import json
import math
import sys

S = 200.0           # scale
X0, Y0 = 2.75, 1.32  # offsets so all coordinates are positive
LAT_MIN = -58.0     # crop (Antarctica is dropped anyway)
TOL = 0.05          # simplification tolerance in output units


def project(lon, lat):
    lam, phi = math.radians(lon), math.radians(max(lat, LAT_MIN))
    p2 = phi * phi
    p4 = p2 * p2
    x = lam * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4)))
    y = phi * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)))
    return (x + X0) * S, (Y0 - y) * S


def decode_arcs(topo):
    sx, sy = topo["transform"]["scale"]
    tx, ty = topo["transform"]["translate"]
    out = []
    for arc in topo["arcs"]:
        x = y = 0
        pts = []
        for dx, dy in arc:
            x += dx
            y += dy
            pts.append((x * sx + tx, y * sy + ty))
        out.append(pts)
    return out


def arc_usage(geoms, skip_ids=()):
    use = {}
    for g in geoms:
        if str(g.get("id")) in skip_ids:
            continue
        polys = [g["arcs"]] if g["type"] == "Polygon" else g["arcs"] if g["type"] == "MultiPolygon" else []
        for poly in polys:
            for ring in poly:
                for a in ring:
                    i = a if a >= 0 else ~a
                    use[i] = use.get(i, 0) + 1
    return use


def simplify(pts, tol):
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    if math.hypot(pts[-1][0] - pts[0][0], pts[-1][1] - pts[0][1]) < 1e-9:
        # closed ring (an island drawn as one loop): anchor on the farthest point, else every
        # point measures zero distance to the degenerate first-last "line" and the ring vanishes
        far = max(range(1, len(pts) - 1), key=lambda i: math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]))
        keep[far] = True
        stack = [(0, far), (far, len(pts) - 1)]
    else:
        stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy) or 1e-9
        best, bi = 0.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            d = abs(dy * px - dx * py + bx * ay - by * ax) / L
            if d > best:
                best, bi = d, i
        if best > tol and bi > 0:
            keep[bi] = True
            stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


def to_path(arcs, idxs):
    parts = []
    half = X0 * S
    for i in sorted(idxs):
        pts = [project(lon, lat) for lon, lat in arcs[i]]
        # split where a line would jump across the whole map (antimeridian)
        runs, cur = [], [pts[0]]
        for p in pts[1:]:
            if abs(p[0] - cur[-1][0]) > half:
                runs.append(cur)
                cur = [p]
            else:
                cur.append(p)
        runs.append(cur)
        for run in runs:
            run = simplify(run, TOL)
            if len(run) < 2:
                continue
            x, y = round(run[0][0], 1), round(run[0][1], 1)
            seg = [f"M{x:g} {y:g}"]
            for px, py in run[1:]:
                px, py = round(px, 1), round(py, 1)
                dx, dy = round(px - x, 1), round(py - y, 1)
                if dx or dy:
                    seg.append(f"l{dx:g} {dy:g}")
                x, y = px, py
            parts.append("".join(seg))
    return "".join(parts).replace(" -", "-")


def main(src, dst):
    world = json.load(open(f"{src}/countries-50m.json"))
    us = json.load(open(f"{src}/states-10m.json"))
    warcs = decode_arcs(world)
    wuse = arc_usage(world["objects"]["countries"]["geometries"], skip_ids=("010",))  # 010 = Antarctica
    coast = [i for i, n in wuse.items() if n == 1]
    borders = [i for i, n in wuse.items() if n > 1]
    uarcs = decode_arcs(us)
    uuse = arc_usage(us["objects"]["states"]["geometries"])
    states = [i for i, n in uuse.items() if n > 1]
    x1, _ = project(180, 0)
    _, y1 = project(0, LAT_MIN)
    _, y0 = project(0, 84)
    out = {
        "w": round(x1, 1), "y0": round(y0, 1), "h": round(y1, 1), "S": S, "X0": X0, "Y0": Y0, "latMin": LAT_MIN,
        "coast": to_path(warcs, coast), "borders": to_path(warcs, borders), "states": to_path(uarcs, states),
    }
    json.dump(out, open(dst, "w"), separators=(",", ":"))
    print(dst, {k: len(v) for k, v in out.items() if isinstance(v, str)})


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
