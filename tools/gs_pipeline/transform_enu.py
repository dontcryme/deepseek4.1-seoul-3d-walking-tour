#!/usr/bin/env python3
"""Transform a nerfstudio-exported splatfacto PLY (normalized ns space) into
world-facing ENU meters, ready for placement in the game.

Conventions discovered empirically (validated on seq NdVtaSQGuOWCZcUe8H79Ts):
  * ns_train = scale_dp * (Rd @ rec) + t   (dataparser_transforms.json, 3x4 + separate scale)
  * meta.similarity (rec -> ENU meters):   enu = s * R @ (rec - rec_center)
  * composed:  enu = (s/scale_dp) * ns @ (R @ Rd).T          (rec_center cancels)
  * sigma (PLY stores raw meters in ns space) * (s/scale_dp)
  * covariance: Sigma_new = O Sigma O^T k^2, then eig-decompose (handles det=-1 reflections)
  * f_rest l=1 SH band rotated (l>=2 left as-is; minor view-dependent effect)

Usage: transform_enu.py --ply <ns.ply> --meta <meta.json> --dp <dataparser_transforms.json> --out <out.ply>
Writes ENU-meter PLY (z = up) and a meta_transformed.json (scale 1, R identity).
"""
import argparse, json, os
import numpy as np


def qmat(q):  # wxyz -> 3x3 (rows = axes)
    w, x, y, z = q
    return np.array([
        [1 - 2*(y*y + z*z), 2*(x*y - z*w),     2*(x*z + y*w)],
        [2*(x*y + z*w),     1 - 2*(x*x + z*z), 2*(y*z - x*w)],
        [2*(x*z - y*w),     2*(y*z + x*w),     1 - 2*(x*x + y*y)],
    ])


