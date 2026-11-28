#!/usr/bin/env python3
"""Fetch CC-licensed geotagged-ish street photos for the world bbox via Openverse.

Grid of 250 m cells over the world bbox -> Openverse bbox+q search (all-cc) ->
download the CORS-enabled thumbnail proxy to public/photos/ -> write
src/data/geophotos.json index (local x/z meters, same space as seoul_world.json).

Location model: each photo is anchored at its grid-cell center (Openverse does
not expose per-photo coordinates in search results; the cell center is the
best available geo anchor — see docs/SWM_ADAPTATION_PLAN.md).

Rate discipline: anonymous Openverse is ~100 req/h — the script sleeps
8 s between API queries and is idempotent (resumes from existing index).
"""
import json, os, sys, time, urllib.request, urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
WORLD = os.path.join(ROOT, "src", "data", "seoul_world.json")
OUT_JSON = os.path.join(ROOT, "src", "data", "geophotos.json")
PHOTO_DIR = os.path.join(ROOT, "public", "photos")

M_PER_DEG_LAT = 111320.0
CELL_M = 250.0          # 5 x 5 cells -> 1250 m window
GRID_N = 5
PER_CELL = 6            # photos kept per cell (dedup applied)
MAX_TOTAL = 120
API_SLEEP = 8.0         # seconds between API queries
DERIV_OK = {"by", "by-sa", "cc0", "pd", "by-nd"}  # world-placement safe
UA = {"User-Agent": "qwen38fn-geophoto/1.0 (research demo; contact via repo)"}

def main():
    with open(WORLD) as f:
        d = json.load(f)
    lat0, lon0 = d["center"]
    m_per_deg_lat, m_per_deg_lon = d["meters_per_deg"]

    half = GRID_N * CELL_M / 2.0
    lat_s, lat_n = lat0 - half / m_per_deg_lat, lat0 + half / m_per_deg_lat
    lon_w, lon_e = lon0 - half / m_per_deg_lon, lon0 + half / m_per_deg_lon

    os.makedirs(PHOTO_DIR, exist_ok=True)
    index = []
    ids_seen = set()
    if os.path.exists(OUT_JSON):
        with open(OUT_JSON) as f:
            index = json.load(f).get("photos", [])
        ids_seen = {p["id"] for p in index}

    def cell_center(i, j):
        cx = (lon_w + (j + 0.5) * CELL_M / m_per_deg_lon)
        cz = (lat_s + (i + 0.5) * CELL_M / m_per_deg_lat)
        return cz, cx  # lat, lon

    queries = 0
    failed_dl = set()
    # Full-bbox harvest: Openverse geo-boost ranks text-relevant photos of the
    # bbox region; per-photo coordinates are not exposed, so each photo gets a
    # deterministic grid-cell anchor (round-robin) — an APPROXIMATE geo anchor,
    # labelled as such in the UI.
    cells = [(i, j) for i in range(GRID_N) for j in range(GRID_N)]
    page = 1
    while len(index) < MAX_TOTAL and page <= 12:
        params = {
            "q": "seoul",
            "bbox": f"{lon_w} {lat_s} {lon_e} {lat_n}",
            "license_type": "all-cc",
            "page_size": "20",
            "page": str(page),
        }
        url = "https://api.openverse.org/v1/images/?" + urllib.parse.urlencode(params)
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=25) as r:
                data = json.load(r)
            queries += 1
        except Exception as e:
            print(f"[page {page}] query failed: {e}", flush=True)
            time.sleep(API_SLEEP)
            page += 1
            continue
        results = data.get("results", [])
        kept = 0
        for k, it in enumerate(results):
            if len(index) >= MAX_TOTAL:
                break
            lid = it.get("id")
            lic = (it.get("license") or "").lower()
            if not lid or lid in ids_seen:
                continue
            if lic not in DERIV_OK:
                continue
            if it.get("mature"):
                continue
            w, h = it.get("width") or 0, it.get("height") or 0
            if w < 240 or h < 160:
                continue
            thumb = it.get("thumbnail")
            if not thumb:
                continue
            if thumb in failed_dl:
                continue
            fn = f"{lid[:8]}.jpg"
            dst = os.path.join(PHOTO_DIR, fn)
            if not os.path.exists(dst):
                try:
                    req = urllib.request.Request(thumb, headers=UA)
                    with urllib.request.urlopen(req, timeout=25) as r, open(dst, "wb") as fo:
                        fo.write(r.read())
                except Exception as e:
                    print(f"[{lid}] thumb download failed: {e}", flush=True)
                    failed_dl.add(thumb)
                    continue
            ci, cj = cells[((page - 1) * 2 + k) % len(cells)]
            clat, clon = cell_center(ci, cj)
            x = (clon - lon0) * m_per_deg_lon
            z = (clat - lat0) * m_per_deg_lat
            index.append({
                "id": lid,
                "file": f"/photos/{fn}",
                "lat": round(clat, 6), "lon": round(clon, 6),
                "x": round(x, 2), "z": round(z, 2),
                "w": w, "h": h,
                "title": (it.get("title") or "")[:120],
                "creator": it.get("creator") or "",
                "license": f"{lic}-{it.get('license_version','')}".strip("-"),
                "provider": it.get("provider") or "",
                "source_url": it.get("foreign_landing_url") or "",
            })
            ids_seen.add(lid)
            kept += 1
        print(f"[page {page}] kept={kept} total={len(index)} (api calls={queries})", flush=True)
        if not results:
            break
        page += 1
        time.sleep(API_SLEEP)

    with open(OUT_JSON, "w") as f:
        json.dump({
            "center": [lat0, lon0],
            "meters_per_deg": [m_per_deg_lat, m_per_deg_lon],
            "grid": {"n": GRID_N, "cell_m": CELL_M},
            "license_note": "photos are CC-licensed; show credit (creator+license+source_url) wherever displayed",
            "photos": index,
        }, f, ensure_ascii=False, indent=1)
    print(f"DONE photos={len(index)} index={OUT_JSON}", flush=True)

if __name__ == "__main__":
    main()
