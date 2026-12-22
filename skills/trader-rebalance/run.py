import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from app import _load_context, _ltp_map
from engine import pipeline as PL, portfolio_tools as PT
ctx = _load_context(False)
basket = PT.fii_dii_and_basket(ctx["stocks"], ctx["macro"].get("nifty"))["basket"]
holdings = [{"symbol": t["symbol"], "qty": t["qty"], "price": t["entry"]} for t in PL.load_trades() if t["status"] == "OPEN"]
print(json.dumps(PT.rebalance_plan(holdings, basket, _ltp_map()), indent=2))
