#!/usr/bin/env bash
# 打商店提交包：dist/kacha-bookmark-board-v<version>.zip
# 用法：bash pack.sh        （Mac / Windows Git Bash 均可）
set -euo pipefail
cd "$(dirname "$0")"

PY="$(command -v python3 || command -v python || true)"
if [ -z "$PY" ]; then
  echo "✗ 需要 python3 或 python" >&2
  exit 1
fi

"$PY" - <<'PYEOF'
import json, os, sys, zipfile, pathlib

root = pathlib.Path(".")
try:
    m = json.load(open("manifest.json", encoding="utf-8"))
except Exception as e:
    sys.exit(f"✗ manifest.json 解析失败：{e}")

version, raw_name = m["version"], m["name"]

# manifest 的 name/description 用了 __MSG_ 占位符时，解析出真实名称用于打印，
# 并校验 _locales 是否完整（缺 default_locale 或缺 key 会导致扩展直接加载失败）
name = raw_name
if raw_name.startswith("__MSG_") and raw_name.endswith("__"):
    key = raw_name[6:-2]
    loc = m.get("default_locale")
    if not loc:
        sys.exit("✗ manifest 用了 __MSG_ 占位符但没有 default_locale")
    mp = pathlib.Path("_locales") / loc / "messages.json"
    if not mp.exists():
        sys.exit(f"✗ 找不到 {mp}")
    msgs = json.load(open(mp, encoding="utf-8"))
    if key not in msgs:
        sys.exit(f"✗ {mp} 里缺少 key「{key}」")
    name = msgs[key].get("message", raw_name)
    for loc_dir in sorted(pathlib.Path("_locales").iterdir()):
        f = loc_dir / "messages.json"
        if not loc_dir.is_dir() or not f.exists():
            continue
        d = json.load(open(f, encoding="utf-8"))
        missing = [k for k in msgs if k not in d]
        if missing:
            sys.exit(f"✗ {f} 缺少 key：{', '.join(missing)}")

# 商店硬性要求：包里不能有 key 字段（Chrome 直接拒收，Edge 也不认）
if "key" in m:
    sys.exit("✗ manifest.json 含 key 字段，商店会拒收，请先删除")

EXCLUDE_DIRS  = {".git", "docs", "dist", "node_modules", ".github"}
EXCLUDE_NAMES = {".gitignore", ".DS_Store", "Thumbs.db"}
EXCLUDE_EXT   = {".md", ".zip", ".sh"}

files = []
for p in sorted(root.rglob("*")):
    if p.is_dir():
        continue
    if set(p.parts) & EXCLUDE_DIRS:
        continue
    if p.name in EXCLUDE_NAMES or p.name.startswith("_"):
        continue
    if p.suffix.lower() in EXCLUDE_EXT:
        continue
    files.append(p)

# 包根目录必须有 manifest.json，否则商店校验直接失败
if not any(f.as_posix() == "manifest.json" for f in files):
    sys.exit("✗ manifest.json 不在包根目录")

os.makedirs("dist", exist_ok=True)
out = f"dist/kacha-bookmark-board-v{version}.zip"
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in files:
        z.write(f, f.as_posix())

kb = os.path.getsize(out) / 1024
print(f"✓ {name}  v{version}")
print(f"✓ {out}   {kb:.1f} KB / {len(files)} 个文件")
for f in files:
    print(f"    {f.as_posix()}")
PYEOF