def mat2quat(M):
    # general 3x3 -> quaternion (used on proper rotations only)
    tr = M.trace()
    if tr > 0:
        S = np.sqrt(tr + 1.0) * 2
        w = 0.25 * S
        x = (M[2, 1] - M[1, 2]) / S
        y = (M[0, 2] - M[2, 0]) / S
        z = (M[1, 0] - M[0, 1]) / S
    elif M[0, 0] > M[1, 1] and M[0, 0] > M[2, 2]:
        S = np.sqrt(1.0 + M[0, 0] - M[1, 1] - M[2, 2]) * 2
        w = (M[2, 1] - M[1, 2]) / S
        x = 0.25 * S
        y = (M[0, 1] + M[1, 0]) / S
        z = (M[0, 2] + M[2, 0]) / S
    elif M[1, 1] > M[2, 2]:
        S = np.sqrt(1.0 + M[1, 1] - M[0, 0] - M[2, 2]) * 2
        w = (M[0, 2] - M[2, 0]) / S
        x = (M[0, 1] + M[1, 0]) / S
        y = 0.25 * S
        z = (M[1, 2] + M[2, 1]) / S
    else:
        S = np.sqrt(1.0 + M[2, 2] - M[0, 0] - M[1, 1]) * 2
        w = (M[1, 0] - M[0, 1]) / S
        x = (M[0, 2] + M[2, 0]) / S
        y = (M[1, 2] + M[2, 1]) / S
        z = 0.25 * S
    q = np.array([w, x, y, z])
    return q / np.linalg.norm(q)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ply', required=True)
    ap.add_argument('--meta', required=True)
    ap.add_argument('--dp', required=True)
    ap.add_argument('--out', required=True)
    a = ap.parse_args()

    dp = json.load(open(a.dp))
    Tm = np.array(dp['transform'])
    Rd, t, scale_dp = Tm[:, :3], Tm[:, 3], dp['scale']
    ortho = np.abs(Rd @ Rd.T - np.eye(3)).max()
    print(f'dp: row-ortho err {ortho:.3g}, scale {scale_dp:.6g}')

    meta = json.load(open(a.meta))
    sim = meta['similarity']
    s, R = sim['scale'], np.array(sim['R'])

    O = R @ Rd                     # orthogonal (det may be -1)
    k = s / scale_dp               # sigma factor, ns-units -> meters
    print(f'composed: sigma factor {k:.4g}, det(O)={np.linalg.det(O):.4g}')

    with open(a.ply, 'rb') as f:
        hdr = []
        while True:
            line = f.readline()
            hdr.append(line)
            if line.strip() == b'end_header':
                break
    n = int(next(l.split()[2] for l in hdr if l.startswith(b'element vertex')))
    props = [l.split()[2].decode() for l in hdr if l.startswith(b'property')]
    nprop = len(props)
    with open(a.ply, 'rb') as f:
        f.read(len(b''.join(hdr)))
        raw = np.frombuffer(f.read(n * nprop * 4), dtype='<f4').reshape(n, nprop)
    ix = {p: i for i, p in enumerate(props)}

    xyz = raw[:, ix['x']:ix['x'] + 3]
    op = raw[:, ix['opacity']]
    sc_log = raw[:, ix['scale_0']:ix['scale_0'] + 3].astype(np.float64)  # PLY stores LOG scale
    rot = raw[:, ix['rot_0']:ix['rot_0'] + 4]
    fdc = raw[:, ix['f_dc_0']:ix['f_dc_0'] + 3]
    frst = raw[:, ix['f_rest_0']:ix['f_rest_0'] + 45]

    # positions: enu = k * ns @ O.T
    enu = k * (xyz @ O.T)
    # scale: PLY field = log(sigma_ns). raw meters = exp(log) * |k|.
    # (2026-12-06 fix: old code did sc*k then wrote sqrt(eig) raw back into the
    #  log-scale field -> viewer computed exp(730)=inf -> giant invisible blobs.)
    sc_raw_m = np.exp(sc_log) * abs(k)

    # covariance transform with reflection support:
    # Sigma = Rq^T diag(s^2) Rq  (PLY convention: rot is the splat->world rotation)
    out_rot = np.zeros((n, 4), dtype=np.float64)
    sc_log_out = np.zeros((n, 3), dtype=np.float64)
    for i in range(n):
        Rq = qmat(rot[i])
        D = np.diag(sc_raw_m[i] ** 2)
        cov = Rq.T @ D @ Rq
        cov = O @ cov @ O.T
        w, V = np.linalg.eigh((cov + cov.T) / 2)
        w = np.clip(w, 1e-12, None)
        out_rot[i] = mat2quat(V.T)
        sc_log_out[i] = 0.5 * np.log(w)  # write back as LOG scale (PLY convention)

    # f_rest: layout coef-major (15 x 3ch). l=1 band = coef idx 1..3 -> rotate rows by O
    fr = frst.reshape(n, 15, 3).astype(np.float64)
    fr[:, 1:4, :] = np.einsum('ij,njc->nic', O, fr[:, 1:4, :])

    new = raw.astype(np.float64)
    new[:, ix['x']:ix['x'] + 3] = enu
    new[:, ix['scale_0']:ix['scale_0'] + 3] = sc_log_out
    new[:, ix['rot_0']:ix['rot_0'] + 4] = out_rot
    new[:, ix['f_rest_0']:ix['f_rest_0'] + 45] = fr.reshape(n, 45)

    os.makedirs(os.path.dirname(a.out) or '.', exist_ok=True)
    with open(a.out, 'wb') as g:
        g.write(b''.join(hdr))
        g.write(new.astype('<f4').tobytes())

    # stats
    op_sig = 1 / (1 + np.exp(-op))
    keep = op_sig > 0.2
    u = enu[keep][:, 2]
    print(f'ENU extents: x[{enu[:,0].min():.1f},{enu[:,0].max():.1f}] '
          f'y[{enu[:,1].min():.1f},{enu[:,1].max():.1f}] z[{enu[:,2].min():.1f},{enu[:,2].max():.1f}] m')
    print(f'z ground percentiles (opacity>0.2): p1={np.percentile(u,1):.2f} p5={np.percentile(u,5):.2f} p50={np.percentile(u,50):.2f} m')
    # splat-size sanity (output scale is LOG meters): a healthy street model has
    # median splat ~0.02-0.5 m; >2 m median means a collapsed/blob model.
    spl_m = np.exp(sc_log_out[:, 0])
    med, p90 = float(np.median(spl_m)), float(np.percentile(spl_m, 90))
    print(f'splat size (m): median={med:.3f} p90={p90:.3f}')
    if med > 2.0:
        print(f'CHAIN_WARN: median splat {med:.1f} m > 2 m — degenerate/blob model, do not ship')
    xy = float(max(np.ptp(enu[:,0]), np.ptp(enu[:,1])))
    print(f'xy span={xy:.0f} m z span={float(np.ptp(enu[:,2])):.0f} m')
    print(f'wrote {a.out} ({os.path.getsize(a.out)} bytes)')

    meta_out = dict(meta)
    meta_out['similarity'] = dict(scale=1.0, R=np.eye(3).tolist(), rec_center=[0, 0, 0],
                                  enu_center=sim['enu_center'], lon0=sim['lon0'], lat0=sim['lat0'],
                                  ground_z=float(np.percentile(u, 2)))
    meta_out['ply_transformed'] = os.path.basename(a.out)
    meta_out['note'] = 'xyz pre-transformed ns->ENU meters (z=up); dataparser+similarity baked in'
    json.dump(meta_out, open(os.path.join(os.path.dirname(a.out), 'meta_transformed.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
