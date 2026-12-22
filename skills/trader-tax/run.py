import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from app import _ltp_map
from engine import pipeline as PL, portfolio_tools as PT
tr = PL.load_trades()
print(json.dumps(PT.indian_tax_summary([t for t in tr if t["status"] == "CLOSED"], [t for t in tr if t["status"] == "OPEN"], _ltp_map()), indent=2))
