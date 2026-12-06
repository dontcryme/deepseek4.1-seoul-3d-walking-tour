#!/usr/bin/env python3
"""survey_sequences.py — grid-scan Mapillary over the game-world bbox and
inventory sequences for 3DGS candidates (2026-12-06, after cb2y2q dead-end).

World bbox per docs/MAPILLARY_3DGS_REVIEW.md §2: 127.02-127.04, 37.495-37.51.
For every sequence: unique image count, pano/blur proxies, GPS span, captured
span, mean spacing. Top-5 also get 3 sample thumbs saved for VLM screening.

Outputs:
  docs/mapillary_survey_2026-12.json   (repo root /docs)
  tools/gs_pipeline/survey_samples/<seq>/NNN.jpg
CPU/network only — safe to run with Strata loaded.
"""
import json, math, sys, time, urllib.parse, urllib.request
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
ENVF = REPO / ".env"
OUT_JSON = REPO / "docs" / "mapillary_survey_2026-12.json"
SAMPLE_DIR = HERE / "survey_samples"

LON0, LON1, LAT0, LAT1 = 127.02, 127.04, 37.495, 37.51
STEP = 0.0011          # ~100m grid
RADIUS = 50            # Mapillary cap
FIELDS = "id,sequence,captured_at,width,height,is_pano,thumb_512_url,geometry"


def token() -> str:
    for line in ENVF.read_text().splitlines():
        if line.startswith("MAPILLARY_TOKEN="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    sys.exit(f"missing MAPILLARY_TOKEN in {ENVF}")


def api(url: str, tok: str):
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + tok})
    return json.loads(urllib.request.urlopen(req, timeout=30).read())


def hav_m(lat1, lon1, lat2, lon2):
    p = math.radians
    a = math.sin(p(lat2-lat1)/2)**2 + math.cos(p(lat1))*math.cos(p(lat2))*math.sin(p(lon2-lon1)/2)**2
    return 6371000 * 2 * math.asin(math.sqrt(a))


def main():
    tok = token()
    seen = set()                       # image ids (grid overlap dedupe)
    seq_imgs = defaultdict(dict)       # seq -> {img_id: img}
    calls = errs = 0
    t0 = time.time()
    lats = [LAT0 + i * STEP for i in range(int((LAT1 - LAT0) / STEP) + 2)]
    lngs = [LON0 + i * STEP for i in range(int((LON1 - LON0) / STEP) + 2)]
    for la in lats:
        row_new = 0
        for lo in lngs:
            url = "https://graph.mapillary.com/images?" + urllib.parse.urlencode(
                {"lat": round(la, 5), "lng": round(lo, 5), "radius": RADIUS,
                 "limit": 100, "fields": FIELDS})
            try:
                data = api(url, tok).get("data", [])
            except Exception as e:
                errs += 1
                print(f"  ERR {la:.4f},{lo:.4f}: {e}", flush=True)
                continue
            calls += 1
            for im in data:
                if im["id"] in seen:
                    continue
                seen.add(im["id"])
                s = im.get("sequence")
                sid = s.get("id") if isinstance(s, dict) else s
                if sid:
                    if sid not in seq_imgs or im["id"] not in seq_imgs[sid]:
                        seq_imgs.setdefault(sid, {})[im["id"]] = im
                        row_new += 1
            time.sleep(0.12)
        print(f"  row lat={la:.4f}: +{row_new} new, total {len(seen)} imgs, "
              f"{calls} calls ({errs} err), {time.time()-t0:.0f}s", flush=True)

    # per-sequence stats
    stats = []
    for sid, imgs in seq_imgs.items():
        if len(imgs) < 6:
            continue
        arr = sorted(imgs.values(), key=lambda x: x.get("captured_at") or 0)
        widths = [x.get("width") or 0 for x in arr]
        panos = sum(1 for x in arr if x.get("is_pano"))
        coords = []
        for x in arr:
            g = x.get("geometry") or {}
            c = g.get("coordinates")
            if isinstance(c, list) and len(c) == 2:
                coords.append((c[1], c[0]))          # geometry = [lon, lat]
        span = (round(max(a[0] for a in coords) - min(a[0] for a in coords)),
                round(max(a[1] for a in coords) - min(a[1] for a in coords))) if len(coords) > 1 else (0, 0)
        # mean spacing (haversine between captured_at-consecutive, cap span sanity)
        spac = []
        for i in range(1, len(arr)):
            t1, t2 = arr[i-1].get("captured_at"), arr[i].get("captured_at")
            if t1 and t2 and t2 > t1:
                spac.append(hav_m(coords[i-1][0], coords[i-1][1], coords[i][0], coords[i][1])
                            if i-1 < len(coords)-1 else 0)
        cap_span_s = ((arr[-1].get("captured_at", 0) - arr[0].get("captured_at", 0)) / 1000) if arr else 0
        stats.append({
            "seq": sid, "n": len(arr), "panos": panos,
            "w_min": min(widths), "w_max": max(widths),
            "gps_span_m": span, "captured_span_s": round(cap_span_s),
            "mean_spacing_m": round(sum(spac) / len(spac), 1) if spac else None,
            "creator": (arr[0].get("creator") or {}).get("username") if isinstance(arr[0].get("creator"), dict) else None,
        })
    stats.sort(key=lambda x: -x["n"])

    print(f"\nsurvey done: {calls} calls, {len(seen)} unique imgs, {len(stats)} sequences >=6")
    print(f"{'rank':>4} {'seq':<24} {'n':>4} {'pano':>4} {'w_min':>6} {'span_m':>12} {'cap_s':>6} {'spacing':>8}")
    for i, s in enumerate(stats[:12]):
        print(f"{i+1:>4} {s['seq']:<24} {s['n']:>4} {s['panos']:>4} {s['w_min']:>6} "
              f"{str(s['gps_span_m']):>12} {s['captured_span_s']:>6} {str(s['mean_spacing_m']):>8}")

    OUT_JSON.parent.mkdir(exist_ok=True)
    OUT_JSON.write_text(json.dumps({"surveyed_at": time.strftime("%F %T"),
                                    "bbox": [LON0, LAT0, LON1, LAT1],
                                    "calls": calls, "unique_imgs": len(seen),
                                    "sequences": stats}, indent=1))
    print(f"wrote {OUT_JSON}")

    # sample thumbs for top-5 (VLM screening: park? tunnel? blur? texture?)
    SAMPLE_DIR.mkdir(exist_ok=True)
    for s in stats[:5]:
        d = SAMPLE_DIR / s["seq"]
        d.mkdir(exist_ok=True)
        arr = sorted(seq_imgs[s["seq"]].values(), key=lambda x: x.get("captured_at") or 0)
        picks = [arr[0], arr[len(arr)//2], arr[-1]]
        for j, im in enumerate(picks):
            u = im.get("thumb_512_url") or im.get("thumb_2048_url")
            fp = d / f"{j:02d}_{im['id']}.jpg"
            if fp.exists():
                continue
            try:
                req = urllib.request.Request(u, headers={"Authorization": "Bearer " + tok})
                fp.write_bytes(urllib.request.urlopen(req, timeout=30).read())
            except Exception as e:
                # thumb URLs are usually public/signed; retry without auth
                try:
                    fp.write_bytes(urllib.request.urlopen(u, timeout=30).read())
                except Exception as e2:
                    print(f"  thumb fail {im['id']}: {e2}", flush=True)
        print(f"samples: {s['seq']} -> {d} ({len(list(d.glob('*.jpg')))} jpg)", flush=True)


if __name__ == "__main__":
    main()
