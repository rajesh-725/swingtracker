import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from engine import market as M, timemachine as TM
sym, e, s, t = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4])
d = sys.argv[5] if len(sys.argv) > 5 else "LONG"
h = sys.argv[6] if len(sys.argv) > 6 else "SWING"
df, _ = M.fetch_bars(sym, "5m" if h == "INTRADAY" else "1d", "60d" if h == "INTRADAY" else "2y")
out = TM.run(df, sym, h, d, e, s, t, replays=5000, seed=19)
out.pop("fan", None)
print(json.dumps(out, indent=2))
