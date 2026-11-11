#!/bin/bash
# v645b 精简压测：6 并发 + 1 次真实读表（工具调用，CPU 密集）
set -u
K=hm-t10-ea7666ca6f154f2f4d4491f424806016
U=http://127.0.0.1:18810/v1/chat/completions
CG=/sys/fs/cgroup/hergent_tenants/t10/memory.current
m() { echo $(( $(cat $CG) / 1048576 )); }
cpu_now() { awk '/^cpu /{u=$2;n=$3;s=$4;i=$5;w=$6;t=$2+$3+$4+$5+$6+$7+$8;print t, i+w}' /proc/stat; }

one() {
  local i=$1 label=$2
  local t0=$(date +%s%N)
  local code
  code=$(curl -s -m 240 -X POST "$U" -H "Authorization: Bearer $K" -H "Content-Type: application/json" \
    -d "{\"model\":\"hermes-agent\",\"messages\":[{\"role\":\"user\",\"content\":\"$label 只回两个字：好的\"}],\"stream\":false}" \
    -o "/tmp/v645c-$i.json" -w '%{http_code}')
  local t1=$(date +%s%N)
  echo "req$i http=$code $(( (t1-t0)/10000000 ))cs"
}

echo "=== 6 并发 ==="
read -r T0 I0 < <(cpu_now)
echo "起始 mem=$(m)MB"
for i in 21 22 23 24 25 26; do one $i "并发六第$i条" & done
wait
read -r T1 I1 < <(cpu_now)
DT=$((T1-T0)); DI=$((I1-I0))
awk -v a=$DT -v b=$DI 'BEGIN{if(a>0)printf "窗口 CPU 平均利用率 %.1f%%（2 核=200%%）\n", 100*(a-b)/a}'
echo "6 并发后 mem=$(m)MB"

echo "=== 真实读表（工具调用）==="
read -r T0 I0 < <(cpu_now)
M0=$(m)
t0=$(date +%s%N)
CODE=$(curl -s -m 240 -X POST "$U" -H "Authorization: Bearer $K" -H "Content-Type: application/json" \
  -d '{"model":"hermes-agent","messages":[{"role":"user","content":"用 spreadsheet_query 读一下 /tmp/real_order.xlsx 的 summary，只要行列数，不要明细"}],"stream":false}' \
  -o /tmp/v645c-tool.json -w '%{http_code}')
t1=$(date +%s%N)
read -r T1 I1 < <(cpu_now)
echo "读表 http=$CODE 耗时=$(( (t1-t0)/10000000 ))cs mem: $M0 -> $(m)MB"
DT=$((T1-T0)); DI=$((I1-I0))
awk -v a=$DT -v b=$DI 'BEGIN{if(a>0)printf "窗口 CPU 平均利用率 %.1f%%\n", 100*(a-b)/a}'
python3 -c "import json;d=json.load(open('/tmp/v645c-tool.json'));c=d['choices'][0]['message']['content'];print('回复:',c[:200].replace(chr(10),' '));print('tokens:',d['usage']['total_tokens'])" 2>/dev/null
echo "=== 终态 ==="
free -m | head -2
