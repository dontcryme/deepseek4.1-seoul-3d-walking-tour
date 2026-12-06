#!/usr/bin/env python3
"""Seoul City Walk — Mapillary 3DGS standalone pipeline (personal-run toolkit).

Run WITHOUT Hermes. Sequence: fetch -> colmap -> train -> package.
  python3 pipeline.py doctor            # env report -> GS_DOCTOR_REPORT.txt
  python3 pipeline.py setup             # create .venv(py3.11) + install torch-cu128/nerfstudio/colmap
  python3 pipeline.py fetch --seq auto  # download sequence imgs + poses (needs .env token)
  python3 pipeline.py colmap            # COLMAP SfM (CPU, long)
  python3 pipeline.py train             # nerfstudio splatfactos (GPU, long)
  python3 pipeline.py package           # .ply + ENU meta -> ../../public/gaussians/
Each step is idempotent; add --seq <id> after fetch prints the chosen sequence.
"""
import argparse, json, math, os, shutil, subprocess, sys, time, urllib.parse, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
GS = HERE / "gs"                       # all datasets/outputs
REPO = HERE.parent.parent          # qwen3.8_FN repo root (tools/gs_pipeline -> repo)
ENVF = REPO / ".env"
WORLD = (127.02, 37.495, 127.04, 37.51)   # world bbox W,S,E,N
FIELDS = "id,sequence,geometry,altitude,computed_camera_azimuth,creator,thumb_2048_url,captured_at,is_pano"


def token() -> str:
    for line in ENVF.read_text().splitlines():
        if line.startswith("MAPILLARY_TOKEN="):
            return line.split("=", 1)[1].strip()
    sys.exit(f"missing MAPILLARY_TOKEN in {ENVF}")


def api(url: str, tok: str):
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + tok})
    return json.loads(urllib.request.urlopen(req, timeout=30).read())


# ---------------------------------------------------------------- fetch
def seq_images(seq: str, tok: str):
    """ALL images of one sequence (the lat/lng grid query returns only one
    'best' image per point, so it samples a sequence ~every 100 m)."""
    url = "https://graph.mapillary.com/images?" + urllib.parse.urlencode(
        {"sequence_ids": seq, "fields": FIELDS, "limit": "2000"})
    d = api(url, tok)
    data = list(d.get("data", []))
    while d.get("paging", {}).get("next"):
        d = api(d["paging"]["next"], tok)
        data += d.get("data", [])
    if not data:  # fallback: id list, then one request per image
        ids = [x["id"] for x in api("https://graph.mapillary.com/image_ids?" + urllib.parse.urlencode(
            {"sequence_id": seq}), tok).get("data", [])]
        print(f"images?sequence_ids empty -> per-image fetch of {len(ids)} ids")
        for i in ids:
            data.append(api(f"https://graph.mapillary.com/{i}?fields={FIELDS}", tok))
            time.sleep(0.05)
    return data


def meters(p, q):
    """equirectangular distance in m between [lng, lat] points."""
    la = math.radians((p[1] + q[1]) / 2)
    return math.hypot((q[0] - p[0]) * 111320 * math.cos(la), (q[1] - p[1]) * 110540)


def select_run(imgs, max_gap, min_step, max_imgs):
    """time order -> drop panos and near-duplicates -> split at gaps > max_gap
    -> keep the longest contiguous run (capped at max_imgs)."""
    imgs = sorted((f for f in imgs if not f.get("is_pano")), key=lambda f: f.get("captured_at") or 0)
    kept = []
    for f in imgs:
        if kept and meters(kept[-1]["geometry"]["coordinates"], f["geometry"]["coordinates"]) < min_step:
            continue
        kept.append(f)
    runs, cur = [], kept[:1]
    for p, f in zip(kept, kept[1:]):
        if meters(p["geometry"]["coordinates"], f["geometry"]["coordinates"]) > max_gap:
            runs.append(cur); cur = []
        cur.append(f)
    if cur:
        runs.append(cur)
    runs.sort(key=len, reverse=True)
    best = runs[0][:max_imgs] if runs else []
    gaps = sorted(meters(p["geometry"]["coordinates"], f["geometry"]["coordinates"])
                  for p, f in zip(best, best[1:]))
    print(f"sequence: {len(imgs)} perspective imgs, {len(kept)} after min-step {min_step} m, "
          f"{len(runs)} runs (gap > {max_gap} m); longest run {len(runs[0]) if runs else 0}")
    if gaps:
        print(f"selected {len(best)} imgs — spacing median {gaps[len(gaps)//2]:.1f} m, max {gaps[-1]:.1f} m")
    return best


