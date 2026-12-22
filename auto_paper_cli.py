"""Headless daily auto-paper runner for the single unified 11-skill method.
Usage: python auto_paper_cli.py            # sync live signals + mark-to-market
       python auto_paper_cli.py --wf 60    # also run 60-day walk-forward proof"""
import sys
from app import _load_context, _sync_unified
from engine import auto_paper as AP


def main():
    print("SwingTracker Unified 11-Skill Auto-Paper Sync (Long & Short)...")
    res = _sync_unified(fresh=True)
    st = res["synced"]
    print(f"  +{st['added']} new, {st['resolved']} resolved (total ledger={st['total']})")
    ov = res["validation"]["forward_overall"]
    print(f"\nFORWARD PAPER GRADE: {ov['grade']} — {ov['verdict_msg']}")
    print(f"  Closed: {ov['closed']} | Open: {ov['open']} | Win%: {ov['win_pct']}% | PF: {ov['pf']} | ExpR: {ov['expectancy_r']:+.2f}R | Net: ₹{ov['net_pnl']:,.0f}")

    if "--wf" in sys.argv:
        idx = sys.argv.index("--wf")
        days = int(sys.argv[idx + 1]) if idx + 1 < len(sys.argv) else 60
        ctx = _load_context(False)
        wf = AP.run_walk_forward(ctx["stocks"], ctx["macro"], days=days)
        w = wf["overall"]
        print(f"\nWALK-FORWARD ({wf['from_date']} -> {wf['to_date']}): {w['grade']} — {w['verdict_msg']}")
        print(f"  Closed: {w['closed']} | Win%: {w['win_pct']}% | PF: {w['pf']} | ExpR: {w['expectancy_r']:+.2f}R | MaxDD: {w['max_dd_r']}R | Net: ₹{w['net_pnl']:,.0f}")
        print(f"\nReport saved to: {AP.REPORT_MD}")


if __name__ == "__main__":
    main()
