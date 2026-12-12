#!/usr/bin/env python3
"""clip_splats.py — salvage a CHAIN_FAILed (geometry sanity gate) sequence
by clipping junk splats that float far from the camera path.

WHY: splatfacto on sparse street captures sometimes fills unobserved volume
with opaque junk Gaussians (2026-12-06 e3spmhqnqda4452rv8w8kt: 184k opaque
splats up to 2.2 km away, mostly underground -> z span 2153 m -> gate FAIL).
The coherent corridor core near the camera path is still good; this script
keeps only splats within --meters of the nearest camera and recomputes the
ship metadata (ground_z etc.) from the CLEAN cloud.

CPU-only, no retrain, no strata downtime. Reuses the chain's own artifacts:
  gs/<seq>/export/splat.ply        (ns-space splats, vertex-aligned with ENU)
  gs/<seq>/export/splat_enu.ply    (ENU-meter splats written by transform_enu)
  gs/<seq>/ns_data/transforms.json (rec-space camera centers)
  gs/<seq>/ns/ns_data/splatfacto/*/dataparser_transforms.json (latest)

dp convention (transform_enu.py docstring): ns = scale_dp * (Rd @ rec) + t

Usage:
  python3 clip_splats.py --seq <SEQ> [--meters 80] [--ship]
Writes export/splat_enu_clip<m>.ply + export/meta_clip<m>.json, appends a
gate report to chain.log. With --ship, also copies to public/gaussians/
(keeping .bak-similarity of the current meta).
"""
import argparse, glob, json, os, re, shutil, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))


def read_ply(path):
    with open(path, 'rb') as f:
        hdr = []
        while True:
            line = f.readline()
            hdr.append(line)
            if line.strip() == b'end_header':
                break
        htxt = b''.join(hdr).decode('ascii', 'replace')
    props = [l.split()[2].decode() for l in hdr if l.startswith(b'property')]
    n = int(next(l.split()[2] for l in hdr if l.startswith(b'element vertex')))
    with open(path, 'rb') as f:
        f.read(len(b''.join(hdr)))
        raw = np.frombuffer(f.read(n * len(props) * 4), dtype='<f4').reshape(n, len(props))
    return hdr, props, raw