def cmd_fetch(a):
    tok = token()
    target = a.seq if a.seq and a.seq != "auto" else None
    if target:
        seq = target   # explicit sequence: no grid sweep needed
    else:
        # 100m radial grid over world bbox — only to DISCOVER sequence ids
        W, S, E, N = WORLD
        lat = S; pts = []
        while lat <= N:
            lng = W
            while lng <= E:
                pts.append((lat, lng)); lng += 0.0011
            lat += 0.0009
        seq_of, calls = {}, 0
        for la, ln in pts:
            d = api("https://graph.mapillary.com/images?" + urllib.parse.urlencode(
                {"lat": f"{la:.6f}", "lng": f"{ln:.6f}", "limit": "100", "fields": "id,sequence"}), tok)
            calls += 1
            for f in d.get("data", []):
                s = f.get("sequence")
                if s: seq_of.setdefault(s, set()).add(f["id"])
            best = max(seq_of, key=lambda s: len(seq_of[s])) if seq_of else None
            if best and len(seq_of[best]) >= a.min_imgs:
                print(f"[grid {calls}] seq {best}: {len(seq_of[best])} grid hits — target reached")
                break
            time.sleep(0.25)
            if calls >= a.max_calls:
                break
        if not seq_of:
            sys.exit("no coverage found")
        seq = max(seq_of, key=lambda s: len(seq_of[s]))
    sel = select_run(seq_images(seq, tok), a.max_gap, a.min_step, a.max_imgs)
    if len(sel) < a.min_imgs:
        sys.exit(f"sequence {seq}: longest dense run only {len(sel)} imgs (< --min-imgs {a.min_imgs}) "
                 f"— try --max-gap larger or another sequence")
    out = GS / seq
    if (out / "database.sqlite").exists() or any((out / "images").glob("*.jpg")):
        sys.exit(f"{out} already has images/database from an older fetch — move it away first:\n"
                 f"  mv {out} {out}.old")
    (out / "images").mkdir(parents=True, exist_ok=True)
    (out / "seq_index.json").write_text(json.dumps(
        [[seq, f["geometry"]["coordinates"][1], f["geometry"]["coordinates"][0]] for f in sel]))
    poses = {}
    for k, f in enumerate(sel):   # file order = capture-time order (sequential_matcher relies on it)
        i = f["id"]
        fp = out / "images" / f"{k:04d}_{i}.jpg"
        if not fp.exists():
            u = f.get("thumb_2048_url")
            if not u:
                print("no thumb_2048 for", i); continue
            tmp = fp.with_suffix(".part")
            urllib.request.urlretrieve(u, tmp)
            tmp.rename(fp)
        g = f["geometry"]["coordinates"]
        poses[fp.name] = {"id": i, "lng": g[0], "lat": g[1],
                          "alt": f.get("altitude"),
                          "azimuth": f.get("computed_camera_azimuth"),
                          "captured_at": f.get("captured_at"),
                          "creator": (f.get("creator") or {}).get("username")}
        print(f"[{k+1}/{len(sel)}]", i, round(g[1], 5), round(g[0], 5))
    (out / "poses.json").write_text(json.dumps(poses, indent=1))
    print(f"SEQ={seq} images={len(poses)} -> {out/'images'}")
    print("NEXT: python3 pipeline.py colmap --seq", seq)


# ---------------------------------------------------------------- colmap
def colmap_bin():
    """colmap on PATH, else micromamba env 'gs' (install_colmap.sh)."""
    c = shutil.which("colmap")
    if c:
        return c
    for cand in (HERE / ".mamba" / "envs" / "gs" / "bin" / "colmap",
                 Path.home() / ".local/share/mamba/envs/gs/bin/colmap"):
        if cand.exists():
            return str(cand)
    sys.exit("colmap missing -> run: bash install_colmap.sh  (no sudo needed)")


def sh(cmd, cwd=None, log=None):
    print("+", " ".join(map(str, cmd)))
    with (log.open("a") if log else open(os.devnull, "a")) as fh:
        return subprocess.run(cmd, cwd=cwd, stdout=fh, stderr=subprocess.STDOUT).returncode


