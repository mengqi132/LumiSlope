#!/usr/bin/env bash
set -euo pipefail
SRC="${1:-${SRC_DIR:-}}"
if [[ -z "$SRC" ]]; then
  echo "Usage: ./scripts/optimize-assets.sh /path/to/original-models" >&2
  exit 1
fi
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/public/assets/models"
mkdir -p "$OUT"
optimize() {
  local source="$1" target="$2" ratio="$3"
  npx --yes @gltf-transform/cli optimize "$SRC/$source" "$OUT/$target.glb" \
    --compress meshopt --texture-compress webp --texture-size 1024 \
    --simplify true --simplify-ratio "$ratio" --simplify-error 0.001 \
    --simplify-lock-border true
}
optimize "原创单板滑雪者.glb" skier 0.18
optimize "高山覆雪云杉.glb" pine 0.65
optimize "雪覆三岩花岗岩群.glb" rocks 0.75
optimize "高山覆雪冷杉倒木.glb" log 0.65
optimize "高山宽缓雪坡起跳台.glb" ramp 0.60
optimize "雪脊蓝门架的正交三分之四视角.glb" gate 0.80
optimize "巨型蓝冰天然拱门.glb" ice-arch 0.85
optimize "绯红积雪天然岩门.glb" rock-arch 0.80
optimize "雪地浅拱木桥.glb" bridge 0.90
optimize "两层高山雪村木石民宿.glb" chalet 0.75
optimize "未来雪城平顶塔楼.glb" tower 0.85
optimize "雪城未来屋顶通风机组.glb" hvac 0.65
ls -lh "$OUT"
