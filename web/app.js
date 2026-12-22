/* SwingTracker v2 — Vanilla JS UI (market-lab visuals + TradingView lightweight-charts + day-trader-skill pipeline) */
(() => {
  const S = {
    tab: "smart",
    fgHor: "INTRADAY",
    horizon: "today",
    pickMode: "swing",
    pastDate: "ALL",
    pastHorizon: "ALL",
    scan: null,
    skills: [],
    universe: [],
    corr: null,
    tvChart: null,
    activeSymbol: "BANKBARODA",
    btSym: "BANKBARODA",
    btExit: "rr2_20",
    labStrat: "Pullback to 20 EMA",
    labExit: "rr3_40",
    tmSeed: null,
  };

  const $ = (id) => document.getElementById(id);
  const fmt = (v, d = 1) => (v == null || !isFinite(v) ? "—" : Number(v).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const fmtInr = (v, d = 0) => (v == null || !isFinite(v) ? "—" : `₹${fmt(v, d)}`);
  const pct = (v, d = 2) => (v == null || !isFinite(v) ? "—" : `${v >= 0 ? "+" : ""}${Number(v).toFixed(d)}%`);
  const cls = (v) => ((v || 0) >= 0 ? "up" : "down");

  function toast(msg, tone = "ok") {
    const el = $("toast");
    el.textContent = msg;
    el.className = `toast ${tone}`;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (el.hidden = true), 3800);
  }

  async function apiGet(url) {
    const r = await fetch(url);
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.statusText);
    return d;
  }
  async function apiPost(url, body) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.statusText);
    return d;
  }

  // IST Clock
  function tickClock() {
    const n = new Date(Date.now() + 19800 * 1000);
    const t = `${String(n.getUTCHours()).padStart(2, "0")}:${String(n.getUTCMinutes()).padStart(2, "0")}:${String(n.getUTCSeconds()).padStart(2, "0")} IST`;
    const m = n.getUTCHours() * 60 + n.getUTCMinutes(), day = n.getUTCDay();
    const sess = day >= 1 && day <= 5 ? (m >= 555 && m < 570 ? "OPEN AUCTION" : m >= 570 && m < 675 ? "MORNING DRIVE" : m >= 675 && m < 810 ? "MIDDAY CHOP" : m >= 810 && m < 930 ? "POWER HOUR" : "CLOSED") : "CLOSED";
    $("clockLine").textContent = `${t} · ${sess}${S.scan ? ` · ${S.scan.status} (${S.scan.scanned})` : ""}`;
  }
  setInterval(tickClock, 1000);
  tickClock();

  // Theme toggle (dark default like market-lab)
  if (localStorage.getItem("st-theme") === "light") document.documentElement.classList.remove("dark");
  const syncThemeBtn = () => { $("themeBtn").textContent = document.documentElement.classList.contains("dark") ? "Light" : "Dark"; };
  syncThemeBtn();
  $("themeBtn").onclick = () => {
    document.documentElement.classList.toggle("dark");
    localStorage.setItem("st-theme", document.documentElement.classList.contains("dark") ? "dark" : "light");
    syncThemeBtn();
    if (S.scan) drawSmartMoney();
  };

  // Navigation
  function showTab(tab) {
    S.tab = tab;
    document.querySelectorAll("#mainNav button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    document.querySelectorAll(".tab-view").forEach((el) => (el.hidden = el.id !== `tab-${tab}`));
    if (tab === "smart" && S.scan) renderSmart();
    if (tab === "fg") renderFourGate();
    if (tab === "sector" && S.scan) renderSector();
    if (tab === "lab") renderLab();
    if (tab === "desk") renderDesk();
    if (tab === "validate") renderValidation();
    if (tab === "journal") renderJournal();
  }
  document.querySelectorAll("#mainNav button").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));

  $("refreshBtn").onclick = () => loadScan(true);

  // Search
  const gSearch = $("globalSearch"), sDrop = $("searchDrop");
  gSearch.oninput = () => {
    const q = gSearch.value.trim().toLowerCase();
    if (!q) { sDrop.style.display = "none"; return; }
    const hits = S.universe.filter((u) => u.symbol.toLowerCase().includes(q) || u.name.toLowerCase().includes(q)).slice(0, 10);
    sDrop.innerHTML = hits.map((h) => `<div data-sym="${h.symbol}"><span><b>${h.symbol}</b> <small class="muted">${h.name.slice(0, 22)}</small></span><span class="muted">${h.sector}</span></div>`).join("");
    sDrop.style.display = hits.length ? "block" : "none";
    sDrop.querySelectorAll("div").forEach((d) => (d.onmousedown = () => { openStock(d.dataset.sym, "1d"); sDrop.style.display = "none"; gSearch.value = ""; }));
  };
  gSearch.onblur = () => setTimeout(() => (sDrop.style.display = "none"), 150);

  async function loadScan(fresh = false) {
    try {
      if (!S.scan) $("boot").hidden = false;
      S.scan = await apiGet(`/api/scan${fresh ? "?fresh=1" : ""}`);
      $("boot").hidden = true;
      tickClock();
      showTab(S.tab);
    } catch (e) {
      $("boot").innerHTML = `<div class="down"><b>Scan failed:</b> ${e.message}</div>`;
    }
  }

  // ===================== 1. SMART MONEY & TODAY'S PICKS =====================
  function signalCardHtml(sig) {
    const long = sig.direction === "LONG";
    const gr = sig.grade || "—";
    const grCls = gr === "A+" || gr === "A" ? "up" : gr === "B" ? "amber" : "down";
    const conv = sig.conviction != null ? sig.conviction : sig.score;
    const agents = sig.agents || [];
    const tm = sig.tm;
    return `
      <div class="sig-card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
          <div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <b class="sym-link" data-sym="${sig.symbol}" data-tf="${sig.horizon === "INTRADAY" ? "5m" : "1d"}" style="font-size:15px;cursor:pointer">${sig.symbol}</b>
              <span class="pill ${long ? "up" : "down"}">${sig.direction}</span>
              <span class="pill ${grCls}" title="6-Agent 17-Skill Committee Grade">${gr} · ${conv}/100</span>
              <span class="pill">${sig.sector}</span>
            </div>
            <div class="muted" style="font-size:11.5px;margin-top:2px">${sig.strategy} · ${sig.wyckoff || ""}</div>
          </div>
          <div style="text-align:right">
            <div class="mono" style="font-weight:700">${fmtInr(sig.ltp, 1)}</div>
            <div class="mono ${cls(sig.chg1d)}" style="font-size:11px;font-weight:600">${pct(sig.chg1d)}</div>
          </div>
        </div>
        <div class="sig-lvls">
          <div><span>Entry</span><b class="blue">${sig.entry.toFixed(1)}</b></div>
          <div><span>Stop</span><b class="down">${sig.stop.toFixed(1)}</b></div>
          <div><span>Target 2</span><b class="up">${sig.t2.toFixed(1)}</b></div>
          <div><span>Net R:R</span><b class="amber">${sig.net_rr.toFixed(2)}</b></div>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:11px;gap:6px;flex-wrap:wrap">
          <span class="mono"><b class="${(sig.agent_passes || 0) >= 4 ? "up" : "amber"}">${sig.agent_passes ?? sig.agree}/5</b> agents PASS${sig.sized_qty ? ` · <b>${sig.sized_qty} sh</b> (₹${fmt(sig.sized_risk_inr, 0)})` : ""}</span>
          <span class="mono muted">${tm ? `TM ${tm.target_pct}% vs BE ${tm.be_pct}% (${tm.avg_r >= 0 ? "+" : ""}${tm.avg_r}R)` : `Vol ${sig.vol_x}×`}</span>
        </div>
        <div class="muted" style="font-size:11px">${sig.trigger_note}</div>
        ${(sig.sector_phase || sig.upcoming_trend || sig.fundamentals) ? `
          <div style="display:flex;gap:5px;flex-wrap:wrap;font-size:10px;margin-top:2px" class="mono">
            ${sig.sector_phase && sig.sector_phase !== "NEUTRAL" ? `<span class="pill ${sig.sector_phase === "LEADING" ? "up" : sig.sector_phase === "LAGGING" ? "down" : "amber"}" style="padding:1px 6px">Sec: ${sig.sector_phase}</span>` : ""}
            ${sig.upcoming_trend && sig.upcoming_trend.trend_label !== "UNKNOWN" ? `<span class="pill blue" style="padding:1px 6px">Trend: ${sig.upcoming_trend.trend_label}</span>` : ""}
            ${sig.fundamentals?.pe ? `<span class="pill" style="padding:1px 6px">PE ${sig.fundamentals.pe}${sig.fundamentals.sector_pe ? `/${sig.fundamentals.sector_pe}` : ""}</span>` : ""}
            ${sig.fundamentals?.pat_yoy_pct != null ? `<span class="pill ${sig.fundamentals.pat_yoy_pct >= 0 ? "up" : "down"}" style="padding:1px 6px">PAT ${sig.fundamentals.pat_yoy_pct >= 0 ? "+" : ""}${sig.fundamentals.pat_yoy_pct}%</span>` : ""}
            ${sig.fundamentals?.margin_pct != null ? `<span class="pill" style="padding:1px 6px">Mrg ${sig.fundamentals.margin_pct}%</span>` : ""}
          </div>` : ""}
        ${(sig.risk_flags && sig.risk_flags.length) ? `<div style="font-size:10.5px;color:var(--down)">⚠ ${sig.risk_flags[0]}</div>` : ""}
        ${agents.length ? `
          <details style="margin-top:2px;font-size:10.5px">
            <summary class="muted" style="cursor:pointer;user-select:none">6-Agent Committee Votes (${sig.risk_verdict || "PASS"}${sig.risk_sha ? ` · SHA ${sig.risk_sha}` : ""})</summary>
            <div style="display:flex;flex-direction:column;gap:3px;margin-top:5px;padding:6px;background:var(--canvas);border-radius:6px">
              ${agents.map((a) => `<div style="display:grid;grid-template-columns:108px 34px 50px 1fr;gap:5px;align-items:center"><b>${a.name}</b><span class="mono">${a.score}</span><span class="pill ${a.verdict === "PASS" ? "up" : a.verdict === "CAUTION" ? "amber" : "down"}" style="padding:1px 5px;font-size:9px;text-align:center">${a.verdict}</span><span class="muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${a.note}">${a.note}</span></div>`).join("")}
            </div>
          </details>` : ""}
        <div class="sig-btns">
          <button class="btn-ghost" data-act="chart" data-sym="${sig.symbol}" data-tf="${sig.horizon === "INTRADAY" ? "5m" : "1d"}">Chart &amp; Memo</button>
          <button class="btn-ghost" data-act="tm" data-id="${encodeURIComponent(sig.id)}">Time Machine</button>
          <button class="btn-up" data-act="paper" data-id="${encodeURIComponent(sig.id)}">Paper</button>
        </div>
      </div>`;
  }

  function bindSignalCards(root, allSigs) {
    root.querySelectorAll(".sym-link").forEach((el) => (el.onclick = () => openStock(el.dataset.sym, el.dataset.tf)));
    root.querySelectorAll("button[data-act='chart']").forEach((b) => (b.onclick = () => openStock(b.dataset.sym, b.dataset.tf)));
    root.querySelectorAll("button[data-act='tm']").forEach((b) => {
      b.onclick = () => {
        const sig = allSigs.find((x) => encodeURIComponent(x.id) === b.dataset.id);
        if (sig) { S.tmSeed = sig; S.btSym = sig.symbol; showTab("lab"); }
      };
    });
    root.querySelectorAll("button[data-act='paper']").forEach((b) => {
      b.onclick = () => {
        const sig = allSigs.find((x) => encodeURIComponent(x.id) === b.dataset.id);
        if (sig) openTicketModal(sig);
      };
    });
  }

  function drawSmartMoney() {
    const cv = $("smCanvas");
    if (!cv || !S.scan) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth || 700, h = cv.clientHeight || 290;
    cv.width = w * dpr; cv.height = h * dpr;
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dark = document.documentElement.classList.contains("dark");
    ctx.fillStyle = dark ? "#020408" : "#f8fafc";
    ctx.fillRect(0, 0, w, h);

    const midY = h / 2;
    ctx.strokeStyle = dark ? "rgba(59,130,246,0.45)" : "rgba(37,99,235,0.45)";
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, midY); ctx.lineTo(w, midY); ctx.stroke();

    const movers = S.scan.movers || [];
    const maxAbs = Math.max(2.5, ...movers.map((m) => Math.abs(m.chg1d)));
    movers.forEach((m, i) => {
      const yEnd = midY - (m.chg1d / maxAbs) * (h * 0.42);
      const yMid = midY - (m.chg_open / maxAbs) * (h * 0.25);
      const isUp = m.chg1d >= 0;
      ctx.strokeStyle = isUp ? "rgba(34,197,94,0.28)" : "rgba(244,63,94,0.28)";
      ctx.lineWidth = Math.abs(m.chg1d) > 2.0 ? 1.8 : 0.9;
      ctx.beginPath();
      ctx.moveTo(14, midY);
      ctx.bezierCurveTo(w * 0.35, midY, w * 0.55, yMid, w - 18, yEnd);
      ctx.stroke();
      ctx.fillStyle = isUp ? "#22c55e" : "#f43f5e";
      ctx.beginPath();
      ctx.arc(w - 18, yEnd, Math.abs(m.chg1d) > 2.0 ? 3.2 : 1.7, 0, Math.PI * 2);
      ctx.fill();
      if (i < 5 || i >= movers.length - 5) {
        ctx.font = "600 9.5px 'JetBrains Mono', monospace";
        ctx.fillStyle = dark ? "#cbd5e1" : "#1e293b";
        ctx.fillText(m.symbol, w - 90, yEnd + 3);
      }
    });
    ctx.font = "700 10px 'JetBrains Mono', monospace";
    ctx.fillStyle = "#3b82f6";
    ctx.fillText("OPEN / PREV CLOSE 0%", 14, midY - 6);
  }

  async function loadPastSignalsPanel(containerId) {
    const box = $(containerId);
    if (!box) return;
    try {
      const ps = await apiGet(`/api/past-signals?date=${encodeURIComponent(S.pastDate)}&horizon=${encodeURIComponent(S.pastHorizon)}`);
      const sm = ps.summary;
      box.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <select id="${containerId}-date" style="background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:7px;padding:5px 8px" class="mono">
              <option value="ALL" ${S.pastDate === "ALL" ? "selected" : ""}>All Dates (${ps.available_dates.length})</option>
              ${ps.available_dates.map((d) => `<option value="${d}" ${S.pastDate === d ? "selected" : ""}>${d}</option>`).join("")}
            </select>
            <select id="${containerId}-hor" style="background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:7px;padding:5px 8px">
              <option value="ALL" ${S.pastHorizon === "ALL" ? "selected" : ""}>All Horizons</option>
              <option value="SWING" ${S.pastHorizon === "SWING" ? "selected" : ""}>Swing (Top 5/day)</option>
              <option value="INTRADAY" ${S.pastHorizon === "INTRADAY" ? "selected" : ""}>Intraday (5L/5S)</option>
            </select>
            <span class="mono muted" style="font-size:11px">₹1,00,000/signal · Net of Indian CNC/MIS costs</span>
          </div>
          <button class="btn-ghost" id="${containerId}-bf">Backfill Past 5 Days (Real Replay)</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-bottom:10px" class="mono">
          <div class="card" style="padding:8px"><small class="muted">Signals</small><br><b>${sm.signals}</b> <small class="muted">(${sm.open} open)</small></div>
          <div class="card" style="padding:8px"><small class="muted">Target / Stop</small><br><b class="up">${sm.target_hit}</b> / <b class="down">${sm.stopped}</b></div>
          <div class="card" style="padding:8px"><small class="muted">Win Rate</small><br><b>${sm.win_pct}%</b></div>
          <div class="card" style="padding:8px"><small class="muted">Avg Return</small><br><b class="${cls(sm.avg_net_pct)}">${pct(sm.avg_net_pct)}</b></div>
          <div class="card" style="padding:8px"><small class="muted">Total Net P&amp;L</small><br><b class="${cls(sm.net_pnl)}">${fmtInr(sm.net_pnl)}</b></div>
        </div>
        ${ps.by_date.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
          ${ps.by_date.slice(0, 10).map((b) => `<button class="pill ${S.pastDate === b.date ? "blue" : b.net_pnl >= 0 ? "up" : "down"}" style="cursor:pointer;border:1px solid var(--line)" data-pdate="${b.date}">${b.date} · ${b.count} sigs · ${fmtInr(b.net_pnl)}</button>`).join("")}
        </div>` : ""}
        <div class="tw"><table class="tbl">
          <thead><tr><th>Signal Date</th><th>Symbol</th><th>Hor</th><th>Dir</th><th>Grade</th><th>Strategy</th><th>Signal ₹</th><th>Stop / T2</th><th>Current ₹</th><th>Exit / Status</th><th>Net %</th><th>P&amp;L (₹)</th><th>R</th><th>Source</th></tr></thead>
          <tbody>
            ${ps.signals.map((t) => {
              const livePx = t.latest_ltp ?? t.current_price;
              const srcLbl = t.mode === "BACKFILL_REPLAY" ? "REPLAY" : "LIVE";
              const stLbl = t.status === "OPEN" ? "OPEN" : `${t.exit_reason} @ ${t.exit_price}`;
              return `<tr>
                <td class="mono">${t.signal_date.slice(0, 10)}</td>
                <td><b class="sym-link" data-sym="${t.symbol}" data-tf="${t.horizon === "INTRADAY" ? "5m" : "1d"}" style="cursor:pointer">${t.symbol}</b></td>
                <td>${t.horizon.slice(0, 3)}</td>
                <td><span class="pill ${t.direction === "LONG" ? "up" : "down"}">${t.direction}</span></td>
                <td><span class="pill ${(t.grade === "A+" || t.grade === "A") ? "up" : "amber"}">${t.grade || "—"}</span></td>
                <td style="font-family:Inter">${t.strategy}</td>
                <td class="mono">${fmtInr(t.entry, 1)}</td>
                <td class="mono muted">${t.stop} / ${t.target}</td>
                <td class="mono"><b>${fmtInr(livePx, 1)}</b></td>
                <td class="muted" style="font-size:10.5px">${stLbl}</td>
                <td class="mono ${cls(t.net_pct)}"><b>${pct(t.net_pct)}</b></td>
                <td class="mono ${cls(t.pnl_inr)}"><b>${fmtInr(t.pnl_inr)}</b></td>
                <td class="mono ${cls(t.r_mult)}">${t.r_mult >= 0 ? "+" : ""}${t.r_mult}R</td>
                <td><span class="pill ${srcLbl === "LIVE" ? "blue" : ""}" style="font-size:9px">${srcLbl}</span></td>
              </tr>`;
            }).join("") || `<tr><td colspan="14" class="muted" style="text-align:center;padding:16px">No past signals saved yet. Click <b>Backfill Past 5 Days (Real Replay)</b> to populate e.g. 16–22 Dec 2026 honestly with zero lookahead.</td></tr>`}
          </tbody>
        </table></div>`;
      $(`${containerId}-date`).onchange = (e) => { S.pastDate = e.target.value; loadPastSignalsPanel(containerId); };
      $(`${containerId}-hor`).onchange = (e) => { S.pastHorizon = e.target.value; loadPastSignalsPanel(containerId); };
      box.querySelectorAll("[data-pdate]").forEach((b) => (b.onclick = () => { S.pastDate = S.pastDate === b.dataset.pdate ? "ALL" : b.dataset.pdate; loadPastSignalsPanel(containerId); }));
      box.querySelectorAll(".sym-link").forEach((x) => (x.onclick = () => openStock(x.dataset.sym, x.dataset.tf)));
      $(`${containerId}-bf`).onclick = async (e) => {
        e.target.disabled = true; e.target.textContent = "Replaying past 5 days...";
        try {
          const r = await apiPost("/api/past-signals/backfill", { days: 5 });
          toast(`Backfilled ${r.added} past Top-5 swing signals (${r.dates.join(", ")})`, "ok");
          loadPastSignalsPanel(containerId);
        } catch (err) { toast(err.message, "err"); e.target.disabled = false; e.target.textContent = "Backfill Past 5 Days (Real Replay)"; }
      };
    } catch (err) {
      box.innerHTML = `<div class="down">Past signals unavailable: ${err.message}</div>`;
    }
  }

  function renderSmart() {
    const s = S.scan, r = s.regime;
    const dm = s.desk_meta || {};
    const swTop5 = s.swing_top5 || [...s.swing_longs, ...s.swing_shorts].slice(0, 5);
    const iLongs = s.intraday_longs || s.intraday.filter((x) => x.direction === "LONG").slice(0, 5);
    const iShorts = s.intraday_shorts || s.intraday.filter((x) => x.direction === "SHORT").slice(0, 5);
    const permPill = (k, v) => `<span class="pill ${v === "ENABLED" ? "up" : v === "BLOCKED" ? "down" : "amber"}">${k}: ${v}</span>`;
    const allSigs = [...swTop5, ...iLongs, ...iShorts];
    const topMovers = [...s.movers.slice(0, 6), ...s.movers.slice(-6).reverse()];

    const el = $("tab-smart");
    el.innerHTML = `
      <div class="card" style="margin-bottom:12px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span class="h" style="margin-right:4px">6-AGENT · 17-SKILL COMMITTEE</span>
          ${["Macro & Flow", "Quant & Edge", "Catalyst & Deals", "Execution & TM", "Risk & Alerts", "CIO Select"].map((l) => `<span class="pill blue">${l}</span>`).join("")}
        </div>
        <div class="mono muted" style="font-size:11px">
          FII/DII: <b class="${dm.fii_dii_bias === "BULLISH" ? "up" : dm.fii_dii_bias === "BEARISH" ? "down" : ""}">${dm.fii_dii_bias || "NEUTRAL"}</b>
          · Filtered out <b>${dm.rejected_total || 0}</b> weak/random calls
        </div>
      </div>

      <div class="regime-bar">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="pill ${r.regime === "TREND_UP" ? "up" : (r.regime === "TREND_DOWN" || r.regime === "DISTRIBUTION") ? "down" : "amber"}">REGIME: ${r.regime} (${r.confidence_pct}%)</span>
            ${r.stand_aside_longs ? `<span class="pill down">CASH GATE: LONGS PAUSED</span>` : ""}
            <span class="mono muted" style="font-size:11px">As of ${s.as_of} · ${s.scanned} NSE stocks · ${s.suppressed} low-quality filtered</span>
          </div>
          <div style="margin-top:5px;font-size:12.5px">${r.guidance}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
            ${permPill("Breakouts", r.permissions.breakout)}
            ${permPill("Pullbacks", r.permissions.pullback)}
            ${permPill("Mean-Rev", r.permissions.mean_rev)}
            ${permPill("Intraday ORB", r.permissions.orb)}
          </div>
        </div>
        <div style="display:flex;gap:14px;flex-wrap:wrap" class="mono">
          <div><div class="h">Nifty 50</div><b style="font-size:16px">${fmt(r.nifty_close, 1)}</b> <span class="${cls(r.nifty_chg1d)}">${pct(r.nifty_chg1d)}</span></div>
          <div><div class="h">India VIX</div><b style="font-size:16px">${r.india_vix ?? "—"}</b> <span class="muted">${r.vix_chg5d != null ? `5d ${pct(r.vix_chg5d, 1)}` : ""}</span></div>
          <div><div class="h">ER10</div><b style="font-size:16px;color:var(--blue)">${r.er10}</b></div>
          <div><div class="h">Breadth</div><b style="font-size:16px" class="${r.breadth_adv_pct >= 50 ? "up" : "down"}">${r.breadth_adv_pct}%</b></div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin:14px 0 10px">
        <div class="seg" id="pickModeSeg" style="padding:4px">
          <button data-pm="swing" class="${S.pickMode === "swing" ? "on" : ""}" style="padding:8px 16px;font-size:13px"><b>Swing Trade</b> · Top 5 Best (${swTop5.length}/5)</button>
          <button data-pm="intraday" class="${S.pickMode === "intraday" ? "on" : ""}" style="padding:8px 16px;font-size:13px"><b>Intraday 5m</b> · 5 Long (${iLongs.length}/5) &amp; 5 Short (${iShorts.length}/5)</button>
        </div>
        <span class="muted" style="font-size:11.5px">Disciplined caps enforced — never pads with random or low-conviction setups.</span>
      </div>

      ${S.pickMode === "swing" ? `
        <div class="sec-head" style="margin-top:4px">
          <h2>TODAY'S <span>5 BEST SWING STOCKS</span> (${swTop5.length}/5)</h2>
          <span class="muted" style="font-size:12px">Sector-diversified (max 2/sector) · All 6 Agents &amp; 17 Skills · Stop-first Time Machine verified</span>
        </div>
        ${swTop5.length ? `<div class="sig-grid">${swTop5.map(signalCardHtml).join("")}</div>` : `<div class="card muted">No swing stocks cleared the 6-agent conviction bar under <b>${r.regime}</b> today. Standing aside protects capital.</div>`}
      ` : `
        <div class="sec-head" style="margin-top:4px">
          <h2>INTRADAY <span>TOP 5 LONG CALLS</span> (${iLongs.length}/5)</h2>
          <span class="muted" style="font-size:12px">Closed-bar ORB / VWAP / PDL Sweep · MIS cost-to-risk checked · Flat by 15:15 IST</span>
        </div>
        ${iLongs.length ? `<div class="sig-grid">${iLongs.map(signalCardHtml).join("")}</div>` : `<div class="card muted">No intraday LONG setups cleared the 6-agent quality &amp; cost gate right now.</div>`}

        <div class="sec-head">
          <h2>INTRADAY <span class="down">TOP 5 SHORT CALLS</span> (${iShorts.length}/5)</h2>
          <span class="muted" style="font-size:12px">Closed-bar Breakdown / VWAP Reject / PDH Sweep · MIS cost-to-risk checked · Flat by 15:15 IST</span>
        </div>
        ${iShorts.length ? `<div class="sig-grid">${iShorts.map(signalCardHtml).join("")}</div>` : `<div class="card muted">No intraday SHORT setups cleared the 6-agent quality &amp; cost gate right now.</div>`}
      `}

      <div class="sec-head" style="margin-top:20px">
        <h2>PAST SIGNALS &amp; <span class="blue">LIVE RESULTS TRACKER</span></h2>
        <span class="muted" style="font-size:12px">Every daily pick tracked: Signal Price · Current Price · Exit / Status · Net P&amp;L after costs</span>
      </div>
      <div class="card" id="pastSigSmart"><div class="muted">Loading past signals ledger...</div></div>

      <div class="sm-wrap" style="margin-top:18px">
        <div class="sm-top">
          <div>
            <span class="cond" style="font-size:22px;font-weight:800;letter-spacing:.5px">SMART MONEY <span class="blue">DISPLACEMENT FLOW</span></span>
            <span class="muted" style="margin-left:10px;font-size:11.5px">Every liquid Nifty / F&amp;O stock vs prior close · click any ticker for Chart &amp; IC Memo</span>
          </div>
          <div class="tally">
            <div><span class="h">Bullish</span><br><b class="up">${s.adv}</b></div>
            <div><span class="h">Bearish</span><br><b class="down">${s.dec}</b></div>
          </div>
        </div>
        <div class="sm-grid">
          <div class="sec-bars">
            ${s.sectors.slice(0, 12).map((sec) => {
              const w = Math.min(100, Math.abs(sec.chg1d) * 28);
              return `<div class="sec-bar-row" data-sec="${sec.name}">
                <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${sec.name}</span>
                <div class="b"><i style="width:${w}%;background:${sec.chg1d >= 0 ? "var(--up)" : "var(--down)"}"></i></div>
                <span class="mono ${cls(sec.chg1d)}" style="text-align:right;font-size:10.5px">${pct(sec.chg1d, 1)}</span>
              </div>`;
            }).join("")}
          </div>
          <canvas id="smCanvas"></canvas>
          <div class="mov-cards">
            ${topMovers.map((m) => `
              <div class="mov-card" data-sym="${m.symbol}">
                <div><b>${m.symbol}</b> <small class="muted">${m.sector}</small></div>
                <div class="mono ${cls(m.chg1d)}" style="font-weight:700">${pct(m.chg1d)}</div>
                <div class="muted" style="font-size:10px">${m.swept || `Vol ${m.vol_x}×`} · RS ${m.rs63 >= 0 ? "+" : ""}${m.rs63}%</div>
                <div class="mono muted" style="font-size:10px;text-align:right">${fmtInr(m.ltp, 1)}</div>
              </div>`).join("")}
          </div>
        </div>
      </div>
    `;
    drawSmartMoney();
    bindSignalCards(el, allSigs);
    el.querySelectorAll("#pickModeSeg button").forEach((b) => (b.onclick = () => { S.pickMode = b.dataset.pm; renderSmart(); }));
    el.querySelectorAll(".mov-card").forEach((c) => (c.onclick = () => openStock(c.dataset.sym, "1d")));
    el.querySelectorAll(".sec-bar-row").forEach((rEl) => (rEl.onclick = () => showTab("sector")));
    loadPastSignalsPanel("pastSigSmart");
  }

  // ===================== 1B. 4-GATE STRICT (NO-FP) & SCALPING STOCK LAB =====================
  async function renderFourGate() {
    const el = $("tab-fg");
    el.innerHTML = `<div class="boot"><div class="spin"></div>Scanning NSE stocks with FlowTrendSwip 4-Gate STRICT (No-FP) + Scalping + TradeFinder R-Factor + Fresh OB/FVG...</div>`;
    try {
      const fg = await apiGet(`/api/four-gate?horizon=${S.fgHor}`);
      const fgCard = (x) => {
        const up = x.direction === "LONG";
        const gPill = (lbl, ok) => `<span class="pill ${ok ? "up" : "down"}" style="padding:1px 5px;font-size:9px">${ok ? "✓" : "✗"} ${lbl}</span>`;
        const tf = x.horizon === "INTRADAY" ? "5m" : "1d";
        return `<div class="sig-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
            <div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                <b class="sym-link" data-sym="${x.symbol}" data-tf="${tf}" style="font-size:15px;cursor:pointer">${x.symbol}</b>
                <span class="pill ${up ? "up" : "down"}">${x.direction}</span>
                <span class="pill ${x.mode === "4GATE_STRICT" ? "blue" : "amber"}">${x.mode}</span>
                <span class="pill">${x.gates_passed}/4 GATES</span>
              </div>
              <div class="muted" style="font-size:11.5px;margin-top:2px">${x.setup} · ${x.sector}</div>
            </div>
            <div style="text-align:right" class="mono">
              <div style="font-weight:700">${fmtInr(x.ltp, 1)}</div>
              <div style="font-size:10.5px" class="amber">R-Fac ${x.r_factor}</div>
            </div>
          </div>
          <div class="sig-lvls">
            <div><span>Entry</span><b class="blue">${x.entry.toFixed(1)}</b></div>
            <div><span>Stop</span><b class="down">${x.stop.toFixed(1)}</b></div>
            <div><span>Target</span><b class="up">${x.target.toFixed(1)}</b></div>
            <div><span>Net R:R</span><b class="amber">${x.net_rr.toFixed(2)}</b></div>
          </div>
          <div style="display:flex;gap:4px;flex-wrap:wrap">${gPill("G1 Loc", x.gates.G1_Location)}${gPill("G2 Trig", x.gates.G2_Trigger)}${gPill("G3 Tape", x.gates.G3_Tape)}${gPill("G4 Risk", x.gates.G4_RiskCost)}</div>
          <div class="mono muted" style="font-size:10.5px">Tape ${x.tape_score >= 0 ? "+" : ""}${x.tape_score} · Δ ${x.delta_pct >= 0 ? "+" : ""}${x.delta_pct}% · Vol ${x.vol_ratio}× · Cost/R ${x.cost_to_r_pct}% · Fresh OB:${x.fresh_ob_count} FVG:${x.fresh_fvg_count}</div>
          <div class="muted" style="font-size:11px">${x.why} · <i>${x.hold_rule}</i></div>
          <div class="sig-btns">
            <button class="btn-ghost" data-fg-chart="${x.symbol}" data-tf="${tf}">Chart &amp; Memo</button>
            <button class="btn-up" data-fg-paper='${encodeURIComponent(JSON.stringify({ id: x.symbol, symbol: x.symbol, sector: x.sector, horizon: x.horizon, direction: x.direction, strategy: x.setup, entry: x.entry, stop: x.stop, t2: x.target, net_rr: x.net_rr }))}'>Paper</button>
          </div>
        </div>`;
      };

      el.innerHTML = `
        <div class="sec-head" style="margin-top:0">
          <div>
            <h2>FLOWTRENDSWIP <span>4-GATE STRICT (NO-FP)</span> + SCALPING</h2>
            <div class="muted" style="font-size:12px">Ported from <code>FlowTrendSwip_4Gate_Strict_Scalp.pine</code> to ATR-normalized NSE stocks · TradeFinder <b>R-Factor</b> + order-block.com <b>FRESH Unmitigated OB/FVG</b></div>
          </div>
          <div class="seg" id="fgSeg">
            <button data-fgh="INTRADAY" class="${S.fgHor === "INTRADAY" ? "on" : ""}">Intraday 5m (Scalp + 4-Gate)</button>
            <button data-fgh="SWING" class="${S.fgHor === "SWING" ? "on" : ""}">Swing 1d (4-Gate OB/FVG)</button>
          </div>
        </div>
        <div class="card" style="margin-bottom:12px;display:flex;gap:18px;flex-wrap:wrap;align-items:center" class="mono">
          <div><small class="muted">Scanned</small><br><b class="mono">${fg.scanned} stocks</b></div>
          <div><small class="muted">Passed No-FP</small><br><b class="mono up">${fg.total_passed}</b></div>
          <div><small class="muted">Strict 4/4 Gates</small><br><b class="mono blue">${fg.strict_4_of_4}</b></div>
          <div><small class="muted">Showing</small><br><b class="mono">${fg.longs.length}/5 Long · ${fg.shorts.length}/5 Short</b></div>
        </div>
        <div class="sec-head"><h2>TOP <span>4-GATE LONG</span> (${fg.longs.length}/5)</h2></div>
        ${fg.longs.length ? `<div class="sig-grid">${fg.longs.map(fgCard).join("")}</div>` : `<div class="card muted">No ${fg.horizon} stocks passed all 4 No-FP gates on the LONG side right now. Zero false positives forced.</div>`}
        <div class="sec-head"><h2>TOP <span class="down">4-GATE SHORT</span> (${fg.shorts.length}/5)</h2></div>
        ${fg.shorts.length ? `<div class="sig-grid">${fg.shorts.map(fgCard).join("")}</div>` : `<div class="card muted">No ${fg.horizon} stocks passed all 4 No-FP gates on the SHORT side right now.</div>`}
        ${fg.top_rfactor.length ? `
          <div class="sec-head"><h2>TRADEFINDER <span class="amber">R-FACTOR</span> SPIKE LEADERBOARD</h2></div>
          <div class="card"><div class="tw"><table class="tbl"><thead><tr><th>Symbol</th><th>Dir</th><th>Mode</th><th>Setup</th><th>R-Factor</th><th>Tape</th><th>Δ %</th><th>Vol×</th><th>Gates</th><th>Net R:R</th></tr></thead><tbody>
            ${fg.top_rfactor.map((r) => `<tr><td><b class="sym-link" data-sym="${r.symbol}" data-tf="${r.horizon === "INTRADAY" ? "5m" : "1d"}" style="cursor:pointer">${r.symbol}</b></td><td><span class="pill ${r.direction === "LONG" ? "up" : "down"}">${r.direction}</span></td><td>${r.mode}</td><td style="font-family:Inter">${r.setup}</td><td class="amber"><b>${r.r_factor}</b></td><td>${r.tape_score >= 0 ? "+" : ""}${r.tape_score}</td><td>${r.delta_pct >= 0 ? "+" : ""}${r.delta_pct}%</td><td>${r.vol_ratio}×</td><td>${r.gates_passed}/4</td><td>${r.net_rr}</td></tr>`).join("")}
          </tbody></table></div></div>` : ""}`;

      el.querySelectorAll("#fgSeg button").forEach((b) => (b.onclick = () => { S.fgHor = b.dataset.fgh; renderFourGate(); }));
      el.querySelectorAll(".sym-link").forEach((x) => (x.onclick = () => openStock(x.dataset.sym, x.dataset.tf)));
      el.querySelectorAll("[data-fg-chart]").forEach((b) => (b.onclick = () => openStock(b.dataset.fgChart, b.dataset.tf)));
      el.querySelectorAll("[data-fg-paper]").forEach((b) => (b.onclick = () => openTicketModal(JSON.parse(decodeURIComponent(b.dataset.fgPaper)))));
    } catch (e) {
      el.innerHTML = `<div class="card down">4-Gate scan failed: ${e.message}</div>`;
    }
  }

  // ===================== 2. SECTOR BUBBLE HORIZON & MACRO =====================
  async function renderSector() {
    const s = S.scan;
    const el = $("tab-sector");
    const hk = S.horizon === "today" ? "chg1d" : S.horizon === "w1" ? "chg1w" : S.horizon === "m1" ? "chg1m" : "chg3m";
    const nVal = s.nifty_perf[S.horizon === "today" ? "today" : S.horizon === "w1" ? "w1" : S.horizon === "m1" ? "m1" : "m3"] || 0;
    const W = 820, H = 420, padL = 58, padR = 24, padT = 36, padB = 34;
    const vals = s.sectors.map((x) => x[hk] - nVal);
    const maxA = Math.max(1.8, ...vals.map((v) => Math.abs(v))) * 1.18;
    const midY = padT + (H - padT - padB) / 2;
    const yOf = (diff) => midY - (diff / maxA) * ((H - padT - padB) / 2);
    const xStep = (W - padL - padR) / Math.max(1, s.sectors.length);

    const bubbles = s.sectors.map((sec, i) => {
      const diff = sec[hk] - nVal;
      const cx = padL + xStep * i + xStep / 2;
      const cy = yOf(diff);
      const rad = Math.max(18, Math.min(34, 15 + sec.count * 1.3));
      const up = diff >= 0;
      const run = diff >= 1.0;
      return `<g class="bub" data-sec="${sec.name}">
        ${run ? `<circle class="run" cx="${cx}" cy="${cy}" r="${rad + 4}" fill="none" stroke="#22c55e" stroke-width="1.5"/>` : ""}
        <circle cx="${cx}" cy="${cy}" r="${rad}" fill="${up ? "rgba(34,197,94,0.22)" : "rgba(244,63,94,0.22)"}" stroke="${up ? "#22c55e" : "#f43f5e"}" stroke-width="1.8"/>
        <text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="var(--ink)" font-size="10.5" font-weight="700">${sec.name.slice(0, 9)}</text>
        <text x="${cx}" y="${cy + 10}" text-anchor="middle" fill="${up ? "#22c55e" : "#f43f5e"}" font-size="10" font-family="JetBrains Mono">${diff >= 0 ? "+" : ""}${diff.toFixed(1)}%</text>
      </g>`;
    }).join("");

    const runY = yOf(1.0);
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px">
        <div>
          <h2 class="cond" style="margin:0;font-size:26px">SECTOR <span class="up">HORIZON MAP</span></h2>
          <div class="muted" style="font-size:12px">Above glowing NIFTY 50 line = beating the market · click any bubble to inspect top stocks</div>
        </div>
        <div class="seg" id="hzSeg">
          ${[["today", "Today"], ["w1", "1 Week"], ["m1", "1 Month"], ["m3", "3 Months"]].map(([k, l]) => `<button data-hz="${k}" class="${S.horizon === k ? "on" : ""}">${l}</button>`).join("")}
        </div>
      </div>
      <div class="horizon-grid">
        <div class="card">
          <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;background:var(--canvas);border-radius:10px">
            <line x1="${padL}" x2="${W - padR}" y1="${runY}" y2="${runY}" stroke="rgba(34,197,94,0.3)" stroke-dasharray="4 4"/>
            <text x="${padL + 6}" y="${runY - 5}" fill="#22c55e" font-size="10" font-weight="700">RUNNING ZONE (+1% ahead of Nifty)</text>
            <line x1="${padL}" x2="${W - padR}" y1="${midY}" y2="${midY}" stroke="#3b82f6" stroke-width="2"/>
            <rect x="6" y="${midY - 12}" width="50" height="24" rx="5" fill="#2563eb"/>
            <text x="31" y="${midY + 3}" text-anchor="middle" fill="#fff" font-size="9.5" font-weight="700">NIFTY ${pct(nVal, 1)}</text>
            ${bubbles}
          </svg>
        </div>
        <div class="card" id="secSide">
          <div class="h">All ${s.sectors.length} Sectors · Relative to Nifty</div>
          <div style="margin-top:8px;display:flex;flex-direction:column;gap:6px">
            ${s.sectors.map((sec, i) => `
              <div style="display:grid;grid-template-columns:18px 1fr 68px 54px;gap:6px;align-items:center;font-size:12px;cursor:pointer" data-sec="${sec.name}">
                <span class="muted mono">${i + 1}</span>
                <b>${sec.name}</b>
                <span class="mono muted" style="font-size:10px">Br ${sec.breadth}%</span>
                <span class="mono ${cls(sec[hk] - nVal)}" style="text-align:right;font-weight:700">${pct(sec[hk] - nVal, 1)}</span>
              </div>`).join("")}
          </div>
          <div id="secDetail" style="margin-top:14px;border-top:1px solid var(--line);padding-top:10px" class="muted">Click a sector bubble to see its leading stocks.</div>
        </div>
      </div>

      <div class="sec-head">
        <h2>MACRO CROSS-ASSET <span class="blue">CORRELATIONS (60D)</span></h2>
        <span class="muted" style="font-size:12px">DXY · USD/INR · Brent · Copper · Gold · S&amp;P 500 · US 10Y · India VIX</span>
      </div>
      <div class="card" id="corrBox"><div class="muted">Computing 60-day Pearson correlation matrix...</div></div>
    `;

    el.querySelectorAll("#hzSeg button").forEach((b) => (b.onclick = () => { S.horizon = b.dataset.hz; renderSector(); }));
    const showSec = (name) => {
      const sec = s.sectors.find((x) => x.name === name);
      if (!sec) return;
      $("secDetail").innerHTML = `<div class="h" style="margin-bottom:6px">${sec.name} Leaders</div>` +
        sec.leaders.map((l) => `<div style="display:flex;justify-content:space-between;padding:4px 0;cursor:pointer" data-sym="${l.symbol}"><b>${l.symbol}</b><span class="mono ${cls(l.chg1d)}">${pct(l.chg1d)} · RS ${l.rs63 >= 0 ? "+" : ""}${l.rs63}%</span></div>`).join("");
      $("secDetail").querySelectorAll("[data-sym]").forEach((d) => (d.onclick = () => openStock(d.dataset.sym, "1d")));
    };
    el.querySelectorAll(".bub, #secSide [data-sec]").forEach((b) => (b.onclick = () => showSec(b.dataset.sec)));

    if (!S.corr) S.corr = await apiGet("/api/correlations");
    const c = S.corr;
    const cBg = (v) => (v == null ? "" : v >= 0.55 ? "background:rgba(34,197,94,0.35)" : v >= 0.28 ? "background:rgba(34,197,94,0.16)" : v <= -0.55 ? "background:rgba(244,63,94,0.35)" : v <= -0.28 ? "background:rgba(244,63,94,0.16)" : "");
    $("corrBox").innerHTML = `
      <div class="tw"><table class="tbl">
        <thead><tr><th>Asset</th>${c.labels.map((l) => `<th>${l.slice(0, 7)}</th>`).join("")}</tr></thead>
        <tbody>${c.labels.map((rl, i) => `<tr><td><b>${rl}</b></td>${c.matrix[i].map((v) => `<td><div class="corr-cell" style="${cBg(v)}">${v == null ? "—" : v.toFixed(2)}</div></td>`).join("")}</tr>`).join("")}</tbody>
      </table></div>
      <div class="h" style="margin:14px 0 6px">Sector Macro Thesis Alignment</div>
      <div class="tw"><table class="tbl">
        <thead><tr><th>Sector</th><th>DXY</th><th>USD/INR</th><th>Brent</th><th>S&amp;P 500</th><th>VIX</th><th>Thesis</th><th>Driver</th></tr></thead>
        <tbody>${c.sectors.map((r) => `<tr><td><b>${r.sector}</b></td><td>${r.dxy ?? "—"}</td><td>${r.usdinr ?? "—"}</td><td>${r.brent ?? "—"}</td><td>${r.spx ?? "—"}</td><td>${r.vix ?? "—"}</td><td><span class="pill ${r.thesis === "SUPPORTS" ? "up" : r.thesis === "CONTRADICTS" ? "down" : ""}">${r.thesis}</span></td><td style="font-family:Inter;color:var(--muted)">${r.note}</td></tr>`).join("")}</tbody>
      </table></div>`;
  }

  // ===================== 3. SWING LAB & TIME MACHINE =====================
  async function renderLab() {
    const el = $("tab-lab");
    const sig = S.tmSeed;
    const ep = sig ? sig.entry : (S.scan?.swing_longs?.[0]?.entry || "");
    const sl = sig ? sig.stop : (S.scan?.swing_longs?.[0]?.stop || "");
    const tp = sig ? sig.t2 : (S.scan?.swing_longs?.[0]?.t2 || "");
    const sym = sig ? sig.symbol : S.btSym;

    el.innerHTML = `
      <div class="sec-head" style="margin-top:0">
        <h2>SWING <span>LAB</span> · PORTFOLIO EQUITY CURVE</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <select id="labStrat" style="background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:7px;padding:5px 8px">
            ${["Pullback to 20 EMA", "20-Day Breakout", "55-Day Turtle", "VCP Tightening Break", "RSI(2) Dip", "Supertrend Flip"].map((x) => `<option ${S.labStrat === x ? "selected" : ""}>${x}</option>`).join("")}
          </select>
          <select id="labExit" style="background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:7px;padding:5px 8px">
            ${[["rr3_40", "3R / 40d"], ["rr2_20", "2R / 20d"], ["ema20", "Close < EMA20"], ["trail3", "3× ATR Trail"]].map(([k, l]) => `<option value="${k}" ${S.labExit === k ? "selected" : ""}>${l}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="lab-grid">
        <div class="card">
          <div class="h">After full Indian CNC delivery costs (STT + Stamp + Exch + DP + GST + Slippage)</div>
          <div id="eqStats" style="margin:8px 0"></div>
          <canvas id="eqCanvas"></canvas>
          <div class="muted" style="font-size:11px;margin-top:6px">
            <b style="color:#3b82f6">— System</b> &nbsp; <b style="color:#94a3b8">— Equal-Weight Universe</b> &nbsp; <b style="color:#f59e0b">— Nifty 50</b> &nbsp; <b>▮ Grey bands = In cash (Nifty &lt; 200-DMA)</b>
          </div>
        </div>
        <div class="card">
          <div class="h">MONTE CARLO TIME MACHINE (day-trader-skill)</div>
          <div class="form-row" style="margin-top:8px">
            <div><label>Symbol</label><input id="tmSym" value="${sym}"/></div>
            <div><label>Horizon</label><select id="tmHor"><option value="SWING">SWING (1D)</option><option value="INTRADAY">INTRADAY (5m)</option></select></div>
            <div><label>Dir</label><select id="tmDir"><option value="LONG">LONG</option><option value="SHORT">SHORT</option></select></div>
            <div><label>Entry</label><input id="tmE" type="number" step="0.1" value="${ep}"/></div>
            <div><label>Stop</label><input id="tmS" type="number" step="0.1" value="${sl}"/></div>
            <div><label>Target</label><input id="tmT" type="number" step="0.1" value="${tp}"/></div>
          </div>
          <button class="btn-primary" id="tmRun" style="width:100%;margin-top:8px">Run 5,000 Stop-First Replays</button>
          <div id="tmOut" style="margin-top:10px" class="muted">Click Run to compute honest odds, break-even gap &amp; P5–P95 fan chart.</div>
        </div>
      </div>

      <div class="sec-head">
        <h2>SINGLE-STOCK BACKTEST <span class="blue" id="btLabel">${S.btSym}</span></h2>
        <div style="display:flex;gap:8px">
          <input id="btSymIn" value="${S.btSym}" style="width:130px;background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:7px;padding:5px 8px" class="mono"/>
          <button class="btn-ghost" id="btRun">Test Stock</button>
        </div>
      </div>
      <div class="card" id="btOut"><div class="muted">Running 13 swing strategies...</div></div>
    `;

    $("labStrat").onchange = (e) => { S.labStrat = e.target.value; loadEq(); };
    $("labExit").onchange = (e) => { S.labExit = e.target.value; loadEq(); };
    $("btRun").onclick = () => { S.btSym = $("btSymIn").value.toUpperCase(); $("btLabel").textContent = S.btSym; loadBt(); };
    $("tmRun").onclick = runTm;

    async function loadEq() {
      const d = await apiGet(`/api/swing-lab?strategy=${encodeURIComponent(S.labStrat)}&exit=${S.labExit}`);
      if (!d.dates.length) return;
      const st = d.stats;
      $("eqStats").innerHTML = `<table class="tbl"><thead><tr><th>Curve</th><th>CAGR</th><th>Max DD</th><th>Sharpe</th><th>Final (₹100)</th></tr></thead>
        <tbody>
          <tr><td><b style="color:#3b82f6">${d.strategy}</b></td><td class="${cls(st.system.cagr)}">${pct(st.system.cagr, 1)}</td><td class="down">${st.system.max_dd}%</td><td>${st.system.sharpe}</td><td>${st.system.final}</td></tr>
          <tr><td>Equal-Weight Universe</td><td>${pct(st.universe.cagr, 1)}</td><td>${st.universe.max_dd}%</td><td>${st.universe.sharpe}</td><td>${st.universe.final}</td></tr>
          <tr><td>Nifty 50</td><td>${pct(st.nifty.cagr, 1)}</td><td>${st.nifty.max_dd}%</td><td>${st.nifty.sharpe}</td><td>${st.nifty.final}</td></tr>
        </tbody></table>`;
      const cv = $("eqCanvas"), dpr = window.devicePixelRatio || 1;
      const w = cv.clientWidth || 680, h = cv.clientHeight || 260;
      cv.width = w * dpr; cv.height = h * dpr;
      const ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const dark = document.documentElement.classList.contains("dark");
      ctx.fillStyle = dark ? "#030508" : "#f8fafc"; ctx.fillRect(0, 0, w, h);
      const allV = [...d.system, ...d.universe, ...d.nifty];
      const mn = Math.min(...allV) * 0.96, mx = Math.max(...allV) * 1.04;
      const xOf = (i) => 12 + (i / Math.max(1, d.dates.length - 1)) * (w - 58);
      const yOf = (v) => 16 + ((mx - v) / Math.max(0.1, mx - mn)) * (h - 38);
      // Shaded CASH bands
      ctx.fillStyle = dark ? "rgba(148,163,184,0.12)" : "rgba(100,116,139,0.15)";
      d.cash.forEach((c, i) => { if (c) ctx.fillRect(xOf(i), 14, Math.max(1.5, (w - 58) / d.dates.length), h - 34); });
      const draw = (arr, col, lw) => {
        ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath();
        arr.forEach((v, i) => (i ? ctx.lineTo(xOf(i), yOf(v)) : ctx.moveTo(xOf(i), yOf(v))));
        ctx.stroke();
      };
      draw(d.universe, "#94a3b8", 1.3);
      draw(d.nifty, "#f59e0b", 1.5);
      draw(d.system, "#3b82f6", 2.3);
      ctx.fillStyle = "#64748b"; ctx.font = "10px 'JetBrains Mono', monospace";
      ctx.fillText(mx.toFixed(0), w - 42, 22); ctx.fillText(mn.toFixed(0), w - 42, h - 22);
      ctx.fillText(d.dates[0], 12, h - 6); ctx.fillText(d.dates[d.dates.length - 1], w - 115, h - 6);
    }
    async function loadBt() {
      const b = await apiGet(`/api/backtest/${encodeURIComponent(S.btSym)}?exit=${S.btExit}`);
      $("btOut").innerHTML = b.strategies.length ? `<div class="tw"><table class="tbl"><thead><tr><th>Strategy</th><th>Trades</th><th>Win %</th><th>Avg Net %</th><th>Expectancy</th><th>PF</th><th>Max DD</th><th>Avg Days</th></tr></thead><tbody>
        ${b.strategies.map((x) => `<tr><td><b>${x.strategy}</b></td><td>${x.trades}</td><td>${x.win_pct}%</td><td class="${cls(x.avg_net_pct)}">${pct(x.avg_net_pct)}</td><td class="${cls(x.expectancy_r)}"><b>${x.expectancy_r >= 0 ? "+" : ""}${x.expectancy_r}R</b></td><td>${x.pf ?? "∞"}</td><td class="down">${x.max_dd}%</td><td>${x.avg_days}d</td></tr>`).join("")}
      </tbody></table></div>` : `<div class="muted">Not enough history for ${S.btSym}.</div>`;
    }
    async function runTm() {
      try {
        $("tmOut").innerHTML = "Simulating 5,000 stop-first paths...";
        const t = await apiPost("/api/timemachine", { symbol: $("tmSym").value, horizon: $("tmHor").value, direction: $("tmDir").value, entry: $("tmE").value, stop: $("tmS").value, target: $("tmT").value, replays: 5000 });
        const W = 400, H = 165, pL = 44, pR = 10, pT = 10, pB = 18;
        const vals = [t.stop, t.target, t.entry, ...t.fan.flatMap((x) => [x.p05, x.p95])];
        const mn = Math.min(...vals) * 0.996, mx = Math.max(...vals) * 1.004;
        const xO = (s) => pL + (s / Math.max(1, t.steps)) * (W - pL - pR);
        const yO = (v) => pT + ((mx - v) / Math.max(0.01, mx - mn)) * (H - pT - pB);
        const area = (lo, hi) => `M ${t.fan.map((d) => `${xO(d.step)},${yO(d[hi])}`).join(" L ")} L ${[...t.fan].reverse().map((d) => `${xO(d.step)},${yO(d[lo])}`).join(" L ")} Z`;
        const med = t.fan.map((d, i) => `${i ? "L" : "M"} ${xO(d.step)},${yO(d.p50)}`).join(" ");
        $("tmOut").innerHTML = `
          <div style="padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:${t.tone === "POSITIVE" ? "var(--up-bg)" : t.tone === "NEGATIVE" ? "var(--down-bg)" : "var(--amber-bg)"}">
            <b style="font-size:13.5px">${t.verdict}</b>
            <div class="mono" style="font-size:11px;margin-top:2px">Target ${t.decided_pct}% vs Break-even ${t.be_pct}% (${t.edge_gap_pts >= 0 ? "+" : ""}${t.edge_gap_pts} pts) · Avg ${t.avg_r >= 0 ? "+" : ""}${t.avg_r}R</div>
          </div>
          <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;margin-top:8px;background:var(--canvas);border-radius:8px">
            <path d="${area("p05", "p95")}" fill="rgba(59,130,246,0.14)"/><path d="${area("p25", "p75")}" fill="rgba(59,130,246,0.24)"/>
            <path d="${med}" fill="none" stroke="#3b82f6" stroke-width="2"/>
            <line x1="${pL}" x2="${W - pR}" y1="${yO(t.target)}" y2="${yO(t.target)}" stroke="#22c55e" stroke-dasharray="4 3"/>
            <line x1="${pL}" x2="${W - pR}" y1="${yO(t.stop)}" y2="${yO(t.stop)}" stroke="#f43f5e" stroke-dasharray="4 3"/>
            <text x="4" y="${yO(t.target) + 3}" fill="#22c55e" font-size="9" font-family="monospace">T ${t.target}</text>
            <text x="4" y="${yO(t.stop) + 3}" fill="#f43f5e" font-size="9" font-family="monospace">SL ${t.stop}</text>
          </svg>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:6px;text-align:center" class="mono">
            <div class="card" style="padding:6px"><small class="muted">Target</small><br><b class="up">${t.target_pct}%</b></div>
            <div class="card" style="padding:6px"><small class="muted">Stop</small><br><b class="down">${t.stop_pct}%</b></div>
            <div class="card" style="padding:6px"><small class="muted">Neither</small><br><b class="amber">${t.neither_pct}%</b></div>
          </div>`;
      } catch (e) { $("tmOut").innerHTML = `<div class="down">${e.message}</div>`; }
    }
    loadEq(); loadBt();
    if (sig) runTm();
  }

  // ===================== 4. STOCK CHART (lightweight-charts) + RESEARCH NOTE MODAL =====================
  async function openStock(sym, tf = "1d") {
    S.activeSymbol = sym;
    const modal = $("stockModal"), body = $("modalBody");
    modal.hidden = false;
    body.innerHTML = `<div class="boot"><div class="spin"></div>Loading ${sym} (${tf}) chart &amp; Research Note...</div>`;
    const [det, memo, newsData, gapData] = await Promise.all([
      apiGet(`/api/stock/${encodeURIComponent(sym)}?tf=${tf}`),
      apiGet(`/api/research/${encodeURIComponent(sym)}`),
      apiGet(`/api/news/${encodeURIComponent(sym)}`).catch(() => ({ items: [], risk_flag: false })),
      apiGet(`/api/gaps/${encodeURIComponent(sym)}`).catch(() => ({ samples: 0, up_gaps: {}, down_gaps: {} })),
    ]);

    const ringColor = memo.total == null ? "#64748b" : memo.total >= 70 ? "#22c55e" : memo.total >= 55 ? "#f59e0b" : "#f43f5e";
    const dash = memo.total != null ? (memo.total / 100) * 251.2 : 0;
    const rngPct = memo.high52 && memo.low52 && memo.ltp && memo.high52 > memo.low52 ? Math.max(0, Math.min(100, ((memo.ltp - memo.low52) / (memo.high52 - memo.low52)) * 100)) : 50;

    // 7-quarter combo bars + profit line SVG
    const qSvg = memo.quarters.length ? (() => {
      const qs = memo.quarters.slice(-7), W = 380, H = 130;
      const maxI = Math.max(1, ...qs.map((q) => Math.abs(q.income_cr || 0)));
      const maxP = Math.max(1, ...qs.map((q) => Math.abs(q.profit_cr || 0)));
      const bw = (W - 36) / qs.length;
      const bars = qs.map((q, i) => {
        const bh = Math.max(4, ((q.income_cr || 0) / maxI) * 80);
        return `<rect x="${18 + i * bw + 6}" y="${102 - bh}" width="${bw - 12}" height="${bh}" rx="3" fill="rgba(59,130,246,0.45)"/><text x="${18 + i * bw + bw / 2}" y="120" text-anchor="middle" fill="#7c879b" font-size="9">${q.label}</text>`;
      }).join("");
      const line = qs.map((q, i) => `${i ? "L" : "M"} ${18 + i * bw + bw / 2},${100 - ((Math.max(0, q.profit_cr || 0)) / maxP) * 70}`).join(" ");
      return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto">${bars}<path d="${line}" fill="none" stroke="#22c55e" stroke-width="2.2"/></svg>`;
    })() : `<div class="muted" style="font-size:11px;padding:18px 0">Quarterly NSE filings unavailable right now (no numbers fabricated).</div>`;

    const liq = det.smc?.liquidity || {};
    body.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <h2 class="cond" style="margin:0;font-size:28px">${det.symbol}</h2>
            <span class="pill blue">${det.sector}</span>
            <span class="pill ${memo.decision === "Buy" ? "up" : memo.decision === "Avoid" ? "down" : "amber"}">${memo.decision.toUpperCase()}</span>
            <span class="mono muted">${fmtInr(memo.ltp, 2)} · ${memo.price_date}</span>
          </div>
          <div class="muted" style="font-size:12px">${memo.name} · ${memo.basic}</div>
        </div>
        <div style="display:flex;gap:6px;align-items:center">
          <div class="seg"><button id="tf1d" class="${tf === "1d" ? "on" : ""}">1D</button><button id="tf5m" class="${tf === "5m" ? "on" : ""}">5m</button></div>
          <button class="btn-ghost" onclick="document.getElementById('stockModal').hidden=true">✕</button>
        </div>
      </div>

      <div class="tog-bar">
        <span class="tog on" data-ov="ma">EMA20 / SMA50 / SMA200</span>
        <span class="tog on" data-ov="ob">Order blocks (${det.smc?.order_blocks?.length || 0})</span>
        <span class="tog on" data-ov="liq">Liquidity (PDH/PDL/ORB)</span>
        <span class="tog on" data-ov="sig">Signal &amp; Risk:Reward</span>
      </div>

      <div class="chart-grid">
        <div id="tvChart"></div>
        <div class="card" style="display:flex;flex-direction:column;gap:10px;max-height:420px;overflow:auto">
          <div>
            <div class="h">SMC Structure</div>
            <div style="font-size:12.5px;margin-top:3px"><b class="${det.smc?.bias === "BULL" ? "up" : det.smc?.bias === "BEAR" ? "down" : "amber"}">${det.smc?.bias || "NEUTRAL"}</b>${det.smc?.structure_last ? ` · ${det.smc.structure_last.label} @ ${det.smc.structure_last.level}` : ""}</div>
          </div>
          <div>
            <div class="h">Active Order Blocks</div>
            ${(det.smc?.order_blocks || []).slice(0, 3).map((z) => `<div class="mono" style="font-size:11px;margin-top:2px"><span class="${z.dir > 0 ? "up" : "down"}">${z.dir > 0 ? "Bull" : "Bear"}</span> ${z.lo}–${z.hi} (${z.dist_pct}%)</div>`).join("") || `<div class="muted" style="font-size:11px">None near price</div>`}
          </div>
          <div>
            <div class="h">Liquidity Levels</div>
            <div class="mono" style="font-size:11px">PDH ${liq.pdh ?? "—"} · PDL ${liq.pdl ?? "—"}${liq.or_hi ? `<br>ORB ${liq.or_lo}–${liq.or_hi}` : ""}${liq.vwap ? `<br>VWAP ${liq.vwap}` : ""}</div>
            ${(liq.swept || []).map((x) => `<div class="amber" style="font-size:10.5px">${x}</div>`).join("")}
          </div>
          ${det.signal ? `
            <div style="border-top:1px solid var(--line);padding-top:8px">
              <div class="h">3 Entry Precision Options</div>
              ${det.signal.entries.map((e) => `<div style="margin-top:5px;font-size:11px"><b>${e.label}</b> <span class="mono blue">${fmtInr(e.price, 1)}</span> <span class="amber mono">${e.rr}R</span><div class="muted" style="font-size:10px">${e.pros}</div></div>`).join("")}
              <button class="btn-up" id="modalPaperBtn" style="width:100%;margin-top:8px">Open Risk-Checked Paper Ticket</button>
            </div>` : ""}
        </div>
      </div>

      <!-- Iconic market-lab Research Note + Prompt 2 IC Memo -->
      <div style="margin-top:18px;border-top:1px solid var(--line);padding-top:16px">
        ${memo.veto.length ? `<div style="padding:9px 12px;border-radius:8px;background:var(--down-bg);color:var(--down);margin-bottom:12px;font-size:12px"><b>INVESTMENT VETO:</b> ${memo.veto.join(" · ")}</div>` : ""}
        <div class="rn-top">
          <div>
            <div class="h">RESEARCH NOTE / IC MEMO · ${memo.price_date}</div>
            <h3 style="margin:4px 0 6px;font-size:20px">${memo.name}</h3>
            ${memo.summary.map((l) => `<p style="margin:3px 0;font-size:12px;color:var(--ink2)">• ${l}</p>`).join("")}
            ${memo.wiki ? `<p style="margin-top:8px;font-size:11.5px;border-left:2px solid var(--line);padding-left:10px" class="muted">${memo.wiki.text}</p>` : ""}
          </div>
          <div style="text-align:center">
            <div class="ring">
              <svg width="96" height="96"><circle cx="48" cy="48" r="40" fill="none" stroke="var(--line)" stroke-width="8"/><circle cx="48" cy="48" r="40" fill="none" stroke="${ringColor}" stroke-width="8" stroke-dasharray="${dash} 251.2" stroke-linecap="round"/></svg>
              <div class="val" style="color:${ringColor}">${memo.total ?? "—"}<small>OUT OF 100</small></div>
            </div>
            <div style="font-size:10.5px;margin-top:4px" class="muted">Verified wt: <b>${memo.verified_wt}/100</b></div>
          </div>
          <div>
            ${memo.breakdown.map((b) => `<div class="bar-row"><span>${b.cat} <small class="muted">(${b.wt})</small></span><div class="bar-track"><i style="width:${(b.score || 0) * 10}%;background:${b.score == null ? "#475569" : b.score >= 7 ? "#22c55e" : b.score >= 5 ? "#f59e0b" : "#f43f5e"}"></i></div><span class="mono" style="text-align:right">${b.score == null ? "—" : b.score.toFixed(1)}</span></div>`).join("")}
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;margin-top:14px">
          <div class="card">
            <div class="h">Results · Last Quarters (Income Bars + Profit Line)</div>
            ${qSvg}
            <div class="muted mono" style="font-size:11px;margin-top:4px">TTM Inc: ${memo.ttm.income ? fmtInr(memo.ttm.income) + " Cr" : "—"} · PAT: ${memo.ttm.profit != null ? fmtInr(memo.ttm.profit) + " Cr" : "—"} · Margin: ${memo.ttm.margin ?? "—"}%</div>
          </div>
          <div class="card">
            <div class="h">Valuation &amp; 52-Week Range</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px" class="mono">
              <div><small class="muted">MCap</small><br><b>${memo.mcap_cr ? fmtInr(memo.mcap_cr) + " Cr" : "—"}</b></div>
              <div><small class="muted">P/E vs Sector</small><br><b>${memo.pe ?? "—"}× / ${memo.sector_pe ?? "—"}×</b></div>
              <div><small class="muted">Base Fair Value</small><br><b class="blue">${fmtInr(memo.fair_value, 1)}</b></div>
              <div><small class="muted">20% MoS Entry</small><br><b class="up">${fmtInr(memo.entry_mos20, 1)}</b></div>
            </div>
            <div class="range-bar"><div class="range-dot" style="left:${rngPct}%"></div></div>
            <div class="mono muted" style="display:flex;justify-content:space-between;font-size:10px"><span>52W L ${memo.low52 ?? "—"}</span><span>52W H ${memo.high52 ?? "—"}</span></div>
          </div>
          <div class="card">
            <div class="h">Bear / Base / Bull Valuation (EPS × P/E)</div>
            <table class="tbl" style="margin-top:6px"><thead><tr><th>Case</th><th>P/E</th><th>Value</th><th>Upside</th></tr></thead><tbody>
              ${memo.valuation.map((v) => `<tr><td><b>${v.scenario}</b></td><td>${v.pe ? v.pe + "×" : "—"}</td><td>${fmtInr(v.value, 1)}</td><td class="${cls(v.upside)}">${pct(v.upside, 1)}</td></tr>`).join("")}
            </tbody></table>
            <div class="muted" style="font-size:10.5px;margin-top:8px"><b>Unverified (AR needed):</b> ${memo.unverified.join(" · ")}</div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;margin-top:12px">
          <div class="card">
            <div class="h">trader-news · Headlines &amp; NSE Filings ${newsData.risk_flag ? '<span class="pill down">RISK EVENT</span>' : ""}</div>
            <div style="margin-top:8px;display:flex;flex-direction:column;gap:6px">
              ${(newsData.items || []).slice(0, 5).map((n) => `<div style="font-size:11.5px;border-bottom:1px solid var(--line);padding-bottom:5px"><span class="pill ${n.tags.includes("RISK") || n.tags.includes("REGULATORY") ? "down" : "blue"}">${n.tags[0]}</span> <b style="color:var(--ink)">${n.title}</b><div class="muted" style="font-size:10px">${n.source} · ${n.time}</div></div>`).join("") || '<div class="muted" style="font-size:11px">No recent headlines loaded.</div>'}
            </div>
          </div>
          <div class="card">
            <div class="h">trader-entry · Closed-Bar &amp; trader-gaps · Gap Study</div>
            <div style="margin-top:8px;font-size:12px">
              <span class="pill ${det.entry_check?.status === "triggered" ? "up" : "amber"}">${(det.entry_check?.status || "waiting").toUpperCase()}</span>
              <p style="margin:6px 0 10px;color:var(--ink2)">${det.entry_check?.reason || "Waiting for completed bar close."}</p>
              ${gapData.samples ? `<div class="mono" style="font-size:11px;border-top:1px solid var(--line);padding-top:8px">
                <div><b>Gap Up (${gapData.up_gaps.count}):</b> Fill ${gapData.up_gaps.fill_pct}% · Cont ${gapData.up_gaps.continue_pct}% · <span class="blue">${gapData.up_gaps.bias}</span></div>
                <div style="margin-top:3px"><b>Gap Dn (${gapData.down_gaps.count}):</b> Fill ${gapData.down_gaps.fill_pct}% · Cont ${gapData.down_gaps.continue_pct}% · <span class="blue">${gapData.down_gaps.bias}</span></div>
              </div>` : `<div class="muted" style="font-size:11px">Not enough >=0.75% gap samples.</div>`}
            </div>
          </div>
        </div>
      </div>
    `;

    $("tf1d").onclick = () => openStock(sym, "1d");
    $("tf5m").onclick = () => openStock(sym, "5m");
    if ($("modalPaperBtn") && det.signal) $("modalPaperBtn").onclick = () => openTicketModal(det.signal);

    // Mount TradingView lightweight-charts
    const container = $("tvChart");
    const dark = document.documentElement.classList.contains("dark");
    if (window.LightweightCharts && container) {
      const chart = LightweightCharts.createChart(container, {
        width: container.clientWidth,
        height: 420,
        layout: { background: { color: dark ? "#05070b" : "#ffffff" }, textColor: dark ? "#94a3b8" : "#334155" },
        grid: { vertLines: { color: dark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.05)" }, horzLines: { color: dark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.05)" } },
        timeScale: { timeVisible: tf === "5m", borderColor: dark ? "rgba(255,255,255,0.1)" : "#e2e8f0" },
        rightPriceScale: { borderColor: dark ? "rgba(255,255,255,0.1)" : "#e2e8f0" },
      });
      const cs = chart.addCandlestickSeries({ upColor: "#22c55e", downColor: "#f43f5e", borderVisible: false, wickUpColor: "#22c55e", wickDownColor: "#f43f5e" });
      cs.setData(det.candles);
      const addLine = (arr, color, lw = 1.4) => { const s = chart.addLineSeries({ color, lineWidth: lw, priceLineVisible: false, lastValueVisible: false }); s.setData(arr); };
      addLine(det.ema20, "#38bdf8", 1.3);
      addLine(det.sma50, "#f59e0b", 1.3);
      addLine(det.sma200, "#a78bfa", 1.4);
      if (tf === "5m" && det.smc?.vwap?.length) addLine(det.smc.vwap, "#ec4899", 1.5);
      if (det.smc?.markers?.length) {
        cs.setMarkers(det.smc.markers.map((m) => ({
          time: m.time, position: m.dir === "bull" ? "belowBar" : "aboveBar",
          color: m.dir === "bull" ? "#22c55e" : "#f43f5e", shape: m.dir === "bull" ? "arrowUp" : "arrowDown", text: m.type,
        })));
      }
      if (det.signal) {
        cs.createPriceLine({ price: det.signal.entry, color: "#3b82f6", lineWidth: 1, lineStyle: 2, title: "ENTRY" });
        cs.createPriceLine({ price: det.signal.stop, color: "#f43f5e", lineWidth: 1, lineStyle: 2, title: "STOP" });
        cs.createPriceLine({ price: det.signal.t2, color: "#22c55e", lineWidth: 1, lineStyle: 2, title: "T2" });
      }
      if (liq.pdh) cs.createPriceLine({ price: liq.pdh, color: "#f59e0b", lineWidth: 1, lineStyle: 3, title: "PDH" });
      if (liq.pdl) cs.createPriceLine({ price: liq.pdl, color: "#f59e0b", lineWidth: 1, lineStyle: 3, title: "PDL" });
      chart.timeScale().fitContent();
    }
  }

  // ===================== 5. EXPLICIT 'YES' APPROVAL TICKET =====================
  async function openTicketModal(sig) {
    const modal = $("ticketModal"), body = $("ticketBody");
    modal.hidden = false;
    const chk = await apiPost("/api/risk/check", { symbol: sig.symbol, horizon: sig.horizon, direction: sig.direction, entry: sig.entry, stop: sig.stop, target: sig.t2 });
    body.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center">
        <h3 class="cond" style="margin:0;font-size:22px">ORDER TICKET · <span class="blue">${sig.symbol}</span></h3>
        <span class="pill ${chk.verdict === "PASS" ? "up" : "down"}">${chk.verdict} · #${chk.fingerprint}</span>
      </div>
      <div class="muted" style="font-size:11.5px;margin-top:4px">${sig.direction} · ${sig.horizon} · ${sig.strategy} (Paper Only)</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0" class="mono">
        <div class="card" style="padding:8px"><small class="muted">Qty / Notional</small><br><b>${chk.qty} / ${fmtInr(chk.notional)}</b></div>
        <div class="card" style="padding:8px"><small class="muted">Max Loss (SL)</small><br><b class="down">${fmtInr(chk.risk_inr)} (${chk.risk_pct}%)</b></div>
        <div class="card" style="padding:8px"><small class="muted">Est. Reward (T2)</small><br><b class="up">${fmtInr(chk.reward_inr)} (${chk.rr}R)</b></div>
        <div class="card" style="padding:8px"><small class="muted">Est. NSE Charges</small><br><b>${fmtInr(chk.cost_inr)}</b></div>
      </div>
      ${chk.blocks.map((b) => `<div class="down" style="font-size:11.5px;margin:4px 0">BLOCK: ${b}</div>`).join("")}
      ${chk.warnings.map((w) => `<div class="amber" style="font-size:11.5px;margin:4px 0">WARN: ${w}</div>`).join("")}
      <div style="margin-top:12px">
        <label class="h">Type literal <code>yes</code> to approve this ONE order:</label>
        <input id="yesInput" placeholder="yes" style="width:100%;margin-top:6px;padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:var(--card2);color:var(--ink)" class="mono"/>
      </div>
      <div style="display:flex;gap:8px;margin-top:12px">
        <button class="btn-ghost" style="flex:1" onclick="document.getElementById('ticketModal').hidden=true">Cancel</button>
        <button class="btn-primary" id="approveBtn" style="flex:1" ${chk.verdict !== "PASS" ? "disabled" : ""}>Approve Paper Order</button>
      </div>`;
    $("approveBtn").onclick = async () => {
      try {
        await apiPost("/api/journal/approve", {
          symbol: sig.symbol, horizon: sig.horizon, direction: sig.direction, strategy: sig.strategy,
          entry: sig.entry, stop: sig.stop, target: sig.t2, qty: chk.qty, reply: $("yesInput").value,
        });
        toast(`Approved paper trade: ${sig.direction} ${chk.qty} × ${sig.symbol}`, "ok");
        modal.hidden = true;
      } catch (e) { toast(e.message, "err"); }
    };
  }

  // ===================== 5B. SCREENER, COPYCAT, REBALANCE, TAX & ADAPTIVE =====================
  async function renderDesk() {
    const el = $("tab-desk");
    el.innerHTML = `<div class="boot"><div class="spin"></div>Loading Screener, FII/DII Copycat Basket, Rebalancer, India Tax &amp; Adaptive Rotator...</div>`;
    const [scr, copy, tax, reb] = await Promise.all([
      apiGet("/api/screener?min_rs63=0&uptrend=1"),
      apiGet("/api/copycat"),
      apiGet("/api/tax"),
      apiPost("/api/rebalance", { band_pct: 2.0 }),
    ]);

    el.innerHTML = `
      <div class="sec-head" style="margin-top:0">
        <h2>STOCK <span>SCREENER</span> (trader-screener)</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:11.5px">
          <label>Min RS63% <input id="scRs" type="number" value="0" style="width:60px;background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:4px 6px" class="mono"/></label>
          <label>Min Vol× <input id="scVx" type="number" step="0.1" value="0" style="width:60px;background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:4px 6px" class="mono"/></label>
          <label><input id="scUp" type="checkbox" checked/> Uptrend only</label>
          <button class="btn-primary" id="runScrBtn">Filter</button>
        </div>
      </div>
      <div class="card" id="scrOut">
        <div class="tw"><table class="tbl"><thead><tr><th>Symbol</th><th>Sector</th><th>LTP</th><th>1D %</th><th>RS63 %</th><th>Vol×</th><th>RSI14</th><th>ATR%</th><th>From 52W</th><th>Phase</th></tr></thead><tbody>
          ${scr.matches.slice(0, 15).map((m) => `<tr><td><b class="sym-link" data-sym="${m.symbol}" style="cursor:pointer">${m.symbol}</b></td><td style="font-family:Inter">${m.sector}</td><td>${fmtInr(m.ltp, 1)}</td><td class="${cls(m.chg1d)}">${pct(m.chg1d)}</td><td class="${cls(m.rs63)}"><b>${m.rs63 >= 0 ? "+" : ""}${m.rs63}%</b></td><td>${m.vol_x}×</td><td>${m.rsi14}</td><td>${m.atr_pct}%</td><td class="muted">${m.from_52w}%</td><td><span class="pill blue">${m.wyckoff}</span></td></tr>`).join("")}
        </tbody></table></div>
      </div>

      <div class="lab-grid" style="margin-top:14px">
        <div class="card">
          <div class="h">trader-copycat · FII/DII Flow &amp; Capped Momentum Basket (₹${fmt(copy.budget_inr, 0)})</div>
          ${copy.fii_dii.length ? `<div style="display:flex;gap:12px;flex-wrap:wrap;margin:8px 0" class="mono">${copy.fii_dii.map((x) => `<span class="pill ${(+x.net_cr) >= 0 ? "up" : "down"}">${x.category}: ₹${x.net_cr} Cr</span>`).join("")}</div>` : `<div class="muted" style="font-size:11px;margin:6px 0">NSE FII/DII feed unavailable right now (no numbers fabricated).</div>`}
          <div class="tw"><table class="tbl"><thead><tr><th>Symbol</th><th>Sector</th><th>RS63</th><th>Weight</th><th>Qty</th><th>Target ₹</th></tr></thead><tbody>
            ${copy.basket.map((b) => `<tr><td><b class="sym-link" data-sym="${b.symbol}" style="cursor:pointer">${b.symbol}</b></td><td style="font-family:Inter">${b.sector}</td><td class="${cls(b.rs63)}">${b.rs63 >= 0 ? "+" : ""}${b.rs63}%</td><td>${b.weight_pct}%</td><td>${b.qty}</td><td>${fmtInr(b.actual_inr, 0)}</td></tr>`).join("")}
          </tbody></table></div>
          <div class="muted" style="font-size:10.5px;margin-top:6px">Cash Buffer: <b>${fmtInr(copy.cash_buffer_inr, 0)}</b> · Idle: <b>${fmtInr(copy.idle_inr, 0)}</b></div>
        </div>
        <div class="card">
          <div class="h">trader-tax · India STCG (20%) / LTCG (12.5%) &amp; Harvest</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0" class="mono">
            <div class="card" style="padding:8px"><small class="muted">STCG Gain / Est Tax</small><br><b class="${cls(tax.stcg_gain_inr)}">${fmtInr(tax.stcg_gain_inr)}</b> / ${fmtInr(tax.stcg_est_tax)}</div>
            <div class="card" style="padding:8px"><small class="muted">LTCG Gain / Est Tax</small><br><b class="${cls(tax.ltcg_gain_inr)}">${fmtInr(tax.ltcg_gain_inr)}</b> / ${fmtInr(tax.ltcg_est_tax)}</div>
            <div class="card" style="padding:8px"><small class="muted">LTCG Exempt Left</small><br><b class="up">${fmtInr(tax.ltcg_exempt_left)}</b></div>
            <div class="card" style="padding:8px"><small class="muted">Intraday Speculative</small><br><b class="${cls(tax.intraday_speculative_inr)}">${fmtInr(tax.intraday_speculative_inr)}</b></div>
          </div>
          <div class="muted" style="font-size:10.5px">${tax.note}</div>
          <div class="h" style="margin:12px 0 6px">trader-rebalance · Drift Orders (±${reb.band_pct}% band)</div>
          <div class="tw"><table class="tbl"><thead><tr><th>Symbol</th><th>Cur%</th><th>Tgt%</th><th>Action</th><th>Qty</th></tr></thead><tbody>
            ${reb.orders.slice(0, 6).map((o) => `<tr><td><b>${o.symbol}</b></td><td>${o.cur_pct}%</td><td>${o.tgt_pct}%</td><td><span class="pill ${o.action === "BUY" ? "up" : o.action === "SELL" ? "down" : ""}">${o.action}</span></td><td>${o.qty}</td></tr>`).join("") || `<tr><td colspan="5" class="muted" style="text-align:center;padding:10px">${reb.note || "No holdings yet."}</td></tr>`}
          </tbody></table></div>
        </div>
      </div>

      <div class="sec-head">
        <h2>ADAPTIVE STRATEGY <span class="up">ROTATOR</span> (trader-adaptive)</h2>
        <button class="btn-up" id="runAdaptBtn">Compute Trailing Strategy Rotation</button>
      </div>
      <div class="card" id="adaptOut"><div class="muted" style="font-size:12px">Click Compute to rank swing strategies across 25 liquid NSE stocks after Indian CNC costs (<b>ACTIVE</b> vs <b>REDUCED</b> vs <b>PAUSE</b>).</div></div>
    `;

    el.querySelectorAll(".sym-link").forEach((x) => (x.onclick = () => openStock(x.dataset.sym, "1d")));
    $("runScrBtn").onclick = async () => {
      const r = await apiGet(`/api/screener?min_rs63=${+$("scRs").value}&min_vol_x=${+$("scVx").value}&uptrend=${$("scUp").checked ? 1 : 0}`);
      $("scrOut").innerHTML = `<div class="tw"><table class="tbl"><thead><tr><th>Symbol</th><th>Sector</th><th>LTP</th><th>1D %</th><th>RS63 %</th><th>Vol×</th><th>RSI14</th><th>ATR%</th><th>From 52W</th><th>Phase</th></tr></thead><tbody>
        ${r.matches.slice(0, 20).map((m) => `<tr><td><b class="sym-link" data-sym="${m.symbol}" style="cursor:pointer">${m.symbol}</b></td><td style="font-family:Inter">${m.sector}</td><td>${fmtInr(m.ltp, 1)}</td><td class="${cls(m.chg1d)}">${pct(m.chg1d)}</td><td class="${cls(m.rs63)}"><b>${m.rs63 >= 0 ? "+" : ""}${m.rs63}%</b></td><td>${m.vol_x}×</td><td>${m.rsi14}</td><td>${m.atr_pct}%</td><td class="muted">${m.from_52w}%</td><td><span class="pill blue">${m.wyckoff}</span></td></tr>`).join("")}
      </tbody></table></div>`;
      $("scrOut").querySelectorAll(".sym-link").forEach((x) => (x.onclick = () => openStock(x.dataset.sym, "1d")));
    };
    $("runAdaptBtn").onclick = async () => {
      $("runAdaptBtn").disabled = true; $("runAdaptBtn").textContent = "Computing...";
      const a = await apiGet("/api/adaptive?n=25");
      $("adaptOut").innerHTML = `<div class="tw"><table class="tbl"><thead><tr><th>Strategy</th><th>Trades</th><th>Win %</th><th>Avg Net %</th><th>Expectancy</th><th>Status</th></tr></thead><tbody>
        ${a.strategies.map((s) => `<tr><td><b>${s.strategy}</b></td><td>${s.trades}</td><td>${s.win_pct}%</td><td class="${cls(s.avg_net_pct)}">${pct(s.avg_net_pct)}</td><td class="${cls(s.expectancy_r)}"><b>${s.expectancy_r >= 0 ? "+" : ""}${s.expectancy_r}R</b></td><td><span class="pill ${s.status === "ACTIVE" ? "up" : s.status === "PAUSE" ? "down" : "amber"}">${s.status}</span></td></tr>`).join("")}
      </tbody></table></div>`;
      $("runAdaptBtn").disabled = false; $("runAdaptBtn").textContent = "Recompute Rotation";
    };
  }

  // ===================== 6. SIGNAL VALIDATION (AUTO-PAPER + WALK-FORWARD) =====================
  async function renderValidation() {
    const el = $("tab-validate");
    el.innerHTML = `<div class="boot"><div class="spin"></div>Loading self-paper-trading ledger &amp; validation report...</div>`;
    const d = await apiGet("/api/validation");
    const ov = d.forward_overall;
    const wf = d.walk_forward;
    const gradePill = (st) => `<span class="pill ${st.tone}">${st.grade}</span>`;
    const statsGrid = (st) => `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-top:10px" class="mono">
        <div class="card" style="padding:10px"><small class="muted">Closed / Open</small><br><b style="font-size:17px">${st.closed} / ${st.open}</b></div>
        <div class="card" style="padding:10px"><small class="muted">Win Rate</small><br><b style="font-size:17px">${st.win_pct}%</b></div>
        <div class="card" style="padding:10px"><small class="muted">Profit Factor</small><br><b style="font-size:17px" class="amber">${st.pf ?? "—"}</b></div>
        <div class="card" style="padding:10px"><small class="muted">Expectancy</small><br><b style="font-size:17px" class="${cls(st.expectancy_r)}">${st.expectancy_r >= 0 ? "+" : ""}${st.expectancy_r}R</b></div>
        <div class="card" style="padding:10px"><small class="muted">Max DD (R)</small><br><b style="font-size:17px" class="down">${st.max_dd_r}R</b></div>
        <div class="card" style="padding:10px"><small class="muted">Net P&amp;L (₹1L/sig)</small><br><b style="font-size:17px" class="${cls(st.net_pnl)}">${fmtInr(st.net_pnl)}</b></div>
      </div>`;
    const brkTable = (title, rows) => rows.length ? `
      <div class="card">
        <div class="h" style="margin-bottom:6px">${title}</div>
        <div class="tw"><table class="tbl"><thead><tr><th>Group</th><th>Trades</th><th>Win %</th><th>PF</th><th>Exp R</th><th>MFE / MAE</th><th>Net P&amp;L</th></tr></thead><tbody>
          ${rows.map((r) => `<tr><td><b>${r.key}</b></td><td>${r.trades}</td><td>${r.win_pct}%</td><td>${r.pf ?? "—"}</td><td class="${cls(r.expectancy_r)}"><b>${r.expectancy_r >= 0 ? "+" : ""}${r.expectancy_r}R</b></td><td class="muted">+${r.avg_mfe_r} / -${r.avg_mae_r}</td><td class="${cls(r.net_pnl)}">${fmtInr(r.net_pnl)}</td></tr>`).join("")}
        </tbody></table></div>
      </div>` : "";
    const curveSvg = (curve) => {
      if (!curve || curve.length < 2) return "";
      const W = 760, H = 170, pL = 44, pR = 12, pT = 14, pB = 22;
      const ys = [0, ...curve.map((x) => x.cum_r)];
      const mn = Math.min(...ys) - 1, mx = Math.max(...ys) + 1;
      const xO = (i) => pL + (i / (curve.length - 1)) * (W - pL - pR);
      const yO = (v) => pT + ((mx - v) / Math.max(0.5, mx - mn)) * (H - pT - pB);
      const path = curve.map((c, i) => `${i ? "L" : "M"} ${xO(i)},${yO(c.cum_r)}`).join(" ");
      const col = curve[curve.length - 1].cum_r >= 0 ? "#22c55e" : "#f43f5e";
      return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;background:var(--canvas);border-radius:8px;margin-top:8px">
        <line x1="${pL}" x2="${W - pR}" y1="${yO(0)}" y2="${yO(0)}" stroke="rgba(148,163,184,0.35)" stroke-dasharray="4 4"/>
        <path d="${path}" fill="none" stroke="${col}" stroke-width="2.2"/>
        <text x="6" y="${yO(mx) + 10}" fill="#7c879b" font-size="9.5" font-family="monospace">${mx.toFixed(1)}R</text>
        <text x="6" y="${yO(0) + 3}" fill="#7c879b" font-size="9.5" font-family="monospace">0R</text>
        <text x="6" y="${yO(mn) - 2}" fill="#7c879b" font-size="9.5" font-family="monospace">${mn.toFixed(1)}R</text>
        <text x="${pL}" y="${H - 6}" fill="#7c879b" font-size="9.5" font-family="monospace">${curve[0].date}</text>
        <text x="${W - 80}" y="${H - 6}" fill="#7c879b" font-size="9.5" font-family="monospace">${curve[curve.length - 1].date}</text>
      </svg>`;
    };

    el.innerHTML = `
      <div class="sec-head" style="margin-top:0">
        <h2>LIVE INTRADAY <span>5M MARKET REPLAY</span> (ZERO LOOKAHEAD)</h2>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
          <select id="irDays" style="background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:7px;padding:5px 8px">
            <option value="1" selected>Today (1d)</option>
            <option value="5">Last 5 Days</option>
            <option value="10">Last 10 Days</option>
          </select>
          <button class="btn-up" id="runIrBtn">Run Intraday Replay</button>
        </div>
      </div>

      <div class="card" id="irBox" style="margin-bottom:14px">
        <div class="muted" style="font-size:12px">
          Click <b>Run Intraday Replay</b> to walk today's real 5-minute NSE bars chronologically (<b>09:30 → 15:05 IST</b>). At each bar <code>k</code>, the engine feeds only <code>bars[:k+1]</code> into the live scanner, fills at bar <code>k+1 OPEN</code>, applies conservative <b>stop-first</b> + <b>gap-through-stop</b>, enforces mandatory <b>15:15 IST flat-by</b>, and deducts full Indian <b>MIS charges</b>.
        </div>
      </div>

      <div class="sec-head">
        <h2>SELF-PAPER <span>VALIDATION</span> · FORWARD TRACKER</h2>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <span class="mono muted" style="font-size:11px">Last sync: ${d.last_sync || "Never"} · Scans: ${d.runs}</span>
          <button class="btn-primary" id="syncValBtn">Sync Unified Desk Now</button>
        </div>
      </div>

      <div class="card">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          ${gradePill(ov)}
          <b>${ov.verdict_msg}</b>
        </div>
        <div class="muted" style="font-size:11.5px;margin-top:4px">
          Every Long &amp; Short signal from the single <b>Unified 11-Skill Method</b> is auto-paper-traded at ₹1,00,000 standardized notional with conservative <b>stop-first</b>, <b>gap-through-stop</b>, and full <b>Indian transaction costs</b>. Report auto-saved to <code>data/journal/auto-paper-validation.md</code>.
        </div>
        ${statsGrid(ov)}
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;margin-top:12px">
        ${brkTable("Forward · Long vs Short", d.by_direction)}
        ${brkTable("Forward · Swing vs Intraday", d.by_horizon)}
        ${brkTable("Forward · By Strategy", d.by_strategy)}
      </div>

      <div class="sec-head">
        <h2>OUT-OF-SAMPLE <span class="blue">WALK-FORWARD PROOF</span></h2>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
          <select id="wfDays" style="background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:7px;padding:5px 8px">
            <option value="30">Last 30 days</option>
            <option value="60" selected>Last 60 days</option>
            <option value="90">Last 90 days</option>
          </select>
          <button class="btn-up" id="runWfBtn">Run Walk-Forward Replay</button>
        </div>
      </div>

      <div class="card" id="wfBox">
        ${wf ? `
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            ${gradePill(wf.overall)}
            <b>${wf.overall.verdict_msg}</b>
            <span class="mono muted" style="font-size:11px">(${wf.from_date} → ${wf.to_date} · Unified Method · Day i close → Day i+1 open)</span>
          </div>
          ${statsGrid(wf.overall)}
          ${curveSvg(wf.curve)}
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;margin-top:12px">
            ${brkTable("Walk-Forward · Long vs Short", wf.by_direction)}
            ${brkTable("Walk-Forward · By Regime", wf.by_regime)}
            ${brkTable("Walk-Forward · Strategy Leaderboard", wf.by_strategy)}
          </div>
        ` : `<div class="muted" style="font-size:12px">Click <b>Run Walk-Forward Replay</b> to honestly replay the exact live signal rules across all 98 NSE stocks with zero lookahead (next-day open fill, stop-first, Indian CNC costs).</div>`}
      </div>

      <div class="sec-head"><h2>PAST SIGNALS BY DATE <span class="blue">(SIGNAL PRICE vs LIVE P&amp;L)</span></h2></div>
      <div class="card" id="pastSigVal" style="margin-bottom:14px"><div class="muted">Loading past signals ledger...</div></div>

      <div class="sec-head"><h2>LIVE OPEN <span class="up">FORWARD PAPER TRADES</span> (${d.open_trades.length})</h2></div>
      <div class="card"><div class="tw"><table class="tbl">
        <thead><tr><th>Date</th><th>Symbol</th><th>Hor</th><th>Dir</th><th>Strategy</th><th>Entry</th><th>Stop</th><th>Target</th><th>LTP</th><th>MFE / MAE</th><th>MTM P&amp;L</th><th>R</th></tr></thead>
        <tbody>${d.open_trades.map((t) => `<tr><td>${t.signal_date.slice(0, 10)}</td><td><b class="sym-link" data-sym="${t.symbol}" style="cursor:pointer">${t.symbol}</b></td><td>${t.horizon.slice(0, 3)}</td><td><span class="pill ${t.direction === "LONG" ? "up" : "down"}">${t.direction}</span></td><td style="font-family:Inter">${t.strategy}</td><td>${t.entry}</td><td class="down">${t.stop}</td><td class="up">${t.target}</td><td>${t.current_price}</td><td class="muted">+${t.mfe_r} / -${t.mae_r}</td><td class="${cls(t.pnl_inr)}">${fmtInr(t.pnl_inr)}</td><td class="${cls(t.r_mult)}">${t.r_mult >= 0 ? "+" : ""}${t.r_mult}R</td></tr>`).join("") || `<tr><td colspan="12" class="muted" style="text-align:center;padding:16px">No open forward paper trades yet. Click Sync Now.</td></tr>`}</tbody>
      </table></div></div>

      <div class="sec-head"><h2>CLOSED <span class="muted">FORWARD PAPER LOG</span> (${d.closed_trades.length})</h2></div>
      <div class="card"><div class="tw"><table class="tbl">
        <thead><tr><th>In → Out</th><th>Symbol</th><th>Dir</th><th>Strategy</th><th>Entry</th><th>Exit</th><th>Reason</th><th>MFE / MAE</th><th>Net P&amp;L</th><th>R</th></tr></thead>
        <tbody>${d.closed_trades.map((t) => `<tr><td>${t.signal_date.slice(5, 10)} → ${(t.exit_date || "").slice(5, 10)}</td><td><b>${t.symbol}</b></td><td><span class="pill ${t.direction === "LONG" ? "up" : "down"}">${t.direction}</span></td><td style="font-family:Inter">${t.strategy}</td><td>${t.entry}</td><td>${t.exit_price}</td><td class="muted">${t.exit_reason}</td><td class="muted">+${t.mfe_r} / -${t.mae_r}</td><td class="${cls(t.pnl_inr)}">${fmtInr(t.pnl_inr)}</td><td class="${cls(t.r_mult)}"><b>${t.r_mult >= 0 ? "+" : ""}${t.r_mult}R</b></td></tr>`).join("") || `<tr><td colspan="10" class="muted" style="text-align:center;padding:16px">Forward trades will automatically resolve here as new bars print after entry.</td></tr>`}</tbody>
      </table></div></div>
    `;

    el.querySelectorAll(".sym-link").forEach((x) => (x.onclick = () => openStock(x.dataset.sym, "1d")));
    loadPastSignalsPanel("pastSigVal");
    $("runIrBtn").onclick = async () => {
      const btn = $("runIrBtn");
      btn.disabled = true; btn.textContent = "Replaying 5m...";
      const box = $("irBox");
      box.innerHTML = `<div class="boot" style="padding:18px"><div class="spin"></div>Walking real 5m NSE bars chronologically (zero lookahead)...</div>`;
      try {
        const ir = await apiGet(`/api/intraday-replay?days=${+$("irDays").value}`);
        if (ir.error) { box.innerHTML = `<div class="down">${ir.error}</div>`; return; }
        const sm = ir.summary;
        const vTone = sm.net_inr > 0 ? "up" : sm.net_inr < 0 ? "down" : "amber";
        const irCurveSvg = (curve) => {
          if (!curve || curve.length < 2) return "";
          const W = 760, H = 150, pL = 56, pR = 12, pT = 14, pB = 22;
          const ys = [0, ...curve.map((x) => x.cum_inr)];
          const mn = Math.min(...ys) - 200, mx = Math.max(...ys) + 200;
          const xO = (i) => pL + (i / (curve.length - 1)) * (W - pL - pR);
          const yO = (v) => pT + ((mx - v) / Math.max(100, mx - mn)) * (H - pT - pB);
          const path = curve.map((c, i) => `${i ? "L" : "M"} ${xO(i)},${yO(c.cum_inr)}`).join(" ");
          const col = curve[curve.length - 1].cum_inr >= 0 ? "#22c55e" : "#f43f5e";
          return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;background:var(--canvas);border-radius:8px;margin-top:8px">
            <line x1="${pL}" x2="${W - pR}" y1="${yO(0)}" y2="${yO(0)}" stroke="rgba(148,163,184,0.35)" stroke-dasharray="4 4"/>
            <path d="${path}" fill="none" stroke="${col}" stroke-width="2.2"/>
            <text x="6" y="${yO(mx) + 10}" fill="#7c879b" font-size="9.5" font-family="monospace">${fmtInr(mx, 0)}</text>
            <text x="6" y="${yO(0) + 3}" fill="#7c879b" font-size="9.5" font-family="monospace">₹0</text>
            <text x="6" y="${yO(mn) - 2}" fill="#7c879b" font-size="9.5" font-family="monospace">${fmtInr(mn, 0)}</text>
            <text x="${pL}" y="${H - 6}" fill="#7c879b" font-size="9.5" font-family="monospace">${curve[0].label}</text>
            <text x="${W - 95}" y="${H - 6}" fill="#7c879b" font-size="9.5" font-family="monospace">${curve[curve.length - 1].label}</text>
          </svg>`;
        };
        const irGrp = (title, rows) => rows.length ? `
          <div class="card">
            <div class="h" style="margin-bottom:6px">${title}</div>
            <div class="tw"><table class="tbl"><thead><tr><th>Group</th><th>Trades</th><th>Win %</th><th>Avg R</th><th>Net ₹</th></tr></thead><tbody>
              ${rows.map((r) => `<tr><td><b>${r.key}</b></td><td>${r.trades}</td><td>${r.win_pct}%</td><td class="${cls(r.avg_r)}">${r.avg_r >= 0 ? "+" : ""}${r.avg_r}R</td><td class="${cls(r.net_inr)}"><b>${fmtInr(r.net_inr)}</b></td></tr>`).join("")}
            </tbody></table></div>
          </div>` : "";
        box.innerHTML = `
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <span class="pill ${vTone}">${sm.verdict}</span>
            <b>${ir.dates.join(", ")}</b>
            <span class="mono muted" style="font-size:11px">${ir.stocks_replayed} active NSE stocks · ₹${fmt(ir.notional_inr, 0)}/trade · MIS cost ${ir.cost_pct}% round-trip · 15:15 IST flat-by</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-top:10px" class="mono">
            <div class="card" style="padding:10px"><small class="muted">Trades (W/L)</small><br><b style="font-size:16px">${sm.trades} (${sm.wins}/${sm.losses})</b></div>
            <div class="card" style="padding:10px"><small class="muted">Win Rate</small><br><b style="font-size:16px">${sm.win_pct}%</b></div>
            <div class="card" style="padding:10px"><small class="muted">Gross P&amp;L</small><br><b style="font-size:16px" class="${cls(sm.gross_inr)}">${fmtInr(sm.gross_inr)}</b></div>
            <div class="card" style="padding:10px"><small class="muted">MIS Charges</small><br><b style="font-size:16px" class="down">-${fmtInr(sm.cost_inr)}</b></div>
            <div class="card" style="padding:10px"><small class="muted">NET P&amp;L</small><br><b style="font-size:16px" class="${cls(sm.net_inr)}">${fmtInr(sm.net_inr)}</b></div>
            <div class="card" style="padding:10px"><small class="muted">Profit Factor</small><br><b style="font-size:16px" class="amber">${sm.pf ?? "—"}</b></div>
            <div class="card" style="padding:10px"><small class="muted">Avg R</small><br><b style="font-size:16px" class="${cls(sm.avg_r)}">${sm.avg_r >= 0 ? "+" : ""}${sm.avg_r}R</b></div>
            <div class="card" style="padding:10px"><small class="muted">Max DD</small><br><b style="font-size:16px" class="down">${fmtInr(sm.max_dd_inr)}</b></div>
          </div>
          ${irCurveSvg(ir.curve)}
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-top:12px">
            ${irGrp("By Intraday Strategy", ir.by_strategy)}
            ${irGrp("Long vs Short", ir.by_direction)}
            ${irGrp("By Entry Hour (IST)", ir.by_hour)}
          </div>
          <div class="h" style="margin:12px 0 6px">Trade-by-Trade Replay (${ir.trades.length})</div>
          <div class="tw"><table class="tbl"><thead><tr><th>Date</th><th>Symbol</th><th>Dir</th><th>Strategy</th><th>Sig→In→Out IST</th><th>Entry</th><th>SL</th><th>T2</th><th>Exit</th><th>Reason</th><th>Gross</th><th>Chg</th><th>Net ₹</th><th>R</th><th>MFE/MAE</th></tr></thead><tbody>
            ${ir.trades.map((t) => `<tr><td>${t.date.slice(5)}</td><td><b class="sym-link" data-sym="${t.symbol}" style="cursor:pointer">${t.symbol}</b></td><td><span class="pill ${t.direction === "LONG" ? "up" : "down"}">${t.direction}</span></td><td style="font-family:Inter">${t.strategy}</td><td class="mono">${t.signal_time}→${t.entry_time}→${t.exit_time}</td><td>${t.entry}</td><td class="down">${t.stop}</td><td class="up">${t.target}</td><td>${t.exit}</td><td class="muted">${t.reason}</td><td class="${cls(t.gross_inr)}">${fmtInr(t.gross_inr)}</td><td class="muted">${fmtInr(t.cost_inr)}</td><td class="${cls(t.net_inr)}"><b>${fmtInr(t.net_inr)}</b></td><td class="${cls(t.r_mult)}">${t.r_mult >= 0 ? "+" : ""}${t.r_mult}R</td><td class="muted">+${t.mfe_r}/-${t.mae_r}</td></tr>`).join("") || `<tr><td colspan="15" class="muted" style="text-align:center;padding:14px">No valid intraday setups triggered in this window.</td></tr>`}
          </tbody></table></div>`;
        box.querySelectorAll(".sym-link").forEach((x) => (x.onclick = () => openStock(x.dataset.sym, "5m")));
      } catch (e) {
        box.innerHTML = `<div class="down">Replay failed: ${e.message}</div>`;
      } finally {
        btn.disabled = false; btn.textContent = "Run Intraday Replay";
      }
    };
    $("syncValBtn").onclick = async () => {
      $("syncValBtn").disabled = true; $("syncValBtn").textContent = "Syncing...";
      try {
        const res = await apiPost("/api/validation/sync", { fresh: true });
        toast(`Synced unified ledger: +${res.synced.added} new, ${res.synced.resolved} resolved`, "ok");
        renderValidation();
      } catch (e) { toast(e.message, "err"); renderValidation(); }
    };
    $("runWfBtn").onclick = async () => {
      $("runWfBtn").disabled = true; $("runWfBtn").textContent = "Replaying...";
      try {
        await apiPost("/api/validation/walk-forward", { days: +$("wfDays").value });
        toast("Walk-forward out-of-sample replay complete!", "ok");
        renderValidation();
      } catch (e) { toast(e.message, "err"); renderValidation(); }
    };
  }

  // ===================== 7. RISK PIPELINE, ALERTS, DEALS & JOURNAL INTELLIGENCE =====================
  async function renderJournal() {
    const el = $("tab-journal");
    const [d, al, dl] = await Promise.all([
      apiGet("/api/journal"),
      apiGet("/api/alerts").catch(() => ({ alerts: [], session_alerts: [] })),
      apiGet("/api/deals").catch(() => ({ bulk: [], block: [], note: "Unavailable" })),
    ]);
    const intel = d.intel, cfg = d.config;
    el.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px">
        ${[["Net P&L (Paper)", fmtInr(intel.net_pnl), cls(intel.net_pnl)], ["Win Rate", `${intel.win_pct}%`, ""], ["Closed / Open", `${intel.closed} / ${intel.open}`, "blue"], ["Profit Factor", intel.pf ?? "—", "amber"], ["Expectancy", `${intel.expectancy_r >= 0 ? "+" : ""}${intel.expectancy_r}R`, cls(intel.expectancy_r)]].map(([k, v, c]) => `<div class="card"><div class="h">${k}</div><div class="mono ${c}" style="font-size:20px;font-weight:700;margin-top:4px">${v}</div></div>`).join("")}
      </div>
      <div class="lab-grid" style="margin-top:12px">
        <div class="card">
          <div class="h">Trading Journal Intelligence Analyst (Prompt 1 #7)</div>
          ${intel.mistakes.map((m) => `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:var(--down-bg);color:var(--down);font-size:12px">${m}</div>`).join("")}
          ${intel.actions.map((a) => `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:var(--card2);font-size:12px">• ${a}</div>`).join("")}
        </div>
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center"><div class="h">Mechanical Risk Guardrails</div><button class="btn-up" id="saveCfg">Save</button></div>
          <div class="form-row" style="margin-top:10px">
            <div><label>Capital ₹</label><input id="cCap" type="number" value="${cfg.capital_inr}"/></div>
            <div><label>Max Risk %</label><input id="cRisk" type="number" step="0.1" value="${cfg.max_risk_pct}"/></div>
            <div><label>Daily Loss %</label><input id="cDay" type="number" step="0.1" value="${cfg.max_daily_loss_pct}"/></div>
            <div><label>Max Pos %</label><input id="cPos" type="number" value="${cfg.max_position_pct}"/></div>
            <div><label>Cash Buf %</label><input id="cBuf" type="number" value="${cfg.cash_buffer_pct}"/></div>
            <div><label>Min R:R</label><input id="cRr" type="number" step="0.1" value="${cfg.min_rr}"/></div>
          </div>
        </div>
      </div>

      <div class="card" style="margin-top:12px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <div class="h">Paper Trade Log (${d.trades.length}) · synced to data/journal/swingtracker-journal.md</div>
          <button class="btn-ghost" id="toggleCsv">Import CSV</button>
        </div>
        <div id="csvBox" hidden style="margin-bottom:10px">
          <textarea id="csvTxt" rows="3">symbol,direction,horizon,strategy,entry,stop,target,exit,qty,date,hour
RELIANCE,LONG,SWING,20-Day Breakout,1280,1245,1350,1342,20,2026-12-10,10</textarea>
          <button class="btn-primary" id="doImport" style="margin-top:6px">Import Trades</button>
        </div>
        <div class="tw"><table class="tbl"><thead><tr><th>Date</th><th>Symbol</th><th>Dir</th><th>Strategy</th><th>Entry</th><th>Stop</th><th>Target</th><th>Qty</th><th>P&amp;L</th><th>R</th><th>Action</th></tr></thead><tbody>
          ${d.trades.map((t) => `<tr><td>${t.date}</td><td><b>${t.symbol}</b></td><td><span class="pill ${t.direction === "LONG" ? "up" : "down"}">${t.direction}</span></td><td style="font-family:Inter">${t.strategy}</td><td>${t.entry}</td><td class="down">${t.stop}</td><td class="up">${t.target}</td><td>${t.qty}</td><td class="${cls(t.pnl_inr)}">${t.status === "CLOSED" ? fmtInr(t.pnl_inr) : "OPEN"}</td><td>${t.status === "CLOSED" ? t.r_mult + "R" : "—"}</td><td>${t.status === "OPEN" ? `<button class="btn-ghost" data-close="${t.id}" data-tp="${t.target}">Close</button>` : ""} <button class="btn-ghost" data-del="${t.id}">✕</button></td></tr>`).join("") || `<tr><td colspan="11" class="muted" style="text-align:center;padding:18px">No paper trades logged yet.</td></tr>`}
        </tbody></table></div>
      </div>

      <div class="lab-grid" style="margin-top:12px">
        <div class="card">
          <div class="h">trader-alerts · Price, Stop, Target &amp; 15:15 IST Alerts</div>
          ${(al.session_alerts || []).map((s) => `<div style="margin-top:6px;padding:6px 8px;border-radius:6px;background:var(--amber-bg);color:var(--amber);font-size:11px">${s}</div>`).join("")}
          <div class="form-row" style="margin-top:8px">
            <div><label>Symbol</label><input id="alSym" placeholder="TCS"/></div>
            <div><label>Cond</label><select id="alCond"><option value="ABOVE">ABOVE</option><option value="BELOW">BELOW</option><option value="STOP">STOP</option><option value="TARGET">TARGET</option></select></div>
            <div><label>Price ₹</label><input id="alPx" type="number" step="0.1" placeholder="4000"/></div>
          </div>
          <button class="btn-up" id="addAlBtn" style="margin-top:8px;width:100%">Add Alert</button>
          <div style="margin-top:8px;display:flex;flex-direction:column;gap:4px">
            ${(al.alerts || []).map((a) => `<div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;border-bottom:1px solid var(--line);padding:4px 0"><span><span class="pill ${a.status === "TRIGGERED" ? "up" : "blue"}">${a.status}</span> <b>${a.symbol}</b> ${a.condition} <span class="mono">₹${a.price}</span></span><button class="btn-ghost" data-del-al="${a.id}">✕</button></div>`).join("") || `<div class="muted" style="font-size:11px">No active alerts yet.</div>`}
          </div>
        </div>
        <div class="card">
          <div class="h">trader-deals · NSE Bulk &amp; Block Deals (India trader-pelosi)</div>
          <div class="muted" style="font-size:10.5px;margin:4px 0 8px">${dl.note || ""}</div>
          <div class="tw"><table class="tbl"><thead><tr><th>Symbol</th><th>Side</th><th>Client</th><th>Qty</th><th>Price</th></tr></thead><tbody>
            ${[...(dl.bulk || []), ...(dl.block || [])].slice(0, 8).map((x) => `<tr><td><b>${x.symbol}</b></td><td><span class="pill ${x.side === "BUY" ? "up" : "down"}">${x.side}</span></td><td style="font-family:Inter">${x.client}</td><td>${x.qty}</td><td>${x.price}</td></tr>`).join("") || `<tr><td colspan="5" class="muted" style="text-align:center;padding:12px">No NSE deal rows right now.</td></tr>`}
          </tbody></table></div>
        </div>
      </div>`;

    $("addAlBtn").onclick = async () => {
      if (!$("alSym").value || !$("alPx").value) return;
      await apiPost("/api/alerts", { symbol: $("alSym").value, condition: $("alCond").value, price: +$("alPx").value });
      toast("Alert added.", "ok"); renderJournal();
    };
    el.querySelectorAll("[data-del-al]").forEach((b) => (b.onclick = async () => { await fetch(`/api/alerts/${encodeURIComponent(b.dataset.delAl)}`, { method: "DELETE" }); renderJournal(); }));

    $("saveCfg").onclick = async () => {
      await apiPost("/api/risk/config", { ...cfg, capital_inr: +$("cCap").value, max_risk_pct: +$("cRisk").value, max_daily_loss_pct: +$("cDay").value, max_position_pct: +$("cPos").value, cash_buffer_pct: +$("cBuf").value, min_rr: +$("cRr").value });
      toast("Risk guardrails saved.", "ok");
    };
    $("toggleCsv").onclick = () => ($("csvBox").hidden = !$("csvBox").hidden);
    $("doImport").onclick = async () => { const r = await apiPost("/api/journal/import", { csv: $("csvTxt").value }); toast(`Imported ${r.imported} trade(s).`, "ok"); renderJournal(); };
    el.querySelectorAll("[data-close]").forEach((b) => (b.onclick = async () => { const px = prompt("Exit price (₹):", b.dataset.tp); if (!px) return; await apiPost("/api/journal/close", { id: b.dataset.close, exit: +px }); renderJournal(); }));
    el.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => { await fetch(`/api/journal/${encodeURIComponent(b.dataset.del)}`, { method: "DELETE" }); renderJournal(); }));
  }

  // Click backdrop to close modals
  ["stockModal", "ticketModal"].forEach((id) => ($(id).onclick = (e) => { if (e.target === $(id)) $(id).hidden = true; }));

  // Boot
  apiGet("/api/universe").then((r) => (S.universe = r.stocks)).catch(() => {});
  loadScan(false);
})();
