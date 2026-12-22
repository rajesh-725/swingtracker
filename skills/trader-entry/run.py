import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from engine import entry_exit as EE, market as M
sym = sys.argv[1] if len(sys.argv) > 1 else "RELIANCE"
setup = sys.argv[2] if len(sys.argv) > 2 else "orb"
lvl = float(sys.argv[3]) if len(sys.argv) > 3 else None
df, _ = M.fetch_bars(sym, "1d" if setup == "level" else "5m", "3mo" if setup == "level" else "10d")
print(json.dumps(EE.check_entry(df, sym, setup, lvl), indent=2))