def cmd_colmap(a):
    out = GS / a.seq
    db = out / "database.sqlite"
    log = out / "colmap.log"
    imgs = out / "images"
    sp0 = out / "sparse0"
    sp0.mkdir(exist_ok=True)
    if not db.exists() or a.force:
        rc = sh([colmap_bin(), "feature_extractor", "--database_path", db, "--image_path", imgs,
                 "--ImageReader.single_camera", "1", "--FeatureExtraction.use_gpu", "1"], log=log)
        rc |= sh([colmap_bin(), "sequential_matcher", "--database_path", db,
                  "--FeatureMatching.use_gpu", "1"], log=log)
        rc |= sh([colmap_bin(), "mapper", "--database_path", db, "--image_path", imgs,
                  "--output_path", sp0, "--Mapper.ba_global_function_tolerance", "1e-6"], log=log)
        if rc:
            sys.exit(f"colmap failed, see {log}")
    # pick largest reconstruction across sparse0/ and sparse1/ (1/ = exhaustive-match round)
    cands = [d for g in ("sparse0", "sparse1") for d in (out / g).glob("*") if (d / "images.bin").exists()]
    best = max(cands, key=lambda d: (d / "images.bin").stat().st_size)
    print("reconstruction:", best)
    # COLMAP 4.x bundle_adjuster refuses a non-existing output_path -> mkdir first
    (out / "sparse").mkdir(exist_ok=True)
    rc_ba = sh([colmap_bin(), "bundle_adjuster", "--input_path", best, "--output_path", out / "sparse"], log=log)
    if rc_ba:
        sys.exit(f"bundle_adjuster failed, see {log}")
    (out / "undistorted").mkdir(exist_ok=True)
    sh([colmap_bin(), "image_undistorter", "--image_path", imgs, "--input_path", out / "sparse",
        "--output_path", out / "undistorted", "--output_type", "COLMAP"], log=log)
    (out / "sparse_txt").mkdir(exist_ok=True)
    reg = sh([colmap_bin(), "model_converter", "--input_path", out / "sparse",
              "--output_path", out / "sparse_txt", "--output_type", "TXT"], log=log)
    print("colmap done ->", out / "undistorted")
    print("NEXT: python3 pipeline.py train --seq", a.seq)


# ---------------------------------------------------------------- convert (colmap bin -> nerfstudio transforms.json)
def cmd_convert(a):
    """nerfstudio 1.1.5 removed `ns-process-data colmap`; use library colmap_to_json."""
    out = GS / a.seq
    ns_data = out / "ns_data"
    if (ns_data / "transforms.json").exists():
        print("transforms.json exists, nothing to do"); return
    ns_data.mkdir(exist_ok=True)
    for f in ("cameras.bin", "images.bin", "points3D.bin", "rigs.bin", "frames.bin"):
        shutil.copy(out / "sparse" / f, ns_data / f)
    if not (ns_data / "images").exists():
        # transforms.json carries OPENCV distortion for the ORIGINAL images;
        # the datamanager undistorts them itself -> copy originals, NOT undistorted/ (res-mismatch crash)
        shutil.copytree(out / "images", ns_data / "images")
    code = ("from pathlib import Path; from nerfstudio.process_data.colmap_utils import colmap_to_json; "
            f"import sys; n=colmap_to_json(Path({str(ns_data)!r}), Path({str(ns_data)!r})); sys.exit(0 if n else 1)")
    rc = sh([venv_python(), "-c", code], log=out / "convert.log")
    if rc:
        sys.exit(f"convert failed, see {out/'convert.log'}")
    print("convert done ->", ns_data / "transforms.json")
    print("NEXT: python3 pipeline.py train --seq", a.seq)


# ---------------------------------------------------------------- train
def venv_python():
    vp = HERE / ".venv" / "bin" / "python"
    return str(vp) if vp.exists() else sys.executable


