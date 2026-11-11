#!/bin/bash
# 把「纯阶段1 第3/4/5项改动」从 PROD_SNAP 基线重定位到【当前生产】源码。
set -u
ROOT=/Users/zhangjunfeng/Documents/laozhangai-product
SNAP=$ROOT/.workbuddy/stage0/prod-src-20261106
MERGE=$ROOT/.workbuddy/stage1/merge-sandbox/server
PROD=$ROOT/.workbuddy/stage0/prod-src-latest
V2=/tmp/hg-rebase-v2
RB=/tmp/hg-rebase

rm -rf "$V2" "$RB"
mkdir -p "$RB"
cp -a "$PROD" "$V2"

# 每行: 生产FLAT相对路径|merge/server下相对路径
PAIRS="db/queries/purchases.py|db/queries/purchases.py
erp_db.py|erp_db.py
server.py|server.py
db/queries/sales.py|db/queries/sales.py
db/queries/approvals.py|db/queries/approvals.py"

echo "$PAIRS" | while IFS='|' read -r rel mrel; do
  [ -z "$rel" ] && continue
  a="$RB/a/$rel"; b="$RB/b/$rel"
  mkdir -p "$(dirname "$a")" "$(dirname "$b")"
  if [ ! -f "$SNAP/$rel" ]; then echo "==== $rel : PROD_SNAP 无此文件，跳过 ===="; continue; fi
  cp "$SNAP/$rel" "$a"
  cp "$MERGE/$mrel" "$b"
  ( cd "$RB" && diff -u "a/$rel" "b/$rel" ) > "$RB/$(echo $rel | tr '/' '_').patch"
  echo "==================== $rel ===================="
  echo "  patch 行数: $(wc -l < "$RB/$(echo $rel | tr '/' '_').patch")"
  ( cd "$V2" && patch -p1 --dry-run --fuzz=2 < "$RB/$(echo $rel | tr '/' '_').patch" ) 2>&1 | tail -25
  echo
done
echo "V2: $V2 ; patches: $RB/*.patch"
