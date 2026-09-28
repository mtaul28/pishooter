#!/usr/bin/env python3
"""Build a PiShooter media pack from a folder of G3-style machine assets.

Media packs live OUTSIDE the repository (default ~/.pishooter/media) and are only
used on your own machine. Nothing here is copied into the project.

Expected source layout (any parent folder works, it is searched):
    feats/<feat>/[<variant>/]<name>_color.ogv   colour layer
                                 <name>_alpha.ogv   transparency layer: opacity in luma, chroma zeroed (optional)
                                 <name>.ogg         sound (optional)
                                 <name>.pnl         cabinet LED light pattern (ignored)
    feats/dart/<s01..s20|d01..|t01..|bull|dbull|miss>/...   per-dart hit animations
    attract/**/*.ogv|*.jpg                                  idle-screen playlist
    **/backgrounds/*.jpg, fonts (Franchise, Gentium, Cantarell)  arcade-layout skin

Browsers can no longer play Ogg Theora, so videos are converted with ffmpeg to
WebM (VP9), merging the colour and alpha layers into one transparent video.

Usage:
    python3 scripts/import_media.py SOURCE_DIR [--out ~/.pishooter/media] [--width 960] [--jobs 4]
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

# feats/<folder> -> PiShooter event id (awards use the ids in web/js/engine/awards.js)
FEAT_EVENTS = {
    "ton80": "ton80",
    "hton": "highTon",
    "lton": "lowTon",
    "hattrick": "hatTrick",
    "3intheblack": "threeInBlack",
    "3inabed": "threeInBed",
    "whitehorse": "whiteHorse",
    "bust": "bust",
    "gotcha": "gotcha",
    "bermuda": "halved",
    "win": "win",
}
SKIP_VARIANTS = {"remotegame-loss"}          # online-play only
SKIP_ATTRACT = re.compile(r"remoteplay|/1000-hammer/", re.I)
# Arcade-layout font roles -> filename fragments to look for in the source.
FONT_ROLES = {"display": ("franchise",), "score": ("genbas", "gentium"), "ticker": ("cantarell",)}


def hit_code(folder):
    """dart/<folder> -> PiShooter hit code: s05 -> S5, d20 -> D20, t19 -> T19."""
    f = folder.lower()
    if f in ("bull", "dbull", "miss"):
        return {"bull": "SB", "dbull": "DB", "miss": "MISS"}[f]
    m = re.match(r"^([sdt])0?(\d{1,2})$", f)
    if m and 1 <= int(m.group(2)) <= 20:
        return m.group(1).upper() + str(int(m.group(2)))
    return None


def find_dir(root, name):
    """The directory called `name` with the most videos directly under its subfolders.

    Handles nesting like feats/feats and ignores same-named image-only folders.
    """
    best, best_n = None, 0
    for p in root.rglob(name):
        if not p.is_dir():
            continue
        n = sum(1 for _ in p.glob("*/**/*.ogv")) + sum(1 for _ in p.glob("*.ogv"))
        # Prefer the innermost folder when counts tie (feats/feats over feats).
        if n > best_n or (n == best_n and n and len(p.parts) > len(best.parts)):
            best, best_n = p, n
    return best


def probe_timing(path):
    """(frames per second, true duration) of a Theora file.

    G3 clips use empty "repeat the previous frame" packets for held frames. ffmpeg's decoder
    emits nothing for them, so the real length comes from the packet count, and the
    conversion re-inserts the held frames (fps) and the trailing hold (tpad + trim).
    """
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_packets",
                        "-show_entries", "stream=nb_read_packets,r_frame_rate", "-of", "json", str(path)],
                       capture_output=True, text=True)
    try:
        st = json.loads(r.stdout)["streams"][0]
        num, den = (int(x) for x in st["r_frame_rate"].split("/"))
        fps = num / den if den else 24.0
        return fps, int(st["nb_read_packets"]) / fps
    except (ValueError, KeyError, IndexError, ZeroDivisionError):
        return 24.0, None


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


class Importer:
    def __init__(self, out, width, jobs, force):
        self.out = out
        self.width = width
        self.jobs = jobs
        self.force = force
        self.tasks = []  # (label, argv, dest)

    # ---- conversion jobs --------------------------------------------------------------------
    def video(self, color, alpha, dest, width):
        dest = self.out / dest
        if dest.exists() and not self.force:
            return
        fps, duration = probe_timing(color)
        # Re-create held frames at a constant rate, and keep the final hold to the true length.
        # setpts first: some alpha layers declare a negative start time, which would otherwise
        # shift them a couple of frames behind the colour layer.
        timing = f"setpts=PTS-STARTPTS,fps={fps:g}" + (f",tpad=stop_mode=clone:stop_duration=10,trim=duration={duration:.3f}" if duration else "")
        scale = f"scale='min({width},iw)':-2"
        if alpha:
            # The alpha layer's opacity is its luma (Y) plane; its chroma planes are zeroed,
            # which is why it looks green when viewed as a normal video.
            graph = (f"[0:v]{timing},{scale}[c];"
                     f"[1:v]{timing},{scale},format=yuv420p,extractplanes=y[a];"
                     f"[c][a]alphamerge,format=yuva420p")
            argv = ["ffmpeg", "-y", "-loglevel", "error", "-i", str(color), "-i", str(alpha),
                    "-filter_complex", graph, "-an", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0"]
        else:
            argv = ["ffmpeg", "-y", "-loglevel", "error", "-i", str(color), "-vf", f"{timing},{scale}",
                    "-an", "-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p"]
        argv += ["-b:v", "0", "-crf", "34", "-deadline", "good", "-cpu-used", "4", "-row-mt", "1", str(dest)]
        self.tasks.append((dest.name, argv, dest))

    def copy(self, src, dest):
        dest = self.out / dest
        if not dest.exists() or self.force:
            shutil.copyfile(src, dest)

    def run(self):
        def work(task):
            label, argv, dest = task
            tmp = dest.with_suffix(".part.webm")
            argv = argv[:-1] + [str(tmp)]
            r = subprocess.run(argv, capture_output=True, text=True)
            if r.returncode != 0:
                tmp.unlink(missing_ok=True)
                return f"FAILED {label}: {r.stderr.strip()[:300]}"
            os.replace(tmp, dest)
            return f"ok     {label}"

        total = len(self.tasks)
        if not total:
            print("All videos already converted (use --force to redo).")
            return 0
        print(f"Converting {total} videos with {self.jobs} parallel jobs…")
        failures = 0
        with ThreadPoolExecutor(max_workers=self.jobs) as pool:
            for i, msg in enumerate(pool.map(work, self.tasks), 1):
                failures += msg.startswith("FAILED")
                print(f"  [{i}/{total}] {msg}", flush=True)
        return failures

    # ---- scanning ---------------------------------------------------------------------------------
    def clip(self, color):
        """Return (alpha, sound) paths that belong to a *_color.ogv file.

        The .pnl files next to them look like PNGs but hold cabinet LED light sequences,
        not artwork, so they are not imported.
        """
        base = color.name[: -len("_color.ogv")]
        alpha = color.with_name(base + "_alpha.ogv")
        sound = color.with_name(base + ".ogg")
        if not sound.exists():  # some feats keep one sound at the feat level
            sounds = sorted(color.parent.parent.glob("*.ogg"))
            sound = sounds[0] if sounds else None
        return (alpha if alpha.exists() else None, sound)

    def build(self, source):
        pack = {"version": 1, "name": source.name, "events": {}, "hits": {}, "attract": [], "ui": {}}
        for sub in ("events", "hits", "attract", "ui"):
            (self.out / sub).mkdir(parents=True, exist_ok=True)

        feats = find_dir(source, "feats")
        if feats:
            for folder, event in FEAT_EVENTS.items():
                d = feats / folder
                if not d.is_dir():
                    continue
                entries = []
                colors = sorted(d.rglob("*_color.ogv"))
                for k, color in enumerate(colors, 1):
                    rel = color.relative_to(d).parts
                    if any(p in SKIP_VARIANTS for p in rel):
                        continue
                    alpha, sound = self.clip(color)
                    name = f"{event}-{k}"
                    entry = {"video": f"events/{name}.webm"}
                    self.video(color, alpha, entry["video"], self.width)
                    if sound:
                        entry["sound"] = f"events/{name}.ogg"
                        self.copy(sound, entry["sound"])
                    entries.append(entry)
                if entries:
                    pack["events"][event] = entries

            darts = feats / "dart"
            if darts.is_dir():
                for d in sorted(p for p in darts.iterdir() if p.is_dir()):
                    code = hit_code(d.name)
                    colors = sorted(d.glob("*_color.ogv"))
                    if not code or not colors:
                        continue
                    alpha, sound = self.clip(colors[0])
                    entry = {"video": f"hits/{code}.webm"}
                    self.video(colors[0], alpha, entry["video"], 400)
                    if sound:
                        entry["sound"] = f"hits/{code}.ogg"
                        self.copy(sound, entry["sound"])
                    pack["hits"][code] = entry

        attract = find_dir(source, "attract")
        if attract:
            for f in sorted(attract.rglob("*")):
                rel = "/" + f.relative_to(attract).as_posix()
                if not f.is_file() or SKIP_ATTRACT.search(rel):
                    continue
                name = slug(f.stem)
                if f.suffix.lower() == ".ogv":
                    item = {"video": f"attract/{name}.webm"}
                    self.video(f, None, item["video"], max(self.width, 1280))
                elif f.suffix.lower() in (".jpg", ".jpeg", ".png") and "ads" in rel:
                    item = {"image": f"attract/{name}{f.suffix.lower()}", "seconds": 8}
                    self.copy(f, item["image"])
                else:
                    continue
                pack["attract"].append(item)

        # Arcade layout skin: game backgrounds and display fonts.
        bgs = []
        for d in (p for p in source.rglob("backgrounds") if p.is_dir()):
            for f in sorted(d.glob("*.jp*g")):
                dest = f"ui/bg-{len(bgs) + 1}.jpg"
                self.copy(f, dest)
                bgs.append(dest)
        if bgs:
            pack["ui"]["backgrounds"] = bgs
        fonts = {}
        for f in sorted(source.rglob("*")):
            if f.suffix.lower() not in (".ttf", ".otf") or not f.is_file():
                continue
            for role, keys in FONT_ROLES.items():
                if role not in fonts and any(k in f.name.lower() for k in keys):
                    dest = f"ui/font-{role}{f.suffix.lower()}"
                    self.copy(f, dest)
                    fonts[role] = dest
        if fonts:
            pack["ui"]["fonts"] = fonts
        return pack


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("source", type=Path, help="folder containing feats/ and/or attract/")
    ap.add_argument("--out", type=Path, default=Path("~/.pishooter/media"), help="media pack folder (default ~/.pishooter/media)")
    ap.add_argument("--width", type=int, default=960, help="max width of award videos (default 960; lower = lighter on a Pi)")
    ap.add_argument("--jobs", type=int, default=max(1, (os.cpu_count() or 2) // 2), help="parallel ffmpeg jobs")
    ap.add_argument("--force", action="store_true", help="re-convert files that already exist")
    ap.add_argument("--name", help="pack name shown in Settings (default: the source folder name)")
    args = ap.parse_args()

    source, out = args.source.expanduser().resolve(), args.out.expanduser().resolve()
    if not source.is_dir():
        ap.error(f"{source} is not a folder")
    if not shutil.which("ffmpeg"):
        ap.error("ffmpeg is required (Pi: sudo apt install ffmpeg · Mac: brew install ffmpeg)")
    repo = Path(__file__).resolve().parents[1]
    if out == repo or repo in out.parents:
        ap.error("keep media packs outside the PiShooter repository (e.g. the default ~/.pishooter/media)")

    imp = Importer(out, args.width, args.jobs, args.force)
    pack = imp.build(source)
    if args.name:
        pack["name"] = args.name
    failures = imp.run()
    # Drop entries whose video failed to convert.
    for group in list(pack["events"].values()) + list(pack["hits"].values()) + [pack["attract"]]:
        items = group if isinstance(group, list) else [group]
        for it in items:
            if "video" in it and not (out / it["video"]).exists():
                it.pop("video")
    pack["events"] = {k: [e for e in v if e] for k, v in pack["events"].items()}
    pack["hits"] = {k: v for k, v in pack["hits"].items() if "video" in v}
    pack["attract"] = [a for a in pack["attract"] if "video" in a or "image" in a]
    (out / "pack.json").write_text(json.dumps(pack, indent=1))

    print(f"\nMedia pack written to {out}")
    print(f"  events:  {', '.join(f'{k} ({len(v)})' for k, v in sorted(pack['events'].items()))}")
    print(f"  hits:    {len(pack['hits'])} dart animations")
    print(f"  attract: {len(pack['attract'])} items")
    print(f"  skin:    {len(pack['ui'].get('backgrounds', []))} backgrounds, fonts: {', '.join(pack['ui'].get('fonts', {})) or 'none'}")
    if failures:
        print(f"  {failures} video(s) failed to convert (see above)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