def cmd_train(a):
    out = GS / a.seq
    ns_data = out / "ns_data"
    datadir = ns_data if (ns_data / "transforms.json").exists() else out / "undistorted"
    if not (datadir / "transforms.json").exists():
        sys.exit("run colmap first, then convert sparse->transforms.json (see README 'transform 단계')")
    ns = HERE / ".venv" / "bin" / "ns-train"
    if not ns.exists():
        sys.exit("nerfstudio missing -> run: python3 pipeline.py setup")
    # gsplat JIT needs nvcc+ninja on PATH; open3d needs libusb from .libs (sudo-free installs)
    nv = HERE / ".venv" / "lib" / "python3.11" / "site-packages" / "nvidia" / "cu13" / "bin"
    os.environ["PATH"] = f"{HERE/'.venv/bin'}:{nv}:" + os.environ.get("PATH", "")
    libs = HERE / ".libs" / "usr" / "lib" / "x86_64-linux-gnu"
    if libs.exists():
        os.environ["LD_LIBRARY_PATH"] = str(libs) + ":" + os.environ.get("LD_LIBRARY_PATH", "")
    os.environ.setdefault("MAX_JOBS", "10")
    rc = sh([str(ns), "splatfacto", "--data", str(datadir),
             "--output-dir", str(out / "ns"), "--vis", "tensorboard",
             "--max-num-iterations", str(a.iters)], log=out / "train.log")
    if rc:
        sys.exit(f"train failed, see {out/'train.log'}")
    print("NEXT: python3 pipeline.py package --seq", a.seq)


# ---------------------------------------------------------------- package
def parse_images_txt(p: Path):
    lines = [l for l in p.read_text().splitlines() if l and not l.startswith("#")]
    out = {}
    i = 0
    while i < len(lines):
        parts = lines[i].split()
        name, qw, qx, qy, qz, x, y, z = parts[9], *parts[1:8]
        out[name.split("/")[-1]] = {"q": [float(qw), float(qx), float(qy), float(qz)],
                                    "t": [float(x), float(y), float(z)]}
        i += 2
    return out


def cam_center(t, q):
    # world->cam rotation R from quaternion; cam center = -R^T t
    qw, qx, qy, qz = q
    R = [[1-2*(qy*qy+qz*qz), 2*(qx*qy-qz*qw),   2*(qx*qz+qy*qw)],
         [2*(qx*qy+qz*qw),   1-2*(qx*qx+qz*qz), 2*(qy*qz-qx*qw)],
         [2*(qx*qz-qy*qw),   2*(qy*qz+qx*qw),   1-2*(qx*qx+qy*qy)]]
    return [-(R[0][r]*t[0] + R[1][r]*t[1] + R[2][r]*t[2]) for r in range(3)]


def cmd_package(a):
    out = GS / a.seq
    poses = json.loads((out / "poses.json").read_text())
    cams = parse_images_txt(out / "sparse_txt" / "images.txt")
    lat0 = sum(v["lat"] for v in poses.values()) / len(poses)
    real, rec = [], []
    for name, cam in cams.items():
        p = poses[name]
        e = p["lng"] * 111320 * math.cos(math.radians(lat0))
        n = p["lat"] * 110540
        real.append([e, n, p.get("alt") or 40.0])
        rec.append(cam_center(cam["t"], cam["q"]))
    # least-squares scale: s = dot(rec,real)/dot(rec,rec), align axes later with PCA rotation
    import numpy as np
    Rm, Em = np.array(rec), np.array(real)
    Rc, Ec = Rm - Rm.mean(0), Em - Em.mean(0)
    U, S, Vt = np.linalg.svd(Rc.T @ Ec)
    R = (U @ Vt).T
    s = float((S.sum()) / (np.linalg.norm(Rc, 'fro')**2 + 1e-9))
    # ply
    plys = list(out.rglob("gaussian*.ply")) + list(out.rglob("*.ply"))
    if not plys:
        sys.exit("no .ply found — train first")
    ply = max(plys, key=lambda p: p.stat().st_size)
    dst_dir = REPO / "public" / "gaussians"
    dst_dir.mkdir(exist_ok=True)
    shutil.copy(ply, dst_dir / f"{a.seq}.ply")
    creators = sorted({v["creator"] for v in poses.values() if v.get("creator")})
    meta = {"sequence": a.seq, "ply": f"/gaussians/{a.seq}.ply", "images": len(poses),
            "similarity": {"scale": s, "R": R.tolist(), "rec_center": Rm.mean(0).tolist(),
                           "enu_center": Em.mean(0).tolist(),
                           "lon0": poses[list(poses)[0]]["lng"], "lat0": poses[list(poses)[0]]["lat"]},
            "credits": [{"creator": c, "license": "CC-BY 2.0",
                         "url": f"https://www.mapillary.com/map/embed?sequence={a.seq}"} for c in creators]}
    (dst_dir / f"{a.seq}.meta.json").write_text(json.dumps(meta, indent=1))
    print("PACKAGED:", dst_dir / f"{a.seq}.ply", "meta:", dst_dir / f"{a.seq}.meta.json")


