#!/usr/bin/env python3
"""T1: Mapillary street-view photos for SWM-style facade decals.

Pipeline (docs/SWM_PHOTOREAL_FEASIBILITY.md §3.4):
  1. grid radial survey of the world bbox (API radius cap = 50 m)
  2. group by sequence, keep sequences >= MIN_SEQ images (real street captures)
  3. download thumb_2048 (cap MAX_DOWNLOADS), keep w >= 1600 px (quality filter:
     per-sequence variance measured 2026-12-06 — some sequences are 720x480 rotated)
  4. re-encode <= 1400 px q80 -> public/photos/map_{id}.jpg
  5. attach nearest named building (<= 90 m) + sequence heading estimate
     (computed_camera_azimuth is all-null in practice -> infer from the
      bearing to the nearest neighbour image in the same sequence)
  6. write src/data/mapillary_photos.json (GeoPhoto-compatible schema)

Auth: MAPILLARY_TOKEN from repo .env, Bearer header (query token fails 190).
Run: python3 scripts/fetch_mapillary_photos.py
"""
import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(REPO, 'tools', 'mapillary_cache')
PHOTOS_DIR = os.path.join(REPO, 'public', 'photos')
OUT_INDEX = os.path.join(REPO, 'src', 'data', 'mapillary_photos.json')
FIELDS = 'id,sequence,geometry,creator,thumb_2048_url'
MIN_SEQ = 6            # sequence must have >= this many survey hits to be a street capture
MAX_DOWNLOADS = 240    # hard cap on thumb downloads
MIN_WIDTH = 1600       # quality filter (px)
OUT_WIDTH = 1400       # re-encode max side (decal renders <= 9 m wide)
BUILDING_MAX = 90.0    # attach to nearest named building within this distance (m)

def load_token():
    for line in open(os.path.join(REPO, '.env'), encoding='utf-8'):
        if line.startswith('MAPILLARY_TOKEN='):
            return line.strip().split('=', 1)[1]
    sys.exit('MAPILLARY_TOKEN not found in .env')

TOKEN = load_token()

def api(params, tries=3):
    url = 'https://graph.mapillary.com/images?' + urllib.parse.urlencode(params)
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={'Authorization': f'Bearer {TOKEN}'})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r).get('data', [])
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503) and attempt < tries - 1:
                time.sleep(2 * (attempt + 1))
                continue
            print(f'  API error {e.code} {params.get("lat")},{params.get("lng")}: {e.read()[:120]}')
            return []
        except Exception as e:
            if attempt < tries - 1:
                time.sleep(2 * (attempt + 1))
                continue
            print(f'  API error {params.get("lat")},{params.get("lng")}: {e}')
            return []

