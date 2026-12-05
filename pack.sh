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

version, name = m["version"], m["name"]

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
