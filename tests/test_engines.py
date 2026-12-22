"""Unit tests for SwingTracker v2 Python engines (stdlib unittest — zero pytest needed)."""
import unittest
from datetime import datetime, timedelta, timezone
import math
import pandas as pd

from pathlib import Path
from engine import agents as AG
from engine import alerts as AL
from engine import auto_paper as AP
from engine import backtest as BT
from engine import entry_exit as EE
from engine import four_gate as FG
from engine import intraday_replay as IR
from engine import news as NW
from engine import pipeline as PL
from engine import portfolio_tools as PT
from engine import quant_extras as QX
from engine import regime as RG
from engine import screener as SCR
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

    def test_auto_paper_stop_first_and_gap_stop(self):
        sig = {
            "symbol": "TCS", "sector": "IT", "horizon": "SWING", "direction": "LONG",
            "strategy": "20-Day Breakout", "as_of": "2026-12-01", "entry": 100.0,
            "stop": 95.0, "t1": 107.5, "t2": 110.0, "score": 60,
        }
        # Bar hits BOTH stop (94) and target (112) => MUST exit at stop (conservative!)
        t1 = AP._init_paper_trade(sig)
        bars_both = pd.DataFrame(
            [(datetime(2026, 12, 2, tzinfo=timezone.utc), 100.0, 112.0, 94.0, 108.0, 10000)],
            columns=["dt", "open", "high", "low", "close", "volume"],
        ).set_index("dt")
        AP._mark_and_resolve(t1, bars_both)
        self.assertEqual(t1["status"], "CLOSED")
        self.assertEqual(t1["exit_reason"], "STOP_HIT")
        self.assertEqual(t1["exit_price"], 95.0)
        self.assertLess(t1["pnl_inr"], 0)

        # Bar gaps below stop (open=92) => MUST exit at 92, NOT idealized 95!
        t2 = AP._init_paper_trade(sig)
        bars_gap = pd.DataFrame(
            [(datetime(2026, 12, 2, tzinfo=timezone.utc), 92.0, 98.0, 91.0, 97.0, 10000)],
            columns=["dt", "open", "high", "low", "close", "volume"],
        ).set_index("dt")
        AP._mark_and_resolve(t2, bars_gap)
        self.assertEqual(t2["exit_reason"], "GAP_STOP")
        self.assertEqual(t2["exit_price"], 92.0)

        # Small sample must report ACCUMULATING (never fake VALIDATED!)
        st = AP.compute_stats([t1, t2])
        self.assertEqual(st["grade"], "ACCUMULATING")

    def test_all_11_skills_present_and_engines_work(self):
        skills_dir = Path(__file__).resolve().parent.parent / "skills"
        found = sorted(p.name for p in skills_dir.iterdir() if p.is_dir())
        self.assertEqual(len(found), 17)
        for s in found:
            self.assertTrue((skills_dir / s / "SKILL.md").exists(), s)
            self.assertTrue((skills_dir / s / "run.py").exists(), s)

        # Entry & Exit planner checks
        df = make_bars(80, 1000, 1.5, swing_amp=6.0)
        ec = EE.check_entry(df, "TEST", setup="level", level=float(df["close"].iloc[-1]) - 5)
        self.assertEqual(ec["status"], "triggered")
        ep = EE.plan_exit(1050.0, "LONG", "atr:1.5", "2R", df=df, horizon="SWING")
        self.assertLess(ep["stop"], 1050.0)
        self.assertGreater(ep["target"], 1050.0)
        self.assertIn("REGULATORY", NW._tag_headline("SEBI issues notice to broker"))
        self.assertIn("EARNINGS", NW._tag_headline("HDFC Bank Q3 net profit jumps 12%"))

        # New v4 skill engines (screener, rebalance, tax, gaps)
        sc = SCR.screen_universe({"TCS": df}, df, {"min_turnover_cr": 0})
        self.assertIn("matches", sc)
        reb = PT.rebalance_plan([{"symbol": "TCS", "qty": 10, "price": 1000}], [{"symbol": "TCS", "ltp": 1000, "weight_pct": 50}, {"symbol": "INFY", "ltp": 500, "weight_pct": 50}], {"TCS": 1000, "INFY": 500})
        self.assertEqual(len(reb["orders"]), 2)
        tax = PT.indian_tax_summary([{"horizon": "SWING", "date": "2026-01-01", "exit_date": "2026-06-01", "pnl_inr": 10000}], [], {})
        self.assertEqual(tax["stcg_est_tax"], 2000)
        gap = QX.gap_study("TEST", df, min_gap_pct=0.2)
        self.assertIn("up_gaps", gap)

    def test_intraday_replay_zero_lookahead_and_flat_by(self):
        # Build 2 realistic NSE 5m days (09:15 to 15:25 IST = 75 bars/day) with breakout on day 2
        rows = []
        for d_idx, day in enumerate([(2026, 12, 21), (2026, 12, 22)]):
            base = 1000.0 if d_idx == 0 else 1002.0
            for b in range(75):
                mins = 9 * 60 + 15 + b * 5
                hh, mm = divmod(mins, 60)
                dt_utc = datetime(day[0], day[1], day[2], hh, mm, tzinfo=timezone(timedelta(hours=5, minutes=30))).astimezone(timezone.utc)
                if d_idx == 0:
                    px = base + math.sin(b / 4.0) * 3.0
                    o, c = px, px + 0.4
                    h, l = max(o, c) + 1.0, min(o, c) - 1.0
                    vol = 20_000
                else:
                    # Clean OR range (bars 0..2), then breakout above ORH on bar 5 with volume surge
                    if b < 4:
                        o, c, h, l, vol = base, base + 0.5, base + 2.0, base - 2.0, 20_000
                    elif b == 5:
                        o, c, h, l, vol = base + 0.8, base + 4.5, base + 5.0, base + 0.5, 90_000
                    else:
                        drift = (b - 5) * 0.4
                        o, c, h, l, vol = base + 4.5 + drift, base + 4.9 + drift, base + 5.5 + drift, base + 4.0 + drift, 30_000
                rows.append((dt_utc, o, h, l, c, vol))
        df5 = pd.DataFrame(rows, columns=["dt", "open", "high", "low", "close", "volume"]).set_index("dt")
        rep = IR.replay_session({"RELIANCE": df5}, None, None, days=1, target_date="2026-12-22")
        self.assertEqual(rep["dates"], ["2026-12-22"])
        self.assertIn("summary", rep)
        self.assertGreater(rep["cost_pct"], 0.0)
        for t in rep["trades"]:
            # Entry MUST be strictly after signal bar and exit MUST be <= 15:15 IST
            self.assertGreater(t["entry_time"], t["signal_time"])
            self.assertLessEqual(t["exit_time"], "15:15")
            self.assertGreater(t["cost_inr"], 0)

    def test_multi_agent_caps_and_past_signals_tracker(self):
        df = make_bars(160, 1000.0, 1.5, swing_amp=8.0)
        # Synthesize 8 swing candidates across sectors and 8 intraday long + 8 short
        sectors = ["IT", "Banking", "Auto", "Pharma", "Metal", "FMCG", "Energy", "Infra"]
        mk = lambda sym, sec, hor, d, sc: {
            "id": f"{sym}|{hor}|test|2026-12-22", "symbol": sym, "name": sym, "sector": sec, "tier": "FNO",
            "horizon": hor, "direction": d, "strategy": "Pullback to 50 SMA" if hor == "SWING" else "ORB 15m Breakout",
            "kind": "TREND", "as_of": "2026-12-22", "ltp": 1150.0, "chg1d": 1.2,
            "entry": 1150.0, "stop": 1110.0 if hor == "SWING" else (1140.0 if d == "LONG" else 1160.0),
            "t1": 1210.0, "t2": 1230.0 if hor == "SWING" else (1170.0 if d == "LONG" else 1130.0),
            "t3": 1270.0, "risk_pct": 3.48 if hor == "SWING" else 0.87, "net_rr": 1.85,
            "cost_pct": 0.34 if hor == "SWING" else 0.142, "score": sc, "agree": 5, "vol_x": 1.6,
            "rs63": 12.0, "turnover_cr": 120.0, "atr_pct": 1.8, "wyckoff": "MARKUP",
            "trigger_note": "test", "warnings": [], "macro_tag": "SUPPORTS", "macro_note": "ok",
        }
        sw_cands = [mk(f"SW{i}", sectors[i % len(sectors)], "SWING", "LONG", 70 - i) for i in range(8)]
        il_cands = [mk(f"IL{i}", sectors[i % len(sectors)], "INTRADAY", "LONG", 70 - i) for i in range(8)]
        is_cands = [mk(f"IS{i}", sectors[i % len(sectors)], "INTRADAY", "SHORT", 70 - i) for i in range(8)]
        dfs = {x["symbol"]: df for x in (sw_cands + il_cands + is_cands)}
        reg = {"regime": "TREND_UP", "nifty_chg1d": 0.5}
        out = AG.curate_desk(sw_cands, il_cands, is_cands, dfs, dfs, reg, fetch_live_catalysts=False)
        # Strict caps MUST hold!
        self.assertLessEqual(len(out["swing_top5"]), 5)
        self.assertLessEqual(len(out["intraday_longs"]), 5)
        self.assertLessEqual(len(out["intraday_shorts"]), 5)
        self.assertGreater(len(out["swing_top5"]), 0)
        for pick in out["swing_top5"]:
            self.assertEqual(len(pick["agents"]), 5)
            self.assertIn(pick["grade"], ("A+", "A", "B", "C"))
        # Sector cap check: max 2 per sector in Swing Top 5
        from collections import Counter
        sec_counts = Counter(x["sector"] for x in out["swing_top5"])
        self.assertTrue(all(v <= 2 for v in sec_counts.values()))

    def test_distribution_cash_gate_and_four_gate_engine(self):
        # Declining Nifty below EMA20 & EMA50 with weak breadth MUST trigger stand_aside_longs
        up = make_bars(180, 22000, 12)
        dn_rows = []
        px = float(up["close"].iloc[-1])
        t0 = up.index[-1]
        for i in range(1, 25):
            px -= 18.0
            dn_rows.append((t0 + timedelta(days=i), px + 8, px + 14, px - 12, px, 150_000))
        nifty_dist = pd.concat([up, pd.DataFrame(dn_rows, columns=["dt", "open", "high", "low", "close", "volume"]).set_index("dt")])
        r = RG.classify_market(nifty_dist, None, 32.0)
        self.assertIn(r["regime"], ("DISTRIBUTION", "TREND_DOWN"))
        self.assertTrue(r["stand_aside_longs"])

        # 4-Gate No-FP & Scalp stock engine runs cleanly on Swing (1d) and Intraday (5m)
        df_sw = make_bars(140, 1000.0, 2.0, swing_amp=10.0)
        fg_sw = FG.scan_universe({"TCS": df_sw}, {}, horizon="SWING", sector_rs_map={"IT": 3.0}, reg=r)
        self.assertEqual(fg_sw["horizon"], "SWING")
        self.assertEqual(fg_sw["scanned"], 1)
        self.assertLessEqual(len(fg_sw["longs"]), 5)
        self.assertLessEqual(len(fg_sw["shorts"]), 5)


if __name__ == "__main__":
    unittest.main()
