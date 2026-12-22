import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from engine import entry_exit as EE, market as M
sym, entry = sys.argv[1], float(sys.argv[2])
direction = sys.argv[3] if len(sys.argv) > 3 else "LONG"
srule = sys.argv[4] if len(sys.argv) > 4 else "atr:1.5"
trule = sys.argv[5] if len(sys.argv) > 5 else "2R"
hor = sys.argv[6] if len(sys.argv) > 6 else "SWING"
df, _ = M.fetch_bars(sym, "5m" if hor == "INTRADAY" else "1d", "15d" if hor == "INTRADAY" else "1y")
print(json.dumps(EE.plan_exit(entry, direction, srule, trule, df=df, horizon=hor), indent=2))
