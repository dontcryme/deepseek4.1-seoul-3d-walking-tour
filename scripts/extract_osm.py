#!/usr/bin/env python3
"""Extract a sub-region (buildings + roads + POIs) from the BBBike Seoul GeoJSON.

Reads the giant Seoul.osm.geojson line-by-line (each feature is one line),
filters to a target bounding box, projects lon/lat to local meters, and writes
a compact JSON consumed by the React app.
"""
import json, sys, math

SRC = "data/raw/Seoul.osm.geojson"
OUT = "src/data/seoul_world.json"

# Target bounding box around Gangnam station, Seoul (lat_south, lon_west, lat_north, lon_east)
LAT_S, LON_W, LAT_N, LON_E = 37.4890, 127.0195, 37.5045, 127.0345

LAT0 = (LAT_S + LAT_N) / 2.0
LON0 = (LON_W + LON_E) / 2.0
M_PER_DEG_LAT = 111320.0
M_PER_DEG_LON = 111320.0 * math.cos(math.radians(LAT0))

def to_xy(lon, lat):
    x = (lon - LON0) * M_PER_DEG_LON
    z = (lat - LAT0) * M_PER_DEG_LAT
    return (round(x, 2), round(z, 2))

def in_bbox(lon, lat):
    return LON_W <= lon <= LON_E and LAT_S <= lat <= LAT_N

def bbox_intersects(coords):
    """coords: list of [lon,lat] points. Return True if any point is in bbox."""
    for c in coords:
        if in_bbox(c[0], c[1]):
            return True
    return False

def geom_points(geom):
    """Return flat list of [lon,lat] from a geometry (Point/LineString/Polygon/Multi*)."""
    g = geom["coordinates"]
    t = geom["type"]
    if t == "Point":
        return [g]
    if t == "LineString":
        return g
    if t == "Polygon":
        # outer ring only
        return g[0]
    if t == "MultiPoint":
        return g
    if t == "MultiLineString":
        return [p for line in g for p in line]
    if t == "MultiPolygon":
        return [p for poly in g for ring in poly for p in ring]
    return []

def building_height(props, idsum):
    """Estimate a building height in meters."""
    h = props.get("height")
    if h:
        try:
            v = float(str(h).replace("m", "").strip())
            if 2 < v < 250:
                return round(v, 1)
        except Exception:
            pass
    lv = props.get("building:levels")
    if lv:
        try:
            v = float(str(lv).replace(";", ".").split(".")[0])
            if 1 <= v <= 200:
                return round(v * 3.4, 1)
        except Exception:
            pass
    # deterministic pseudo-random height based on id
    hh = (idsum * 2654435761) % 1000 / 1000.0
    # mix of low-rise (most) and some mid/high rise
    if hh < 0.55:
        return round(8 + hh * 20, 1)      # 8 - 19m
    elif hh < 0.88:
        return round(20 + hh * 25, 1)     # 20 - 42m
    else:
        return round(45 + hh * 60, 1)     # 45 - 105m

buildings = []
roads = []
pois = []

n = 0
with open(SRC, "r", encoding="utf-8") as f:
    for line in f:
        line = line.strip()
        if not line or line in ("{", "}"):
            continue
        if line.startswith('{"type":"FeatureCollection"'):
            continue
        if line == "]}":
            continue
        if line.endswith(","):
            line = line[:-1]
        try:
            feat = json.loads(line)
        except Exception:
            continue
        geom = feat.get("geometry")
        if not geom:
            continue
        props = feat.get("properties", {}) or {}
        gtype = geom["type"]
        pts = geom_points(geom)
        if not pts:
            continue

        if props.get("building"):
            if not bbox_intersects(pts):
                continue
            idsum = sum(int(abs(c[0]*1000)) + int(abs(c[1]*1000)) for c in pts)
            # outer ring as polygon
            if gtype in ("Polygon", "MultiPolygon"):
                rings = geom["coordinates"] if gtype == "Polygon" else [geom["coordinates"][0][0]]
                ring = rings[0] if gtype == "Polygon" else geom["coordinates"][0][0]
                # take largest ring (outer) - for Polygon it's the outer ring
                outer = geom["coordinates"][0] if gtype == "Polygon" else geom["coordinates"][0][0]
                if len(outer) < 3:
                    continue
                height = building_height(props, idsum)
                buildings.append({
                    "poly": [to_xy(p[0], p[1]) for p in outer],
                    "h": height,
                    "levels": props.get("building:levels"),
                    "name": props.get("name"),
                    "type": props.get("building"),
                })
        elif props.get("highway"):
            if not bbox_intersects(pts):
                continue
            hw = props.get("highway")
            if gtype in ("LineString", "MultiLineString"):
                lines = [geom["coordinates"]] if gtype == "LineString" else geom["coordinates"]
                for ln in lines:
                    if len(ln) < 2:
                        continue
                    if not bbox_intersects(ln):
                        continue
                    roads.append({
                        "line": [to_xy(p[0], p[1]) for p in ln],
                        "type": hw,
                        "name": props.get("name"),
                        "oneway": props.get("oneway"),
                        "bridge": props.get("bridge"),
                        "surface": props.get("surface"),
                    })
        elif props.get("amenity") or props.get("shop") or props.get("tourism") or props.get("leisure"):
            # points of interest: representative point
            if not in_bbox(pts[0][0], pts[0][1]):
                continue
            pois.append({
                "x": to_xy(pts[0][0], pts[0][1])[0],
                "z": to_xy(pts[0][0], pts[0][1])[1],
                "kind": props.get("amenity") or props.get("shop") or props.get("tourism") or props.get("leisure"),
                "name": props.get("name"),
            })
        n += 1

world = {
    "bbox": [LAT_S, LON_W, LAT_N, LON_E],
    "center": [LAT0, LON0],
    "meters_per_deg": [M_PER_DEG_LAT, M_PER_DEG_LON],
    "buildings": buildings,
    "roads": roads,
    "pois": pois,
}

with open(OUT, "w", encoding="utf-8") as f:
    json.dump(world, f, ensure_ascii=False)

print("features scanned:", n)
print("buildings:", len(buildings))
print("roads:", len(roads))
print("pois:", len(pois))
print("output:", OUT)
