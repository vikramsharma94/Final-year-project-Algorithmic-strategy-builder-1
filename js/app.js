const TL_PAGE_SIZE = 15;
const FETCH_TIMEOUT_MS = 120000;
const BINANCE_KLINE_PAGE_LIMIT = 1000;
const DEFAULT_HISTORY_DAYS = 365;
const PAPER_STORE_VERSION = 1;
const PAPER_STORE_PREFIX = 'stratforge.paper.v1';

const PRICE_CHART_IDLE =
    '<div class="chart-loading"><div>Select a strategy and click Run Backtest to begin</div></div>';
const FETCH_SPINNER =
    '<div class="chart-loading"><div class="spinner"></div><div>Fetching data from Binance…</div></div>';

const S = {
    sym: 'BTCUSDT',
    tf: '1h',
    candles: [],
    ind: {
        ema: { on: true, fast: 9, slow: 21 },
        macd: { on: true, fast: 12, slow: 26, signal: 9 },
        rsi: { on: true, period: 14, os: 30, ob: 70 },
        bb: { on: false, period: 20, std: 2 },
    },
    risk: { sl: 2, tp: 4, rpt: 10 },
    logic: 'AND',
    mode: 'backtest',
    results: null,
    chartType: 'candlestick',
    paper: {
        running: false,
        ws: null,
        tf: '1h',
        initialBal: 100000,
        bal: 100000,
        pos: null,
        trades: [],
        candles: [],
        equity: [],
        tradeId: 0,
    },
    liveWs: null,
    marketWs: null,
    livePrice: 0,
    tickPrices: [],
};

const eqChartState = { chart: null };

const tlState = { sortKey: 'id', sortDir: 1, page: 1 };

const el = (id) => document.getElementById(id);

function purgePlotly(divId) {
    const node = typeof divId === 'string' ? el(divId) : divId;
    if (!node || !window.Plotly) return;
    try {
        Plotly.purge(node);
    } catch (_) {}
}

function setPriceChartHtml(html) {
    purgePlotly('priceChart');
    const pc = el('priceChart');
    if (pc) pc.innerHTML = html;
}

function buildBinanceKlinesUrlLegacy() {
    const rawLimit = parseInt(el('limitSel')?.value, 10);
    const limit = Math.min(1000, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 500));
    let url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(S.sym)}&interval=${encodeURIComponent(
        S.tf
    )}&limit=${limit}`;

    const ds = el('dateStart')?.value?.trim() || '';
    const de = el('dateEnd')?.value?.trim() || '';
    let startMs = ds ? Date.parse(ds) : NaN;
    let endMs = de ? Date.parse(de) : NaN;

    if (ds && !Number.isFinite(startMs)) {
        return { error: 'Start date/time is invalid. Clear the field or pick a valid date.' };
    }
    if (de && !Number.isFinite(endMs)) {
        return { error: 'End date/time is invalid. Clear the field or pick a valid date.' };
    }

    if (Number.isFinite(startMs) && Number.isFinite(endMs) && startMs > endMs) {
        const t = startMs;
        startMs = endMs;
        endMs = t;
        if (el('dateStart') && el('dateEnd')) {
            el('dateStart').value = formatDatetimeLocal(startMs);
            el('dateEnd').value = formatDatetimeLocal(endMs);
        }
        toast('Start was after end — range was swapped so time runs forward.', 'info');
    }
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && startMs === endMs) {
        endMs = startMs + timeframeToMs(S.tf) - 1;
        if (el('dateEnd')) el('dateEnd').value = formatDatetimeLocal(endMs);
        toast('Start and end were equal — adjusted to include one timeframe window.', 'info');
    }

    if (Number.isFinite(startMs)) url += `&startTime=${startMs}`;
    if (Number.isFinite(endMs)) url += `&endTime=${endMs}`;

    return { url };
}

function parseDatetimeLocal(value) {
    const raw = String(value || '').trim();
    if (!raw) return NaN;
    const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return NaN;
    const [, yy, mo, dd, hh, mm, ss = '0'] = m;
    const d = new Date(+yy, +mo - 1, +dd, +hh, +mm, +ss, 0);
    if (
        d.getFullYear() !== +yy ||
        d.getMonth() !== +mo - 1 ||
        d.getDate() !== +dd ||
        d.getHours() !== +hh ||
        d.getMinutes() !== +mm ||
        d.getSeconds() !== +ss
    ) {
        return NaN;
    }
    return d.getTime();
}

function selectedHistoryDays() {
    const raw = String(el('limitSel')?.value || `${DEFAULT_HISTORY_DAYS}d`);
    if (/^\d+d$/.test(raw)) return Math.max(1, parseInt(raw, 10));
    const oldCandleLimit = parseInt(raw, 10);
    if (Number.isFinite(oldCandleLimit)) {
        return Math.max(DEFAULT_HISTORY_DAYS, Math.ceil((oldCandleLimit * timeframeToMs(S.tf)) / 86400000));
    }
    return DEFAULT_HISTORY_DAYS;
}

function buildKlinesUrl(startMs, endMs, tf = S.tf) {
    const params = new URLSearchParams({
        symbol: S.sym,
        interval: tf,
        limit: String(BINANCE_KLINE_PAGE_LIMIT),
        startTime: String(startMs),
        endTime: String(endMs),
    });
    return `https://api.binance.com/api/v3/klines?${params.toString()}`;
}

function buildHistoricalRequest() {
    const startInput = el('dateStart');
    const endInput = el('dateEnd');
    const ds = startInput?.value?.trim() || '';
    const de = endInput?.value?.trim() || '';
    let startMs = ds ? parseDatetimeLocal(ds) : NaN;
    let endMs = de ? parseDatetimeLocal(de) : NaN;
    const now = Date.now();
    const tfMs = timeframeToMs(S.tf);
    const historyMs = selectedHistoryDays() * 86400000;

    if (ds && !Number.isFinite(startMs)) {
        return { error: 'Start date/time is invalid. Clear the field or pick a valid date.' };
    }
    if (de && !Number.isFinite(endMs)) {
        return { error: 'End date/time is invalid. Clear the field or pick a valid date.' };
    }

    if (!Number.isFinite(startMs) && !Number.isFinite(endMs)) {
        endMs = now;
        startMs = endMs - historyMs;
    } else if (Number.isFinite(startMs) && !Number.isFinite(endMs)) {
        endMs = Math.min(now, startMs + historyMs);
        if (endInput) endInput.value = formatDatetimeLocal(endMs);
    } else if (!Number.isFinite(startMs) && Number.isFinite(endMs)) {
        startMs = endMs - historyMs;
        if (startInput) startInput.value = formatDatetimeLocal(startMs);
    }

    if (startMs > now) {
        return { error: 'Start date/time is in the future. Pick a range that has market data.' };
    }
    if (endMs > now) {
        endMs = now;
        if (endInput && de) endInput.value = formatDatetimeLocal(endMs);
        toast('End date was in the future, so it was moved to the latest available time.', 'info');
    }

    if (startMs > endMs) {
        const t = startMs;
        startMs = endMs;
        endMs = t;
        if (startInput && endInput) {
            startInput.value = formatDatetimeLocal(startMs);
            endInput.value = formatDatetimeLocal(endMs);
        }
        toast('Start was after end - range was swapped so time runs forward.', 'info');
    }
    if (startMs === endMs) {
        endMs = Math.min(now, startMs + tfMs - 1);
        if (endInput) endInput.value = formatDatetimeLocal(endMs);
        toast('Start and end were equal - adjusted to include one timeframe window.', 'info');
    }

    return { startMs, endMs };
}

