import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from engine import market as M, research as RS
sym = sys.argv[1] if len(sys.argv) > 1 else "HDFCBANK"
df, _ = M.fetch_bars(sym, "1d", "2y")
ndf, _ = M.fetch_bars("^NSEI", "1d", "2y")
print(json.dumps(RS.build_memo(sym, df, ndf, [], {}), indent=2, default=float))
