import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from engine import news as NW
sym = sys.argv[1] if len(sys.argv) > 1 else "RELIANCE"
print(json.dumps(NW.fetch_symbol_news(sym, fresh=True), indent=2))
