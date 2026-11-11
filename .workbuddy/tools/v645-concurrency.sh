#!/bin/bash
# v645 并发压测：量 2 核机上 Hermes 网关并发处理时的 CPU 峰值与延迟退化
# 只打 t10 演示租户的 api_server，不碰老板自用实例
set -u
K=hm-t10-ea7666ca6f154f2f4d4491f424806016
U=http://127.0.0.1:18810/v1/chat/completions
CG=/sys/fs/cgroup/hergent_tenants/t10/memory.current
OUT=/tmp/v645-conc
mkdir -p $OUT

tm() { date +%H:%M:%S; }

# 采样器：每 0.5s 记一次「t10 cgroup 内存 / 全机 CPU 空闲 / 可用内存」
SAMPLE=$OUT/samples.log
: > $SAMPLE
(
  while :; do
    M=$(( $(cat $CG 2>/dev/null || echo 0) / 1048576 ))
    read -r _ u n s i w irq sirq _ < /proc/stat
    tot=$((u+n+s+i+w+irq+sirq)); idle=$((i+w))
    echo "$(date +%s.%N) $M $tot $idle $(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)"
    sleep 0.5
  done
) &
SAMPLER=$!

one() {
  local i=$1 label=$2
  local t0=$(date +%s.%N)
  local code
  code=$(curl -s -m 180 -X POST "$U" \
    -H "Authorization: Bearer $K" -H "Content-Type: application/json" \
    -d "{\"model\":\"hermes-agent\",\"messages\":[{\"role\":\"user\",\"content\":\"$label 只回两个字：好的\"}],\"stream\":false}" \
    -o "$OUT/r$i.json" -w '%{http_code}')
  local t1=$(date +%s.%N)
  local dur=$(awk -v a=$t0 -v b=$t1 'BEGIN{printf "%.2f", b-a}')
  local tok=$(python3 -c "import json;print(json.load(open('$OUT/r$i.json')).get('usage',{}).get('total_tokens','?'))" 2>/dev/null || echo err)
  echo "req$i http=$code 耗时=${dur}s tokens=$tok"
}

echo "=== [1] 串行 3 条（基线）==="
tm
for i in 1 2 3; do one $i "串行第$i条"; done
tm
echo "串行后 t10=$(( $(cat $CG)/1048576 ))MB"

echo "=== [2] 并发 3 条（模拟 3 个用户同时用）==="
tm
for i in 4 5 6; do one $i "并发第$i条" & done
wait
tm
echo "并发后 t10=$(( $(cat $CG)/1048576 ))MB"

echo "=== [3] 并发 6 条（压过载）==="
tm
for i in 7 8 9 10 11 12; do one $i "过载第$i条" & done
wait
tm
echo "过载后 t10=$(( $(cat $CG)/1048576 ))MB"

kill $SAMPLER 2>/dev/null
wait $SAMPLER 2>/dev/null

echo "=== CPU 峰值（按相邻样本算区间利用率）==="
python3 - "$SAMPLE" <<'PY'
import sys
rows=[]
for ln in open(sys.argv[1]):
    p=ln.split()
    if len(p)<5: continue
    rows.append((float(p[0]), int(p[1]), int(p[2]), int(p[3]), int(p[4])))
if len(rows)<2:
    print("样本不足"); raise SystemExit
busy=[]
for a,b in zip(rows, rows[1:]):
    dt=b[0]-a[0]; tot=b[2]-a[2]; idle=b[3]-a[3]
    if dt<=0 or tot<=0: continue
    busy.append(100.0*(tot-idle)/tot)
mem=[r[1] for r in rows]; av=[r[4] for r in rows]
busy.sort()
print(f"CPU 利用率：中位 {busy[len(busy)//2]:.1f}%  峰值 {busy[-1]:.1f}%  "
      f"P90 {busy[int(len(busy)*0.9)-1]:.1f}%  （2 核 = 200% 满载）")
print(f"t10 内存：起 {mem[0]}MB / 峰 {max(mem)}MB / 末 {mem[-1]}MB")
print(f"系统可用内存：起 {av[0]}MB / 最低 {min(av)}MB / 末 {av[-1]}MB")
PY
echo "=== 全机内存 ==="
free -m | head -2