def cam_dist_ns(seq_dir, X_ns):
    """Distance (meters, sigma=140 composed) from each ns-space splat to the
    nearest camera center. Cameras: transforms.json (rec) -> dp space."""
    tf = json.load(open(os.path.join(seq_dir, 'ns_data', 'transforms.json')))
    C_rec = np.array([np.array(fr['transform_matrix'])[:3, 3] for fr in tf['frames']])
    dps = sorted(glob.glob(os.path.join(seq_dir, 'ns/ns_data/splatfacto/*/dataparser_transforms.json')))
    if not dps:
        sys.exit('no dataparser_transforms.json — train step missing?')
    dp = json.load(open(dps[-1]))
    M = np.array(dp['transform'])
    Rd, t, s_dp = M[:, :3], M[:, 3], dp['scale']
    C_dp = s_dp * (C_rec @ Rd.T) + t          # ns = s*(Rd@rec) + t
    meta = json.load(open(os.path.join(seq_dir, 'export', 'meta_transformed.json')))
    sim = meta['similarity']
    # composed sigma from the chain's own meta (scale=1 identity meta has none) ->
    # recompute from the packaged similarity meta if available
    pkg = os.path.join(HERE, '..', '..', 'public', 'gaussians', f"{os.path.basename(seq_dir)}.meta.json")
    sigma = None
    if os.path.exists(pkg):
        pm = json.load(open(pkg))
        sigma = pm['similarity']['scale'] / s_dp
    if sigma is None:
        sigma = 140.0
        print(f'WARN: packaged meta not found, assuming sigma={sigma}')
    dmin = np.full(len(X_ns), np.inf, dtype=np.float32)
    for i in range(0, len(X_ns), 100_000):
        d = np.linalg.norm(X_ns[i:i + 100_000, None, :] - C_dp[None, :, :], axis=2)
        dmin[i:i + 100_000] = d.min(axis=1)
    return dmin * sigma


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--seq', required=True)
    ap.add_argument('--meters', type=float, default=80.0)
    ap.add_argument('--ship', action='store_true')
    a = ap.parse_args()

    seq_dir = os.path.join(HERE, 'gs', a.seq)
    log_path = os.path.join(seq_dir, 'chain.log')
    tag = f'clip{int(a.meters)}m'
    out_ply = os.path.join(seq_dir, 'export', f'splat_enu_{tag}.ply')

    hdr_enu, props, enu_raw = read_ply(os.path.join(seq_dir, 'export', 'splat_enu.ply'))
    _, _, ns_raw = read_ply(os.path.join(seq_dir, 'export', 'splat.ply'))
    assert len(enu_raw) == len(ns_raw), 'splat.ply / splat_enu.ply vertex count mismatch'
    ix = {p: i for i, p in enumerate(props)}
    X_enu = enu_raw[:, ix['x']:ix['x'] + 3]
    X_ns = ns_raw[:, ix['x']:ix['x'] + 3]
    op = 1 / (1 + np.exp(-enu_raw[:, ix['opacity']]))

    dm = cam_dist_ns(seq_dir, X_ns)
    keep = dm < a.meters
    print(f'{a.seq}: kept {keep.sum()}/{len(keep)} splats within {a.meters:.0f} m of camera path')

    K = enu_raw[keep]
    E = X_enu[keep]
    spans = E.max(0) - E.min(0)
    gate_pass = spans[2] <= 200 and max(spans[0], spans[1]) <= 3000
    # ground_z convention: the game places the splat group at y = ground_z
    # (Gaussians.tsx: p_game.y = u + ground_z), so ground_z must map the
    # splat ground plane to game y=0. transform_enu.py used p2(u), which is
    # only correct when the ENU z datum (~ground level, e.g. NdVtaSQ's
    # hardcoded 40.0) coincides with the ground. Here the datum is the mean
    # GPS altitude (58.87 m, biased high), so p2(u) = -22.6 would bury the
    # corridor ~29 m under the game's flat y=0 ground. Use -median(u) instead:
    # the median splat IS the street surface (p25..p75 = -10..-4 m, tight).
    u_all = E[op[keep] > 0.2][:, 2]
    p2 = float(np.percentile(u_all, 2))
    ground_z = float(-np.percentile(u_all, 50))
    med = float(np.median(spl_m := np.exp(K[:, ix['scale_0']:ix['scale_0'] + 3].astype(np.float64)[:, 0])))

    lines = []
    lines.append(f"[clip {__import__('datetime').datetime.now():%F %T}] {tag}: kept {int(keep.sum())} splats "
                 f"({100 * keep.mean():.1f}%), spans=({spans[0]:.0f},{spans[1]:.0f},{spans[2]:.0f}) m, "
                 f"z p2/p50={p2:.1f}/{np.percentile(u_all, 50):.1f} m -> ground_z={ground_z:.1f} (=-p50), "
                 f"splat median={med:.3f} m, gate={'PASS' if gate_pass else 'FAIL'}")
    for l in lines:
        print(l)
        with open(log_path, 'a') as f:
            f.write(l + '\n')
    if not gate_pass:
        sys.exit('gate still FAILs after clip — do not ship; sequence needs retrain/refetch')

    # write clipped ply — the header `element vertex` count MUST be updated to
    # the post-clip record count. BUGFIX (2026-12-08): this previously copied the
    # pre-clip header verbatim, so the shipped ply declared 699963 vertices while
    # holding only 393800 records. @mkkellogg/gaussian-splats-3d trusts the header
    # count (readElementData loops to element.count with NO EOF bounds check), so
    # the parser read past the real data -> RangeError / phantom splats (the magenta
    # blocky sky artifact in 4.png). Sync the count to what we actually write.
    n_kept = int(keep.sum())
    hdr_out = []
    for l in hdr_enu:
        if l.startswith(b'element vertex'):
            l = re.sub(rb'(element vertex\s+)\d+',
                       lambda mm: mm.group(1) + str(n_kept).encode(), l)
        hdr_out.append(l)
    with open(out_ply, 'wb') as f:
        f.write(b''.join(hdr_out))
        f.write(K.astype('<f4').tobytes())

    # identity meta with CLEAN ground_z (same convention as transform_enu.py:
    # ground_z = p2 of u over opacity>0.2 splats — recomputed post-clip so junk
    # can no longer drag it; the chain's -442.48 value was junk-contaminated)
    meta = json.load(open(os.path.join(seq_dir, 'export', 'meta_transformed.json')))
    meta['similarity']['ground_z'] = ground_z
    meta['ply'] = f'/gaussians/{a.seq}.ply'
    meta['ply_transformed'] = os.path.basename(out_ply)
    meta['note'] = (f"xyz pre-transformed ns->ENU meters (z=up); dataparser+similarity baked in; "
                    f"{tag} junk clip applied (dist-to-nearest-cam < {a.meters:.0f} m); "
                    f"ground_z recomputed from clipped cloud")
    meta_out = os.path.join(seq_dir, 'export', f'meta_{tag}.json')
    json.dump(meta, open(meta_out, 'w'), indent=1)
    print(f'wrote {out_ply} ({os.path.getsize(out_ply)} bytes) + {meta_out}')

    if a.ship:
        pub = os.path.join(HERE, '..', '..', 'public', 'gaussians')
        meta_dst = os.path.join(pub, f'{a.seq}.meta.json')
        if os.path.exists(meta_dst):
            shutil.copy2(meta_dst, meta_dst + '.bak-similarity')
        shutil.copy2(out_ply, os.path.join(pub, f'{a.seq}.ply'))
        shutil.copy2(meta_out, meta_dst)
        print(f'shipped -> public/gaussians/{a.seq}.ply + meta (similarity meta kept as .bak-similarity)')
        print('NOTE: manifest entry NOT touched by --ship; add after visual verification.')


if __name__ == '__main__':
    main()