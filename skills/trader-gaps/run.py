import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from engine import market as M, quant_extras as QX
sym = sys.argv[1] if len(sys.argv) > 1 else "RELIANCE"
df, _ = M.fetch_bars(sym, "1d", "2y")
print(json.dumps(QX.gap_study(sym, df), indent=2))
