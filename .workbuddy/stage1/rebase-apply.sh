#!/bin/bash
# 实际把纯阶段1 hunk 应用到 V2（=当前生产副本），fuzz=0（精确匹配，失败不误伤）。
set -u
ROOT=/Users/zhangjunfeng/Documents/laozhangai-product
SNAP=$ROOT/.workbuddy/stage0/prod-src-20261106
MERGE=$ROOT/.workbuddy/stage1/merge-sandbox/server
PROD=$ROOT/.workbuddy/stage0/prod-src-latest
V2=/tmp/hg-rebase-v2
RB=/tmp/hg-rebase

rm -rf "$V2" "$RB"; mkdir -p "$RB"; cp -a "$PROD" "$V2"

PAIRS="db/queries/purchases.py|db/queries/purchases.py
erp_db.py|erp_db.py
server.py|server.py
db/queries/sales.py|db/queries/sales.py
db/queries/approvals.py|db/queries/approvals.py"

echo "$PAIRS" | while IFS='|' read -r rel mrel; do
  [ -z "$rel" ] && continue
  a="$RB/a/$rel"; b="$RB/b/$rel"; mkdir -p "$(dirname "$a")" "$(dirname "$b")"
  cp "$SNAP/$rel" "$a"; cp "$MERGE/$mrel" "$b"
  ( cd "$RB" && diff -u "a/$rel" "b/$rel" ) > "$RB/$(echo $rel | tr '/' '_').patch"
  echo "== apply (fuzz=0) $rel =="
  ( cd "$V2" && patch -p1 --fuzz=0 --dry-run < "$RB/$(echo $rel | tr '/' '_').patch" ) 2>&1 | tail -6
done
echo "--- 以上为 dry-run；若全部 patching file 无 FAILED，再实跑 ---"
