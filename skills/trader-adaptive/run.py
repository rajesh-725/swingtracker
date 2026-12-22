import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from app import _load_context
from engine import quant_extras as QX
ctx = _load_context(False)
print(json.dumps(QX.adaptive_rotation(ctx["stocks"], sample_limit=25), indent=2))
