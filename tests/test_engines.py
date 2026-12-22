"""Unit tests for SwingTracker v2 Python engines (stdlib unittest — zero pytest needed)."""
import unittest
from datetime import datetime, timedelta, timezone
import math
import pandas as pd

from engine import backtest as BT
from engine import pipeline as PL
from engine import regime as RG
from engine import smc as SMC
from engine import structure as S
from engine import timemachine as TM


def make_bars(n: int = 260, start: float = 1000.0, drift: float = 1.5, swing_amp: float = 0.0) -> pd.DataFrame:
    t0 = datetime(2025, 1, 1, tzinfo=timezone.utc)
    rows = []
    px = start
    for i in range(n):
        sw = math.sin(i / 3.0) * swing_amp
        o = px + sw
        c = max(50.0, px + drift + sw)
        h = max(o, c) + 6.0 + (i % 3)
        l = min(o, c) - 5.0 - (i % 2)
        rows.append((t0 + timedelta(days=i), o, h, l, c, 100_000 + (i % 5) * 20_000))
        px = max(50.0, px + drift)
    df = pd.DataFrame(rows, columns=["dt", "open", "high", "low", "close", "volume"]).set_index("dt")
    return df


class TestSwingTrackerV2(unittest.TestCase):
    def test_indian_cost_model(self):
        cnc = S.indian_cost_frac("SWING", 100_000)
        mis = S.indian_cost_frac("INTRADAY", 100_000)
        self.assertGreater(cnc, 0.003)
        self.assertLess(mis, cnc)

    def test_regime_uptrend(self):
        nifty = make_bars(260, 22000, 18)
        r = RG.classify_market(nifty, None, 72.0)
        self.assertEqual(r["regime"], "TREND_UP")
        self.assertEqual(r["permissions"]["breakout"], "ENABLED")
        self.assertTrue(r["above_sma200"])

    def test_smc_structure_and_zones(self):
        df = make_bars(140, 1000, 0.8, swing_amp=30.0)
        out = SMC.read(df, 2, False)
        self.assertIsNotNone(out)
        self.assertGreater(len(out["markers"]), 0)

    def test_backtest_engine(self):
        df = make_bars(380, 500, 1.4, swing_amp=8.0)
        bt = BT.run_symbol("TEST", df, "rr2_20")
        self.assertGreater(bt["cost_pct"], 0.3)
        self.assertGreater(len(bt["strategies"]), 0)

    def test_timemachine_deterministic(self):
        df = make_bars(200, 1000, 0.8, swing_amp=12.0)
        a = TM.run(df, "TEST", "SWING", "LONG", 1150, 1120, 1210, replays=1000, seed=42)
        b = TM.run(df, "TEST", "SWING", "LONG", 1150, 1120, 1210, replays=1000, seed=42)
        self.assertEqual(a["target_pct"], b["target_pct"])
        self.assertEqual(a["avg_r"], b["avg_r"])
        self.assertAlmostEqual(a["be_pct"], 33.3, places=1)

    def test_pipeline_literal_yes_guard(self):
        res = PL.approve_order({
            "symbol": "TCS", "horizon": "SWING", "direction": "LONG",
            "entry": 4000, "stop": 3900, "target": 4200, "reply": "sure",
        })
        self.assertFalse(res["ok"])
        self.assertIn("literal 'yes'", res["error"])

    def test_journal_intelligence(self):
        intel = PL.intelligence([
            {"status": "CLOSED", "strategy": "20-Day Breakout", "hour_ist": 10, "pnl_inr": 1800, "r_mult": 1.8},
            {"status": "CLOSED", "strategy": "ORB Chase", "hour_ist": 12, "pnl_inr": -700, "r_mult": -1.5},
        ])
        self.assertEqual(intel["closed"], 2)
        self.assertEqual(intel["win_pct"], 50)
        self.assertGreater(len(intel["mistakes"]), 0)


if __name__ == "__main__":
    unittest.main()
