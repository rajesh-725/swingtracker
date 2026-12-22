import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from app import _load_context
from engine import portfolio_tools as PT
ctx = _load_context(False)
print(json.dumps(PT.fii_dii_and_basket(ctx["stocks"], ctx["macro"].get("nifty")), indent=2))