function formatDatetimeLocal(ms) {
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function timeframeToMs(tf) {
    const map = { '15m': 15 * 60 * 1000, '1h': 60 * 60 * 1000, '4h': 4 * 60 * 60 * 1000, '1d': 24 * 60 * 60 * 1000 };
    return map[tf] || 60 * 60 * 1000;
}

function getCapital() {
    return parseFloat(el('capInput').value) || 100000;
}

function getStrategy() {
    return {
        ind: JSON.parse(JSON.stringify(S.ind)),
        logic: S.logic,
        risk: { ...S.risk },
        capital: getCapital(),
    };
}

function toast(msg, type = 'info') {
    const w = el('toast-wrap');
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.textContent = msg;
    w.appendChild(t);
    setTimeout(() => {
        t.style.opacity = '0';
        t.style.transition = 'opacity .25s';
        setTimeout(() => t.remove(), 260);
    }, 3000);
}

function toggleInd(name) {
    S.ind[name].on = !S.ind[name].on;
    el(`tog-${name}`).classList.toggle('on', S.ind[name].on);
    el(`prm-${name}`).classList.toggle('open', S.ind[name].on);
}

const PARAM_BOUNDS = {
    ema: { fast: { min: 3, max: 50, step: 1 }, slow: { min: 10, max: 200, step: 1 } },
    macd: {
        fast: { min: 3, max: 30, step: 1 },
        slow: { min: 10, max: 60, step: 1 },
        signal: { min: 3, max: 20, step: 1 },
    },
    rsi: {
        period: { min: 5, max: 30, step: 1 },
        os: { min: 10, max: 45, step: 1 },
        ob: { min: 55, max: 90, step: 1 },
    },
    bb: { period: { min: 5, max: 50, step: 1 }, std: { min: 1, max: 4, step: 0.5 } },
};

const RISK_BOUNDS = {
    sl: { min: 0.5, max: 10, step: 0.5 },
    tp: { min: 1, max: 20, step: 0.5 },
    rpt: { min: 1, max: 25, step: 1 },
};

function clampIndicatorValue(ind, key, raw) {
    const spec = PARAM_BOUNDS[ind]?.[key];
    if (!spec) return parseFloat(raw) || 0;
    let v = parseFloat(raw);
    if (!Number.isFinite(v)) v = spec.min;
    v = Math.min(spec.max, Math.max(spec.min, v));
    if (spec.step === 0.5) {
        const steps = Math.round((v - spec.min) / spec.step);
        v = spec.min + steps * spec.step;
        v = Math.round(v * 10) / 10;
    } else {
        v = Math.round(v);
    }
    return v;
}

function clampRisk(key, raw) {
    const b = RISK_BOUNDS[key];
    let v = parseFloat(raw);
    if (!Number.isFinite(v)) v = b.min;
    v = Math.min(b.max, Math.max(b.min, v));
    const steps = Math.round((v - b.min) / b.step);
    v = b.min + steps * b.step;
    return Math.round(v * 1000) / 1000;
}

function upParam(ind, key, val) {
    const v = clampIndicatorValue(ind, key, val);
    S.ind[ind][key] = v;
    const span = el(`v-${ind}-${key}`);
    if (span) span.textContent = key === 'std' ? String(v) : String(v);
    const sl = el(`sl-${ind}-${key}`);
    if (sl) sl.value = v;
    const numIn = el(`num-${ind}-${key}`);
    if (numIn) numIn.value = v;
}

function upRisk(key, val) {
    const v = clampRisk(key, val);
    S.risk[key] = v;
    const labels = { sl: 'v-sl', tp: 'v-tp', rpt: 'v-rpt' };
    if (labels[key]) el(labels[key]).textContent = `${v.toFixed(key === 'rpt' ? 0 : 1)}%`;
    const sliders = { sl: 'sl-sl', tp: 'sl-tp', rpt: 'sl-rpt' };
    const sEl = el(sliders[key]);
    if (sEl) sEl.value = String(key === 'rpt' ? Math.round(v) : v);
    const nums = { sl: 'num-risk-sl', tp: 'num-risk-tp', rpt: 'num-risk-rpt' };
    const nEl = el(nums[key]);
    if (nEl) nEl.value = key === 'rpt' ? String(Math.round(v)) : v;
}

function setLogic(l) {
    S.logic = l;
    el('lgcAnd').classList.toggle('active', l === 'AND');
    el('lgcOr').classList.toggle('active', l === 'OR');
}

function loadPreset(p) {
    const P = {
        trend: {
            ema: { on: true, fast: 9, slow: 21 },
            macd: { on: true, fast: 12, slow: 26, signal: 9 },
            rsi: { on: false, period: 14, os: 30, ob: 70 },
            bb: { on: false, period: 20, std: 2 },
            logic: 'AND',
            sl: 2,
            tp: 4,
        },
        momentum: {
            ema: { on: false, fast: 9, slow: 21 },
            macd: { on: true, fast: 12, slow: 26, signal: 9 },
            rsi: { on: true, period: 14, os: 35, ob: 65 },
            bb: { on: false, period: 20, std: 2 },
            logic: 'AND',
            sl: 2.5,
            tp: 5,
        },
        reversal: {
            ema: { on: false, fast: 9, slow: 21 },
            macd: { on: false, fast: 12, slow: 26, signal: 9 },
            rsi: { on: true, period: 14, os: 25, ob: 75 },
            bb: { on: true, period: 20, std: 2 },
            logic: 'OR',
            sl: 1.5,
            tp: 3,
        },
        triple: {
            ema: { on: true, fast: 8, slow: 34 },
            macd: { on: true, fast: 8, slow: 21, signal: 5 },
            rsi: { on: true, period: 8, os: 40, ob: 60 },
            bb: { on: false, period: 20, std: 2 },
            logic: 'AND',
            sl: 2.5,
            tp: 5,
        },
    };
    const c = P[p];
    if (!c) return;
    ['ema', 'macd', 'rsi', 'bb'].forEach((n) => Object.assign(S.ind[n], c[n]));
    S.logic = c.logic;
    S.risk.sl = c.sl;
    S.risk.tp = c.tp;
    ['ema', 'macd', 'rsi', 'bb'].forEach((n) => {
        el(`tog-${n}`).classList.toggle('on', S.ind[n].on);
        el(`prm-${n}`).classList.toggle('open', S.ind[n].on);
    });
    const sync = (id, v) => {
        el(id).value = v;
    };
    sync('sl-ema-fast', c.ema.fast);
    sync('num-ema-fast', c.ema.fast);
    el('v-ema-fast').textContent = c.ema.fast;
    sync('sl-ema-slow', c.ema.slow);
    sync('num-ema-slow', c.ema.slow);
    el('v-ema-slow').textContent = c.ema.slow;
    sync('sl-macd-fast', c.macd.fast);
    sync('num-macd-fast', c.macd.fast);
    el('v-macd-fast').textContent = c.macd.fast;
    sync('sl-macd-slow', c.macd.slow);
    sync('num-macd-slow', c.macd.slow);
    el('v-macd-slow').textContent = c.macd.slow;
    sync('sl-macd-signal', c.macd.signal);
    sync('num-macd-signal', c.macd.signal);
    el('v-macd-signal').textContent = c.macd.signal;
    sync('sl-rsi-period', c.rsi.period);
    sync('num-rsi-period', c.rsi.period);
    el('v-rsi-period').textContent = c.rsi.period;
    sync('sl-rsi-os', c.rsi.os);
    sync('num-rsi-os', c.rsi.os);
    el('v-rsi-os').textContent = c.rsi.os;
    sync('sl-rsi-ob', c.rsi.ob);
    sync('num-rsi-ob', c.rsi.ob);
    el('v-rsi-ob').textContent = c.rsi.ob;
    sync('sl-bb-period', c.bb.period);
    sync('num-bb-period', c.bb.period);
    el('v-bb-period').textContent = c.bb.period;
    sync('sl-bb-std', c.bb.std);
    sync('num-bb-std', c.bb.std);
    el('v-bb-std').textContent = c.bb.std;
    sync('sl-sl', c.sl);
    sync('num-risk-sl', c.sl);
    el('v-sl').textContent = `${c.sl}%`;
    sync('sl-tp', c.tp);
    sync('num-risk-tp', c.tp);
    el('v-tp').textContent = `${c.tp}%`;
    sync('sl-rpt', S.risk.rpt);
    sync('num-risk-rpt', S.risk.rpt);
    el('v-rpt').textContent = `${Math.round(S.risk.rpt)}%`;
    setLogic(c.logic);
    const names = { trend: 'Trend Following', momentum: 'Momentum', reversal: 'Mean Reversion', triple: 'Triple Confluence' };
    toast(`Preset loaded: ${names[p]}`, 'info');
}

async function fetchCandlesLegacySinglePage() {
    const built = buildBinanceKlinesUrlLegacy();
    if (built.error) {
        toast(built.error, 'error');
        return false;
    }
    const { url } = built;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    try {
        const r = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
        const text = await r.text();
        if (!r.ok) {
            let msg = `HTTP ${r.status}`;
            try {
                const j = JSON.parse(text);
                if (j.msg) msg = j.msg;
            } catch (_) {
                if (text) msg += ` — ${text.slice(0, 160)}`;
            }
            toast(`Binance: ${msg}`, 'error');
            return false;
        }
        let d;
        try {
            d = JSON.parse(text);
        } catch (_) {
            toast('Binance returned non-JSON. Check VPN / network / ad-blockers.', 'error');
            return false;
        }
        if (!Array.isArray(d)) {
            toast(`Unexpected Binance response: ${typeof d}`, 'error');
            return false;
        }
        S.candles = d.map((k) => ({
            time: k[0],
            open: +k[1],
            high: +k[2],
            low: +k[3],
            close: +k[4],
            vol: +k[5],
        }));
        if (!S.candles.length) {
            toast('No candles in this window — clear dates or widen the range.', 'error');
            return false;
        }
        return true;
    } catch (e) {
        if (e.name === 'AbortError') {
            toast('Request timed out — Binance may be slow or blocked. Try clearing dates or check your network.', 'error');
        } else {
            toast(`Fetch failed: ${e.message || e}`, 'error');
        }
        return false;
    } finally {
        clearTimeout(timer);
    }
}

async function fetchCandles() {
    const built = buildHistoricalRequest();
    if (built.error) {
        toast(built.error, 'error');
        return false;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    try {
        const rows = [];
        const seen = new Set();
        const tfMs = timeframeToMs(S.tf);
        let cursor = built.startMs;

        while (cursor <= built.endMs) {
            const url = buildKlinesUrl(cursor, built.endMs, S.tf);
            const r = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
            const text = await r.text();
            if (!r.ok) {
                let msg = `HTTP ${r.status}`;
                try {
                    const j = JSON.parse(text);
                    if (j.msg) msg = j.msg;
                } catch (_) {
                    if (text) msg += ` - ${text.slice(0, 160)}`;
                }
                toast(`Binance: ${msg}`, 'error');
                return false;
            }

            let d;
            try {
                d = JSON.parse(text);
            } catch (_) {
                toast('Binance returned non-JSON. Check VPN / network / ad-blockers.', 'error');
                return false;
            }
            if (!Array.isArray(d)) {
                toast(`Unexpected Binance response: ${typeof d}`, 'error');
                return false;
            }
            if (!d.length) break;

            for (const k of d) {
                const time = +k[0];
                if (!seen.has(time)) {
                    seen.add(time);
                    rows.push(k);
                }
            }

            const lastOpen = +d[d.length - 1][0];
            const nextCursor = lastOpen + tfMs;
            if (d.length < BINANCE_KLINE_PAGE_LIMIT || nextCursor <= cursor) break;
            cursor = nextCursor;
        }

        S.candles = rows
            .sort((a, b) => +a[0] - +b[0])
            .map((k) => ({
                time: +k[0],
                open: +k[1],
                high: +k[2],
                low: +k[3],
                close: +k[4],
                vol: +k[5],
            }));
        if (!S.candles.length) {
            toast('No candles in this window - clear dates or widen the range.', 'error');
            return false;
        }
        return true;
    } catch (e) {
        if (e.name === 'AbortError') {
            toast('Request timed out - Binance may be slow or blocked. Try a smaller range or check your network.', 'error');
        } else {
            toast(`Fetch failed: ${e.message || e}`, 'error');
        }
        return false;
    } finally {
        clearTimeout(timer);
    }
}

function renderMetrics(st) {
    const { ret, wr, mdd, sharpe, total, pf, best, worst, finalBal, wins, losses, avgTradeHours } = st;
    const r = parseFloat(ret);
    el('m-ret').textContent = `${r >= 0 ? '+' : ''}${ret}%`;
    el('m-ret').className = `m-val ${r >= 0 ? 'green' : 'red'}`;
    el('m-ret-sub').textContent = `₹${parseFloat(finalBal).toLocaleString('en-IN', { maximumFractionDigits: 0 })} final`;
    const w = parseFloat(wr);
    el('m-wr').textContent = `${wr}%`;
    el('m-wr').className = `m-val ${w >= 50 ? 'green' : 'red'}`;
    el('m-wr-sub').textContent = `${wins}W / ${losses}L`;
    const dd = parseFloat(mdd);
    el('m-dd').textContent = `-${mdd}%`;
    el('m-dd').className = `m-val ${dd < 10 ? 'green' : dd < 20 ? 'yellow' : 'red'}`;
    const sh = parseFloat(sharpe);
    el('m-sh').textContent = sharpe;
    el('m-sh').className = `m-val ${sh >= 1 ? 'green' : sh >= 0 ? 'yellow' : 'red'}`;
    el('m-tr').textContent = total;
    el('m-tr-sub').textContent = `${wins} wins, ${losses} losses`;
    const durEl = el('m-dur');
    if (durEl) {
        durEl.textContent = avgTradeHours != null ? `${avgTradeHours.toFixed(2)}h` : '—';
        durEl.className = 'm-val cyan';
    }
    const p = parseFloat(pf);
    el('m-pf').textContent = pf;
    el('m-pf').className = `m-val ${p >= 1.5 ? 'green' : p >= 1 ? 'yellow' : 'red'}`;
    el('m-bt').textContent = `+${best}%`;
    el('m-wt').textContent = `${worst}%`;

    const hs = Math.round(
        Math.min(w / 100, 1) * 30 + Math.min(Math.max(sh / 3, 0), 1) * 30 + Math.max(1 - dd / 30, 0) * 40
    );
    const hc = hs >= 70 ? '#00e676' : hs >= 40 ? '#fbbf24' : '#ff4560';
    el('healthRing').style.background = `conic-gradient(${hc} ${hs}%,#141e2e ${hs}%)`;
    el('healthRing').style.color = hc;
    el('healthRing').textContent = hs;
    el('healthTitle').textContent =
        hs >= 70 ? 'Strong Strategy ✓' : hs >= 40 ? 'Moderate Strategy' : 'Weak Strategy — Refine Parameters';
    el('healthDesc').textContent = `Score: ${hs}/100  ·  Win Rate ${wr}%  ·  Sharpe ${sharpe}  ·  Max DD -${mdd}%`;

    el('metricsSec').style.display = 'block';
    el('bottomRow').style.display = 'grid';
}

function compareTrade(a, b, key) {
    const va = a[key];
    const vb = b[key];
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    if (typeof va === 'string' && typeof vb === 'string') return va.localeCompare(vb);
    return va - vb;
}

function sortedTrades(trades) {
    const { sortKey, sortDir } = tlState;
    return [...trades].sort((a, b) => sortDir * compareTrade(a, b, sortKey));
}

function renderTradeLog(trades, resetPage = true, paperRows = false) {
    if (!trades || !trades.length) {
        el('tlBody').innerHTML = '';
        el('tlCount').textContent = '0 trades';
        el('tlPageInfo').textContent = '';
        el('tlPrev').disabled = true;
        el('tlNext').disabled = true;
        return;
    }
    if (resetPage) tlState.page = 1;
    const sorted = sortedTrades(trades);
    const total = sorted.length;
    const pages = Math.max(1, Math.ceil(total / TL_PAGE_SIZE));
    if (tlState.page > pages) tlState.page = pages;
    const start = (tlState.page - 1) * TL_PAGE_SIZE;
    const slice = sorted.slice(start, start + TL_PAGE_SIZE);
    el('tlCount').textContent = `${total} trades${paperRows ? ' (paper)' : ''}`;
    el('tlPageInfo').textContent = `Page ${tlState.page} / ${pages}`;
    el('tlPrev').disabled = tlState.page <= 1;
    el('tlNext').disabled = tlState.page >= pages;
    const rowPre = paperRows ? 'paper-row ' : '';
    el('tlBody').innerHTML = slice
        .map(
            (t) => `
        <tr class="${rowPre}${t.result.toLowerCase()}">
            <td>${t.id}</td>
            <td>${t.entryTime}</td>
            <td>${t.exitTime}</td>
            <td>$${t.entry.toLocaleString('en-US', { maximumFractionDigits: 2 })}</td>
            <td>$${t.exit.toLocaleString('en-US', { maximumFractionDigits: 2 })}</td>
            <td class="pnl-col">${t.pct >= 0 ? '+' : ''}${t.pct.toFixed(2)}%</td>
            <td><span class="badge ${t.result.toLowerCase()}">${t.result}</span></td>
            <td>${t.reason}</td>
        </tr>`
        )
        .join('');
}

function wireTradeLogSorting(tradesGetter, isPaperGetter) {
    document.querySelectorAll('#tradeTableHead th[data-sort]').forEach((th) => {
        th.addEventListener('click', () => {
            const key = th.getAttribute('data-sort');
            if (tlState.sortKey === key) tlState.sortDir *= -1;
            else {
                tlState.sortKey = key;
                tlState.sortDir = key === 'id' ? -1 : 1;
            }
            document.querySelectorAll('#tradeTableHead th').forEach((h) => h.classList.remove('sorted'));
            th.classList.add('sorted');
            renderTradeLog(tradesGetter(), false, isPaperGetter());
        });
    });
    el('tlPrev').addEventListener('click', () => {
        if (tlState.page > 1) {
            tlState.page--;
            renderTradeLog(tradesGetter(), false, isPaperGetter());
        }
    });
    el('tlNext').addEventListener('click', () => {
        tlState.page++;
        renderTradeLog(tradesGetter(), false, isPaperGetter());
    });
}

function exportPDF() {
    exportStratForgePDF(S.results, {
        sym: S.sym,
        tf: S.tf,
        ind: S.ind,
        risk: S.risk,
        logic: S.logic,
    }, getCapital);
}

function onPaperMarkLegacy(price) {
    if (!S.paper.running || !S.paper.pos) return;
    const pnlP = ((price - S.paper.pos.entry) / S.paper.pos.entry) * 100;
    const pnlA = S.paper.bal * (S.risk.rpt / 100) * (pnlP / 100);
    el('posMark').textContent = `$${price.toFixed(2)}`;
    el('posUnrPnl').textContent = `Unrealized: ${pnlA >= 0 ? '+' : ''}₹${Math.abs(pnlA).toLocaleString('en-IN', { maximumFractionDigits: 0 })} (${pnlP >= 0 ? '+' : ''}${pnlP.toFixed(2)}%)`;
    el('posUnrPnl').className = `pos-pnl ${pnlA >= 0 ? 'pos' : 'neg'}`;
}

let liveOverlayRaf = null;
let liveOverlayPrice = null;
function onChartLivePriceLegacy(price) {
    liveOverlayPrice = price;
    if (liveOverlayRaf) return;
    liveOverlayRaf = requestAnimationFrame(() => {
        liveOverlayRaf = null;
        if (S.mode === 'backtest') updateLivePriceOnPriceChart(liveOverlayPrice, S.tf);
    });
}

async function startPaperLegacy() {
    const ptf = el('paperTfSel').value;
    S.paper.bal = getCapital();
    S.paper.pos = null;
    S.paper.trades = [];
    S.paper.tradeId = 0;
    S.paper.equity = [{ x: new Date(), y: S.paper.bal }];
    try {
        const r = await fetch(`https://api.binance.com/api/v3/klines?symbol=${S.sym}&interval=${ptf}&limit=200`);
        const d = await r.json();
        S.paper.candles = d.map((k) => ({
            time: +k[0],
            open: +k[1],
            high: +k[2],
            low: +k[3],
            close: +k[4],
        }));
    } catch (e) {
        toast('Failed to load warmup data', 'error');
        return;
    }
    S.paper.running = true;
    el('paperIntLbl').textContent = String(ptf).toUpperCase();
    tlState.page = 1;
    renderTradeLog([], true, true);
    el('bottomRow').style.display = 'grid';
    el('metricsSec').style.display = 'none';
    renderEquity(S.paper.equity, eqChartState);
    updatePaperUI();
    if (S.paper.ws) S.paper.ws.close();
    S.paper.ws = new WebSocket(`wss://stream.binance.com:9443/ws/${S.sym.toLowerCase()}@kline_${ptf}`);
    S.paper.ws.onmessage = (e) => {
        const { k } = JSON.parse(e.data);
        if (k.x) {
            S.paper.candles.push({
                time: +k.t,
                open: +k.o,
                high: +k.h,
                low: +k.l,
                close: +k.c,
            });
            if (S.paper.candles.length > 400) S.paper.candles.shift();
            processPaperCandle();
        }
    };
    S.paper.ws.onerror = () => {
        toast('Paper trading feed error', 'error');
        stopPaper();
    };
    toast(`Paper trading started on ${ptf} — waiting for candle close...`, 'success');
}

function processPaperCandleLegacy() {
    const cv = S.paper.candles;
    const st = getStrategy();
    const ind = buildIndicators(cv, st.ind);
    const i = cv.length - 1;
    if (i < 2) return;
    const c = cv[i];
    const slPct = st.risk.sl / 100;
    const tpPct = st.risk.tp / 100;
    const slP = S.paper.pos ? S.paper.pos.entry * (1 - slPct) : 0;
    const tpP = S.paper.pos ? S.paper.pos.entry * (1 + tpPct) : 0;

    if (S.paper.pos) {
        let ex = null;
        let reason = '';
        if (c.low <= slP) {
            ex = slP;
            reason = 'Stop Loss';
        } else if (c.high >= tpP) {
            ex = tpP;
            reason = 'Take Profit';
        } else if (checkExit(ind, i, cv, st.ind, st.logic)) {
            ex = c.close;
            reason = 'Signal Exit';
        }
        if (ex != null) {
            const pct = (ex - S.paper.pos.entry) / S.paper.pos.entry;
            const amt = S.paper.bal * (st.risk.rpt / 100) * pct;
            S.paper.bal += amt;
            S.paper.tradeId += 1;
            const trade = {
                id: S.paper.tradeId,
                entryTs: S.paper.pos.time,
                exitTs: c.time,
                entryTime: new Date(S.paper.pos.time).toLocaleString('en-IN', {
                    month: 'short',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                }),
                exitTime: new Date(c.time).toLocaleString('en-IN', {
                    month: 'short',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                }),
                entry: S.paper.pos.entry,
                exit: ex,
                pct: pct * 100,
                amt,
                result: amt >= 0 ? 'WIN' : 'LOSS',
                reason,
            };
            S.paper.trades.push(trade);
            S.paper.equity.push({ x: new Date(c.time), y: S.paper.bal });
            appendPaperEquityPoint(eqChartState, { x: new Date(c.time), y: S.paper.bal });
            S.paper.pos = null;
            el('posCard').style.display = 'none';
            tlState.page = Math.max(1, Math.ceil(S.paper.trades.length / TL_PAGE_SIZE));
            renderTradeLog(S.paper.trades, false, true);
            toast(`Trade closed: ${amt >= 0 ? '+' : ''}₹${Math.abs(amt).toFixed(0)} (${reason})`, amt >= 0 ? 'success' : 'error');
        }
    } else if (checkEntry(ind, i, cv, st.ind, st.logic)) {
        const p = c.close;
        S.paper.pos = { entry: p, time: c.time };
        el('posCard').style.display = 'block';
        el('posEntry').textContent = `$${p.toFixed(2)}`;
        el('posSL').textContent = `$${(p * (1 - slPct)).toFixed(2)}`;
        el('posTP').textContent = `$${(p * (1 + tpPct)).toFixed(2)}`;
        const mark = S.livePrice || p;
        el('posMark').textContent = `$${mark.toFixed(2)}`;
        toast(`LONG entry @ $${p.toFixed(2)}`, 'info');
    }
    updatePaperUI();
}

function updatePaperUILegacy() {
    const init = getCapital();
    const pnl = S.paper.bal - init;
    const wins = S.paper.trades.filter((t) => t.result === 'WIN').length;
    el('paperBal').textContent = `₹${S.paper.bal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
    el('paperPnl').textContent = `${pnl >= 0 ? '+' : ''}₹${Math.abs(pnl).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
    el('paperPnl').style.color = pnl >= 0 ? 'var(--green)' : 'var(--red)';
    el('paperWR').textContent = S.paper.trades.length ? `${((wins / S.paper.trades.length) * 100).toFixed(0)}%` : '—';
    el('paperTrades').textContent = S.paper.trades.length;
}

function stopPaperLegacy() {
    S.paper.running = false;
    if (S.paper.ws) {
        S.paper.ws.close();
        S.paper.ws = null;
    }
    S.paper.pos = null;
    el('posCard').style.display = 'none';
    toast('Paper trading stopped', 'info');
    el('runBtn').textContent = '▶ START PAPER TRADING';
    el('runBtn').className = 'run-btn paper';
    if (S.results) {
        tlState.sortKey = 'id';
        tlState.sortDir = -1;
        renderTradeLog(S.results.trades, true, false);
    }
}

function paperTf() {
    return el('paperTfSel')?.value || S.paper.tf || S.tf;
}

function paperStorageKey(tf = paperTf()) {
    return `${PAPER_STORE_PREFIX}.${S.sym}.${tf}`;
}

function readPaperState(tf = paperTf()) {
    try {
        const raw = localStorage.getItem(paperStorageKey(tf));
        if (!raw) return null;
        const saved = JSON.parse(raw);
        if (saved?.version !== PAPER_STORE_VERSION || saved.sym !== S.sym || saved.tf !== tf) return null;
        return saved;
    } catch (_) {
        return null;
    }
}

function savePaperState() {
    try {
        const tf = S.paper.tf || paperTf();
        localStorage.setItem(
            paperStorageKey(tf),
            JSON.stringify({
                version: PAPER_STORE_VERSION,
                sym: S.sym,
                tf,
                initialBal: S.paper.initialBal,
                bal: S.paper.bal,
                pos: S.paper.pos,
                trades: S.paper.trades,
                equity: S.paper.equity.map((p) => ({ x: +new Date(p.x), y: p.y })),
                tradeId: S.paper.tradeId,
                updatedAt: Date.now(),
            })
        );
    } catch (_) {}
}

function applyPaperState(saved) {
    if (!saved) return false;
    S.paper.tf = saved.tf;
    S.paper.initialBal = Number(saved.initialBal) || getCapital();
    S.paper.bal = Number(saved.bal) || S.paper.initialBal;
    S.paper.pos = saved.pos || null;
    S.paper.trades = Array.isArray(saved.trades) ? saved.trades : [];
    S.paper.tradeId = Number(saved.tradeId) || S.paper.trades.length;
    S.paper.equity = Array.isArray(saved.equity) && saved.equity.length
        ? saved.equity.map((p) => ({ x: new Date(p.x), y: Number(p.y) || S.paper.bal }))
        : [{ x: new Date(), y: S.paper.bal }];
    return true;
}

function paperTradeMarkers() {
    return {
        buy: {
            x: S.paper.trades.map((t) => new Date(t.entryTs)),
            y: S.paper.trades.map((t) => t.entry),
        },
        sell: {
            x: S.paper.trades.map((t) => new Date(t.exitTs)),
            y: S.paper.trades.map((t) => t.exit),
        },
    };
}

let paperChartRaf = null;
function renderPaperChartsSoon() {
    if (paperChartRaf) return;
    paperChartRaf = requestAnimationFrame(() => {
        paperChartRaf = null;
        if (!S.paper.candles.length) return;
        const ind = buildIndicators(S.paper.candles, S.ind);
        renderPriceChart(S.paper.candles, ind, paperTradeMarkers(), S.sym, S.paper.tf, S.ind, S.chartType);
        renderSubCharts(S.paper.candles, ind, S.ind);
        if (Number.isFinite(S.livePrice) && S.livePrice > 0) updateLivePriceOnPriceChart(S.livePrice, S.paper.tf);
    });
}

function upsertPaperCandle(candle) {
    const last = S.paper.candles.at(-1);
    if (last && last.time === candle.time) {
        Object.assign(last, candle);
    } else {
        S.paper.candles.push(candle);
    }
    if (S.paper.candles.length > 1500) S.paper.candles.splice(0, S.paper.candles.length - 1500);
}

function showPaperPosition() {
    if (!S.paper.pos) {
        el('posCard').style.display = 'none';
        return;
    }
    const slPct = S.risk.sl / 100;
    const tpPct = S.risk.tp / 100;
    const p = S.paper.pos.entry;
    el('posCard').style.display = 'block';
    el('posEntry').textContent = `$${p.toFixed(2)}`;
    el('posSL').textContent = `$${(p * (1 - slPct)).toFixed(2)}`;
    el('posTP').textContent = `$${(p * (1 + tpPct)).toFixed(2)}`;
    el('posMark').textContent = `$${(S.livePrice || p).toFixed(2)}`;
}

function closePaperPosition(exitPrice, exitTime, reason) {
    if (!S.paper.pos) return false;
    const st = getStrategy();
    const pct = (exitPrice - S.paper.pos.entry) / S.paper.pos.entry;
    const amt = S.paper.bal * (st.risk.rpt / 100) * pct;
    S.paper.bal += amt;
    S.paper.tradeId += 1;
    const trade = {
        id: S.paper.tradeId,
        entryTs: S.paper.pos.time,
        exitTs: exitTime,
        entryTime: new Date(S.paper.pos.time).toLocaleString('en-IN', {
            month: 'short',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        }),
        exitTime: new Date(exitTime).toLocaleString('en-IN', {
            month: 'short',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        }),
        entry: S.paper.pos.entry,
        exit: exitPrice,
        pct: pct * 100,
        amt,
        result: amt >= 0 ? 'WIN' : 'LOSS',
        reason,
    };
    S.paper.trades.push(trade);
    S.paper.equity.push({ x: new Date(exitTime), y: S.paper.bal });
    S.paper.pos = null;
    showPaperPosition();
    tlState.page = Math.max(1, Math.ceil(S.paper.trades.length / TL_PAGE_SIZE));
    renderTradeLog(S.paper.trades, false, true);
    if (eqChartState.chart) appendPaperEquityPoint(eqChartState, { x: new Date(exitTime), y: S.paper.bal });
    else renderEquity(S.paper.equity, eqChartState);
    updatePaperUI();
    savePaperState();
    renderPaperChartsSoon();
    toast(`Trade closed: ${amt >= 0 ? '+' : ''}₹${Math.abs(amt).toFixed(0)} (${reason})`, amt >= 0 ? 'success' : 'error');
    return true;
}

function checkPaperLiveExit(price, time) {
    if (!S.paper.running || !S.paper.pos) return false;
    const slP = S.paper.pos.entry * (1 - S.risk.sl / 100);
    const tpP = S.paper.pos.entry * (1 + S.risk.tp / 100);
    if (price <= slP) return closePaperPosition(slP, time, 'Live Stop Loss');
    if (price >= tpP) return closePaperPosition(tpP, time, 'Live Take Profit');
    return false;
}

function onPaperMark(price) {
    if (!S.paper.running || !S.paper.pos) return;
    const pnlP = ((price - S.paper.pos.entry) / S.paper.pos.entry) * 100;
    const pnlA = S.paper.bal * (S.risk.rpt / 100) * (pnlP / 100);
    el('posMark').textContent = `$${price.toFixed(2)}`;
    el('posUnrPnl').textContent = `Unrealized: ${pnlA >= 0 ? '+' : ''}₹${Math.abs(pnlA).toLocaleString('en-IN', { maximumFractionDigits: 0 })} (${pnlP >= 0 ? '+' : ''}${pnlP.toFixed(2)}%)`;
    el('posUnrPnl').className = `pos-pnl ${pnlA >= 0 ? 'pos' : 'neg'}`;
    checkPaperLiveExit(price, Date.now());
}

function onChartLivePrice(price) {
    liveOverlayPrice = price;
    if (liveOverlayRaf) return;
    liveOverlayRaf = requestAnimationFrame(() => {
        liveOverlayRaf = null;
        if (S.mode === 'backtest' || (S.mode === 'paper' && S.paper.running)) {
            updateLivePriceOnPriceChart(liveOverlayPrice, S.mode === 'paper' ? S.paper.tf : S.tf);
        }
    });
}

async function startPaper() {
    const ptf = paperTf();
    S.paper.tf = ptf;
    S.paper.candles = [];
    const saved = readPaperState(ptf);
    if (!applyPaperState(saved)) {
        S.paper.initialBal = getCapital();
        S.paper.bal = S.paper.initialBal;
        S.paper.pos = null;
        S.paper.trades = [];
        S.paper.tradeId = 0;
        S.paper.equity = [{ x: new Date(), y: S.paper.bal }];
    }

    try {
        const warmupEnd = Date.now();
        const warmupStart = warmupEnd - Math.max(1000 * timeframeToMs(ptf), 30 * 86400000);
        const r = await fetch(buildKlinesUrl(warmupStart, warmupEnd, ptf), { cache: 'no-store' });
        const d = await r.json();
        if (!Array.isArray(d)) throw new Error('Bad warmup response');
        const byTime = new Map(S.paper.candles.map((c) => [c.time, c]));
        d.forEach((k) => {
            byTime.set(+k[0], {
                time: +k[0],
                open: +k[1],
                high: +k[2],
                low: +k[3],
                close: +k[4],
            });
        });
        S.paper.candles = [...byTime.values()].sort((a, b) => a.time - b.time).slice(-1500);
    } catch (e) {
        toast('Failed to load warmup data', 'error');
        return false;
    }

    S.paper.running = true;
    el('paperIntLbl').textContent = String(ptf).toUpperCase();
    tlState.page = 1;
    renderTradeLog(S.paper.trades, true, true);
    el('bottomRow').style.display = 'grid';
    el('metricsSec').style.display = 'none';
    renderEquity(S.paper.equity, eqChartState);
    updatePaperUI();
    showPaperPosition();
    renderPaperChartsSoon();
    savePaperState();

    if (S.paper.ws) S.paper.ws.close();
    S.paper.ws = new WebSocket(`wss://stream.binance.com:9443/ws/${S.sym.toLowerCase()}@kline_${ptf}`);
    S.paper.ws.onmessage = (e) => {
        const { k } = JSON.parse(e.data);
        const candle = {
            time: +k.t,
            open: +k.o,
            high: +k.h,
            low: +k.l,
            close: +k.c,
        };
        upsertPaperCandle(candle);
        checkPaperLiveExit(candle.close, +k.T || Date.now());
        renderPaperChartsSoon();
        if (k.x) processPaperCandle();
    };
    S.paper.ws.onerror = () => {
        toast('Paper trading feed error', 'error');
        stopPaper();
    };
    toast(`Paper trading started on ${ptf} - live prices will update local paper records.`, 'success');
    return true;
}

function processPaperCandle() {
    const cv = S.paper.candles;
    const st = getStrategy();
    const ind = buildIndicators(cv, st.ind);
    const i = cv.length - 1;
    if (i < 2) return;
    const c = cv[i];
    const slPct = st.risk.sl / 100;
    const tpPct = st.risk.tp / 100;

    if (S.paper.pos) {
        const slP = S.paper.pos.entry * (1 - slPct);
        const tpP = S.paper.pos.entry * (1 + tpPct);
        if (c.low <= slP) closePaperPosition(slP, c.time, 'Stop Loss');
        else if (c.high >= tpP) closePaperPosition(tpP, c.time, 'Take Profit');
        else if (checkExit(ind, i, cv, st.ind, st.logic)) closePaperPosition(c.close, c.time, 'Signal Exit');
    } else if (checkEntry(ind, i, cv, st.ind, st.logic)) {
        const p = c.close;
        S.paper.pos = { entry: p, time: c.time };
        showPaperPosition();
        updatePaperUI();
        savePaperState();
        renderPaperChartsSoon();
        toast(`LONG entry @ $${p.toFixed(2)}`, 'info');
    }
}

function updatePaperUI() {
    const init = S.paper.initialBal || getCapital();
    const pnl = S.paper.bal - init;
    const wins = S.paper.trades.filter((t) => t.result === 'WIN').length;
    el('paperBal').textContent = `₹${S.paper.bal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
    el('paperPnl').textContent = `${pnl >= 0 ? '+' : ''}₹${Math.abs(pnl).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
    el('paperPnl').style.color = pnl >= 0 ? 'var(--green)' : 'var(--red)';
    el('paperWR').textContent = S.paper.trades.length ? `${((wins / S.paper.trades.length) * 100).toFixed(0)}%` : '—';
    el('paperTrades').textContent = S.paper.trades.length;
    el('paperIntLbl').textContent = String(S.paper.tf || paperTf()).toUpperCase();
}

function stopPaper() {
    S.paper.running = false;
    if (S.paper.ws) {
        S.paper.ws.close();
        S.paper.ws = null;
    }
    savePaperState();
    el('posCard').style.display = 'none';
    toast('Paper trading stopped - local paper data saved', 'info');
    el('runBtn').textContent = '▶ START PAPER TRADING';
    el('runBtn').className = 'run-btn paper';
    if (S.results) {
        tlState.sortKey = 'id';
        tlState.sortDir = -1;
        renderTradeLog(S.results.trades, true, false);
    }
}

async function handleRun() {
    if (S.mode === 'backtest') {
        await doBacktest();
    } else if (S.paper.running) {
        stopPaper();
    } else {
        const started = await startPaper();
        if (!started) return;
        el('runBtn').textContent = '⏹ STOP PAPER TRADING';
        el('runBtn').className = 'run-btn stop';
    }
}

async function doBacktest() {
    const btn = el('runBtn');
    btn.disabled = true;
    try {
        btn.textContent = '⟳ FETCHING DATA...';
        setPriceChartHtml(FETCH_SPINNER);

        const ok = await fetchCandles();
        if (!ok) {
            setPriceChartHtml(PRICE_CHART_IDLE);
            return;
        }

        btn.textContent = '⟳ RUNNING BACKTEST...';
        await new Promise((r) => setTimeout(r, 10));

        const res = runBacktest(S.candles, getStrategy());
        if (!res) {
            toast('No trades generated. Try switching to OR logic or adjust indicator settings.', 'error');
            setPriceChartHtml(
                '<div class="chart-loading"><div>No trades generated — try adjusting parameters or use OR logic</div></div>'
            );
            return;
        }

        purgePlotly('priceChart');
        purgePlotly('macdChart');
        purgePlotly('rsiChart');
        el('priceChart').innerHTML = '';

        S.results = res;
        renderPriceChart(S.candles, res.ind, res.markers, S.sym, S.tf, S.ind, S.chartType);
        if (Number.isFinite(S.livePrice) && S.livePrice > 0) updateLivePriceOnPriceChart(S.livePrice, S.tf);
        renderSubCharts(S.candles, res.ind, S.ind);
        renderMetrics(res.stats);
        tlState.sortKey = 'id';
        tlState.sortDir = -1;
        renderTradeLog(res.trades, true, false);
        renderEquity(res.equity, eqChartState);
        toast(
            `Backtest complete: ${res.stats.total} trades · ${res.stats.wr}% win rate · ${res.stats.ret}% return`,
            'success'
        );
    } catch (e) {
        console.error(e);
        toast(`Backtest error: ${e.message || e}`, 'error');
        setPriceChartHtml(PRICE_CHART_IDLE);
    } finally {
        btn.disabled = false;
        btn.textContent = '▶ RUN BACKTEST';
    }
}

function setMode(mode) {
    S.mode = mode;
    el('modeBacktest').classList.toggle('active', mode === 'backtest');
    el('modePaper').classList.toggle('active', mode === 'paper');
    const btn = el('runBtn');
    if (mode === 'paper') {
        if (S.paper.running) stopPaper();
        const allowed = ['15m', '1h', '1d'];
        if (allowed.includes(S.tf) && el('paperTfSel')) el('paperTfSel').value = S.tf;
        btn.textContent = '▶ START PAPER TRADING';
        btn.className = 'run-btn paper';
        el('paperLivePanel').classList.add('show');
        el('paperTfRow').style.display = 'flex';
        const saved = readPaperState(el('paperTfSel')?.value || S.tf);
        if (saved && applyPaperState(saved)) {
            updatePaperUI();
            renderTradeLog(S.paper.trades, true, true);
            if (S.paper.equity.length) renderEquity(S.paper.equity, eqChartState);
        }
    } else {
        if (S.paper.running) stopPaper();
        btn.textContent = '▶ RUN BACKTEST';
        btn.className = 'run-btn';
        el('paperLivePanel').classList.remove('show');
        el('paperTfRow').style.display = 'none';
    }
}

async function loadDefaultCandles() {
    console.log('Loading default candles...');
    const ok = await fetchCandles();
    if (!ok) {
        console.log('Failed to fetch candles');
        return;
    }
    console.log('Fetched candles:', S.candles.length);
    const ind = buildIndicators(S.candles, S.ind);
    renderPriceChart(S.candles, ind, [], S.sym, S.tf, S.ind, S.chartType);
    renderSubCharts(S.candles, ind, S.ind);
    toast('Default candles loaded. Adjust parameters and run backtest.', 'info');
}

function toggleChartType() {
    S.chartType = S.chartType === 'candlestick' ? 'line' : 'candlestick';
    el('chartTypeBtn').textContent = S.chartType === 'candlestick' ? 'CANDLE' : 'LINE';
    if (S.candles.length) {
        const ind = S.results ? S.results.ind : buildIndicators(S.candles, S.ind);
        const markers = S.results ? S.results.markers : [];
        renderPriceChart(S.candles, ind, markers, S.sym, S.tf, S.ind, S.chartType);
    }
}

window.addEventListener('DOMContentLoaded', async () => {
    const allowedPaperTfs = ['15m', '1h', '1d'];
    if (allowedPaperTfs.includes(S.tf) && el('paperTfSel')) {
        el('paperTfSel').value = S.tf;
        el('paperIntLbl').textContent = String(S.tf).toUpperCase();
    }
    const tradesForTable = () => {
        if (S.paper.running) return S.paper.trades;
        if (S.results) return S.results.trades;
        return [];
    };
    const paperRowsActive = () => S.paper.running === true;
    wireTradeLogSorting(tradesForTable, paperRowsActive);

    el('modeBacktest').onclick = () => setMode('backtest');
    el('modePaper').onclick = () => setMode('paper');
    el('paperTfSel')?.addEventListener('change', () => {
        S.paper.tf = paperTf();
        el('paperIntLbl').textContent = String(S.paper.tf).toUpperCase();
        if (S.paper.running) {
            stopPaper();
            toast(`Paper interval changed to ${S.paper.tf}. Start paper trading again to reconnect.`, 'info');
            return;
        }
        const saved = readPaperState(S.paper.tf);
        if (saved && applyPaperState(saved)) {
            updatePaperUI();
            renderTradeLog(S.paper.trades, true, true);
            if (S.paper.equity.length) renderEquity(S.paper.equity, eqChartState);
        }
    });

    document.querySelectorAll('#symBtns .nav-btn').forEach((b) => {
        b.onclick = () => {
            document.querySelectorAll('#symBtns .nav-btn').forEach((x) => x.classList.remove('active'));
            b.classList.add('active');
            S.sym = b.dataset.sym;
            startLiveFeed(S, onPaperMark, onChartLivePrice);
            if (S.mode === 'paper' && !S.paper.running) {
                const saved = readPaperState(paperTf());
                if (saved && applyPaperState(saved)) {
                    updatePaperUI();
                    renderTradeLog(S.paper.trades, true, true);
                    if (S.paper.equity.length) renderEquity(S.paper.equity, eqChartState);
                }
            }
        };
    });

    document.querySelectorAll('#tfBtns .nav-btn').forEach((b) => {
        b.onclick = () => {
            document.querySelectorAll('#tfBtns .nav-btn').forEach((x) => x.classList.remove('active'));
            b.classList.add('active');
            S.tf = b.dataset.tf;
            const allowed = ['15m', '1h', '1d'];
            if (allowed.includes(S.tf) && el('paperTfSel')) {
                el('paperTfSel').value = S.tf;
                el('paperIntLbl').textContent = String(S.tf).toUpperCase();
            }
            if (S.mode === 'paper' && S.paper.running) {
                stopPaper();
                toast(`Timeframe changed to ${S.tf}. Start paper trading again to use new interval.`, 'info');
            } else if (S.mode === 'paper') {
                const saved = readPaperState(paperTf());
                if (saved && applyPaperState(saved)) {
                    updatePaperUI();
                    renderTradeLog(S.paper.trades, true, true);
                    if (S.paper.equity.length) renderEquity(S.paper.equity, eqChartState);
                }
            }
        };
    });

    const clearDates = el('btnClearDates');
    if (clearDates) {
        clearDates.addEventListener('click', () => {
            const a = el('dateStart');
            const b = el('dateEnd');
            if (a) a.value = '';
            if (b) b.value = '';
            toast('Date range cleared — will load latest candles.', 'info');
        });
    }

    startLiveFeed(S, onPaperMark, onChartLivePrice);
    await loadDefaultCandles();
    toast('StratForge ready. Pick a preset or build your own strategy, then click Run Backtest.', 'info');
});
