#!/usr/bin/env bash
# rdea bootstrap — 처음 한 번 실행한다. 다시 실행해도 안전하다 (바뀌는 것이 없으면 아무것도 하지 않음).
#   curl -fsSL https://raw.githubusercontent.com/tristanjung1006/rdea/main/tool/install.sh | bash
#   bash install.sh [--dir <폴더>] [--repo <url>] [--branch <이름>] [--installs run|offline|dry-run]
# 하는 일: git/git-lfs/node 확인 -> tool/ 만 부분 클론(LFS 미수신) -> `node tool/lib/setup.mjs` 에 나머지를 맡긴다.
set -euo pipefail
REPO="${RDEA_REPO:-https://github.com/tristanjung1006/rdea.git}"
DIR="${RDEA_DIR:-$HOME/rdea}"
BRANCH=""
PASS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --dir) DIR="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    --branch) BRANCH="$2"; shift 2 ;;
    *) PASS+=("$1"); shift ;;
  esac
done
for c in git node; do command -v "$c" >/dev/null 2>&1 || { echo "없음: $c — 설치 후 다시 실행하세요." >&2; exit 3; }; done
git lfs version >/dev/null 2>&1 || { echo "없음: git-lfs — 설치 후 다시 실행하세요 (macOS: brew install git-lfs)." >&2; exit 3; }
mkdir -p "$(dirname "$DIR")"; DIR="$(cd "$(dirname "$DIR")" && pwd)/$(basename "$DIR")"

origin=""; [ -d "$DIR/.git" ] && origin="$(git -C "$DIR" config --get remote.origin.url || true)"
if [ "$origin" = "$REPO" ]; then
  echo "rdea 저장소가 이미 있습니다: $DIR"
else
  if [ -e "$DIR" ] && [ -n "$(ls -A "$DIR" 2>/dev/null)" ]; then
    BAK="$DIR.bak-$(date -u +%Y%m%dT%H%M%S)"; mv "$DIR" "$BAK"; echo "rdea 저장소가 아닌 기존 폴더를 옮겼습니다 -> $BAK"
  fi
  echo "부분 클론: $REPO -> $DIR (tool/ 만, LFS 미수신)"
  GIT_LFS_SKIP_SMUDGE=1 git clone -q --filter=blob:none --no-checkout --depth 1 ${BRANCH:+--branch "$BRANCH"} "$REPO" "$DIR"
  GIT_LFS_SKIP_SMUDGE=1 git -C "$DIR" sparse-checkout set --cone tool
  GIT_LFS_SKIP_SMUDGE=1 git -C "$DIR" checkout -q "${BRANCH:-$(git -C "$DIR" rev-parse --abbrev-ref HEAD)}"
fi
exec node "$DIR/tool/lib/setup.mjs" --dir "$DIR" --repo "$REPO" ${BRANCH:+--branch "$BRANCH"} ${PASS[@]+"${PASS[@]}"}