# ---------------------------------------------------------------- setup/doctor
def cmd_setup(a):
    uv = shutil.which("uv")
    if not (HERE / ".venv").exists():
        if uv:
            sh([uv, "venv", "--python", "3.11", HERE / ".venv"])
        else:
            cands = ["/usr/bin/python3.11", "/usr/bin/python3.12"]
            py = next((c for c in cands if Path(c).exists()), None)
            if not py:
                sys.exit("need python3.11/3.12 (sudo apt install -y python3.11 python3.11-venv) "
                         "or install uv: curl -LsSf https://astral.sh/uv/install.sh | sh")
            sh([py, "-m", "venv", HERE / ".venv"])
    vp = HERE / ".venv" / "bin" / "pip"
    if uv:
        up = [uv, "pip", "install", "--python", str(HERE / ".venv" / "bin" / "python")]
        sh(up + ["-U", "pip"])
        sh(up + ["numpy", "scipy", "pillow", "requests"])
        sh(up + ["torch", "--index-url", "https://download.pytorch.org/whl/cu128"])
        sh(up + ["nerfstudio"])
    else:
        sh([vp, "install", "-U", "pip"])
        sh([vp, "install", "numpy", "scipy", "pillow", "requests"])
        sh([vp, "install", "torch", "--index-url", "https://download.pytorch.org/whl/cu128"])
        sh([vp, "install", "nerfstudio"])
    if shutil.which("colmap") is None:
        print("install colmap: sudo apt install -y colmap")
    print("setup done. run: python3 pipeline.py doctor")


def cmd_doctor(a):
    lines = ["GS pipeline doctor", "py", sys.version.split()[0]]
    try:
        cb = colmap_bin()
    except SystemExit:
        cb = "MISSING"
    lines.append("colmap: " + cb)
    py = HERE / ".venv" / "bin" / "python"
    if py.exists():
        probe = ('import torch;print("torch",torch.__version__,"cuda",torch.cuda.is_available(),'
                 '"sm",torch.cuda.get_device_capability() if torch.cuda.is_available() else "-")')
        r = subprocess.run([str(py), "-c", probe], capture_output=True, text=True)
        lines.append((r.stdout + r.stderr).strip())
        r2 = subprocess.run([str(py), "-c", 'import importlib.metadata as m;print("nerfstudio",m.version("nerfstudio"))'],
                            capture_output=True, text=True)
        lines.append((r2.stdout + r2.stderr).strip()[-200:])
    else:
        lines.append("venv MISSING -> run: python3 pipeline.py setup")
    rep = HERE / "GS_DOCTOR_REPORT.txt"
    rep.write_text("\n".join(lines))
    print("\n".join(lines))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fetch"); f.add_argument("--seq", default="auto")
    f.add_argument("--min-imgs", type=int, default=60); f.add_argument("--max-calls", type=int, default=260)
    f.add_argument("--max-gap", type=float, default=8.0, help="split sequence where consecutive imgs are > this many m apart")
    f.add_argument("--min-step", type=float, default=0.5, help="drop imgs closer than this to the previous kept one (stationary dupes)")
    f.add_argument("--max-imgs", type=int, default=250, help="cap per run (exhaustive matching is O(n^2))")
    c = sub.add_parser("colmap"); c.add_argument("--seq", required=True); c.add_argument("--force", action="store_true")
    t = sub.add_parser("train"); t.add_argument("--seq", required=True); t.add_argument("--iters", type=int, default=20000)
    k = sub.add_parser("package"); k.add_argument("--seq", required=True)
    v = sub.add_parser("convert"); v.add_argument("--seq", required=True)
    sub.add_parser("setup"); sub.add_parser("doctor")
    a = p.parse_args()
    {"fetch": cmd_fetch, "colmap": cmd_colmap, "train": cmd_train, "package": cmd_package,
     "convert": cmd_convert,
     "setup": cmd_setup, "doctor": cmd_doctor}[a.cmd](a)


if __name__ == "__main__":
    main()