def main():
    world = json.load(open(os.path.join(REPO, 'src', 'data', 'seoul_world.json'), encoding='utf-8'))
    bbox = world['bbox']
    assert bbox and len(bbox) == 4
    lat_min, lon_min, lat_max, lon_max = bbox
    lat0, lon0 = world['center']
    mpd_lat, mpd_lon = world['meters_per_deg']

    # ---- 1. grid radial survey ----
    step_lat = 110.0 / mpd_lat
    step_lon = 110.0 / mpd_lon
    n_lat = int((lat_max - lat_min) / step_lat) + 1
    n_lon = int((lon_max - lon_min) / step_lon) + 1
    print(f'grid survey: {n_lat}x{n_lon} = {n_lat * n_lon} calls (110 m step, radius 50)')
    seen = {}
    calls = 0
    t_start = time.time()
    for i in range(n_lat):
        lat = lat_min + i * step_lat
        for j in range(n_lon):
            lon = lon_min + j * step_lon
            for im in api({'lat': round(lat, 6), 'lng': round(lon, 6),
                           'radius': 50, 'limit': 100, 'fields': FIELDS}):
                # geometry is GeoJSON: {"type":"Point","coordinates":[lon,lat]}
                coords = (im.get('geometry') or {}).get('coordinates')
                if coords and len(coords) == 2 and im['id'] not in seen:
                    im['_lon'], im['_lat'] = coords[0], coords[1]
                    seen[im['id']] = im
            calls += 1
            time.sleep(0.2)
        if (i + 1) % 4 == 0:
            print(f'  row {i+1}/{n_lat}: {len(seen)} unique images, {time.time()-t_start:.0f}s')
    print(f'survey done: {calls} calls, {len(seen)} unique images, {time.time()-t_start:.0f}s')

    # ---- 2. sequence grouping ----
    seqs = {}
    for im in seen.values():
        seqs.setdefault(im.get('sequence'), []).append(im)
    keep_seqs = {s: v for s, v in seqs.items() if s and len(v) >= MIN_SEQ}
    n_keep = sum(len(v) for v in keep_seqs.values())
    print(f'sequences: {len(seqs)} total, {len(keep_seqs)} with >={MIN_SEQ} images '
          f'({n_keep} candidate images)')

    # candidate order: biggest sequences first, deterministic within
    cands = []
    for s in sorted(keep_seqs, key=lambda s: (-len(keep_seqs[s]), s)):
        for im in sorted(keep_seqs[s], key=lambda im: im['id']):
            cands.append(im)
    cands = cands[:MAX_DOWNLOADS]
    print(f'download candidates (capped): {len(cands)}')

    # ---- 3/4. download + quality filter + re-encode ----
    os.makedirs(CACHE, exist_ok=True)
    os.makedirs(PHOTOS_DIR, exist_ok=True)
    from PIL import Image
    kept = []
    for n, im in enumerate(cands):
        pid = im['id']
        raw_path = os.path.join(CACHE, f'{pid}.jpg')
        out_path = os.path.join(PHOTOS_DIR, f'map_{pid}.jpg')
        try:
            if not os.path.exists(raw_path):
                req = urllib.request.Request(im['thumb_2048_url'],
                                             headers={'Authorization': f'Bearer {TOKEN}'})
                with urllib.request.urlopen(req, timeout=60) as r:
                    open(raw_path, 'wb').write(r.read())
                time.sleep(0.15)
            with Image.open(raw_path) as img:
                img = img.convert('RGB')
                w, h = img.size
                if w < MIN_WIDTH or h < MIN_WIDTH * 0.6:
                    continue  # quality filter (e.g. 720x480 rotated phone captures)
                if max(img.size) > OUT_WIDTH:
                    sc = OUT_WIDTH / max(img.size)
                    resample = getattr(Image, 'Resampling', Image).LANCZOS
                    img = img.resize((round(img.width * sc), round(img.height * sc)),
                                     resample)
                img.save(out_path, 'JPEG', quality=80, optimize=True)
                w, h = img.size
        except Exception as e:
            print(f'  skip {pid}: {e}')
            continue
        kept.append({'im': im, 'w': w, 'h': h})
        if (n + 1) % 40 == 0:
            print(f'  downloaded {n+1}/{len(cands)}, kept {len(kept)}, {time.time()-t_start:.0f}s')
    print(f'kept after quality filter: {len(kept)} photos')

    # ---- 5. heading + named-building attachment ----
    named = [b for b in world['buildings'] if b.get('name')]
    def centroid(poly):
        xs = [p[0] for p in poly]; zs = [p[1] for p in poly]
        return sum(xs) / len(xs), sum(zs) / len(zs)
    named_pts = [(b['name'], *centroid(b['poly'])) for b in named]

    def to_xz(lat, lon):
        return (lon - lon0) * mpd_lon, (lat - lat0) * mpd_lat

    photos = []
    for k in kept:
        im = k['im']
        lat, lon = im['_lat'], im['_lon']
        x, z = to_xz(lat, lon)
        seq_imgs = [q for q in seen.values() if q.get('sequence') == im.get('sequence')]
        heading = None
        best = None
        for q in seq_imgs:
            if q['id'] == im['id']:
                continue
            d = math.hypot(q['_lat'] - lat, q['_lon'] - lon)
            if best is None or d < best[0]:
                best = (d, q)
        if best and best[0] < 0.002:  # neighbour within ~200 m
            dE = (best[1]['_lon'] - lon) * mpd_lon
            dN = (best[1]['_lat'] - lat) * mpd_lat
            heading = round(math.degrees(math.atan2(dE, dN)) % 360, 1)
        bname = None
        bd = BUILDING_MAX
        for nm, bx, bz in named_pts:
            d = math.hypot(bx - x, bz - z)
            if d < bd:
                bd = d
                bname = nm
        title = f'{bname} 인근 거리' if bname else 'Mapillary 스트릿뷰'
        cr = im.get('creator')
        creator = cr.get('username') if isinstance(cr, dict) else (cr or 'unknown')
        photos.append({
            'id': f'map_{im["id"]}',
            'file': f'/photos/map_{im["id"]}.jpg',
            'lat': round(lat, 6), 'lon': round(lon, 6),
            'x': round(x, 2), 'z': round(z, 2),
            'w': k['w'], 'h': k['h'],
            'title': title,
            'creator': creator or 'unknown',
            'license': 'BY 2.0',
            'provider': 'Mapillary',
            'source_url': f'https://www.mapillary.com/map/embed?sequence={im.get("sequence")}',
            'sequence': im.get('sequence'),
            'building': bname,
            'heading': heading,
        })
    photos.sort(key=lambda p: (p['x'], p['z'], p['id']))

    # ---- 6. index ----
    index = {
        'center': world['center'],
        'meters_per_deg': world['meters_per_deg'],
        'note': ('Mapillary v4 street-view photos (CC-BY 2.0, creator credited). '
                 'Grid survey 110m/radius50, sequences >=%d images, width >=%dpx, '
                 're-encoded %dpx q80. heading = compass bearing to nearest sequence '
                 'neighbour (0=+z/north); azimuth metadata is all-null in practice. '
                 'Generated by scripts/fetch_mapillary_photos.py.' % (MIN_SEQ, MIN_WIDTH, OUT_WIDTH)),
        'generated': time.strftime('%Y-%m-%dT%H:%M:%S%z'),
        'photos': photos,
    }
    with open(OUT_INDEX, 'w', encoding='utf-8') as f:
        json.dump(index, f, ensure_ascii=False, indent=1)
    total_kb = sum(os.path.getsize(os.path.join(PHOTOS_DIR, os.path.basename(p['file'])))
                   for p in photos) // 1024
    print(f'WROTE {OUT_INDEX}: {len(photos)} photos, {total_kb} KB total')
    nb = sum(1 for p in photos if p['building'])
    print(f'  with named building: {nb}, sequences: {len(set(p["sequence"] for p in photos))}')

if __name__ == '__main__':
    main()
