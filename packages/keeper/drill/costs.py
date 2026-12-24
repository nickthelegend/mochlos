#!/usr/bin/env python3
"""What each call of the drill cost, from deployments/trade-drill-txs.jsonl: the most of every kind."""
import json, sys
from collections import defaultdict
rows = defaultdict(list)
for l in open(sys.argv[1]):
    r = json.loads(l)
    rows[r["label"].replace(" (drill, made-up price)", "")].append(r)
print("| Call | Times | Instructions, most | Entries read / written | Bytes written | XLM, middle | XLM, most |\n|---|---|---|---|---|---|---|")
for k, v in rows.items():
    m = lambda f: max(x[f] for x in v)
    x = sorted(x["xlm"] for x in v)
    print(f"| {k} | {len(v)} | {m('instructions')/1e6:.1f} M | {m('read')} / {m('write')} | {m('writeBytes'):,} | {x[len(x)//2]:.4f} | {x[-1]:.4f} |")
