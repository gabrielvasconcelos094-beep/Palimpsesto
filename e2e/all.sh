#!/usr/bin/env bash
# Todas as suítes de interface, 4 por vez (servidor na porta 5179). Saída de cada uma em $OUT.
cd "$(dirname "$0")/.." || exit 1
OUT=${OUT:-$(mktemp -d)}
export OUT
ls e2e/*.mjs | grep -v style-snapshot | xargs -P "${JOBS:-4}" -I{} bash -c 'n=$(basename {} .mjs); if timeout 240 node {} >"$OUT/$n.log" 2>&1; then echo "ok    $n"; else echo "FALHA $n ($OUT/$n.log)"; touch "$OUT/failed"; fi'
[ ! -e "$OUT/failed" ]
