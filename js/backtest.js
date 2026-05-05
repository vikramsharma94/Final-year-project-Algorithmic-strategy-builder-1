/**
 * Signal evaluation + backtest loop (shared semantics with paper trading).
 */

function buildIndicators(candles, indCfg) {
    const closes = candles.map((c) => c.close);
    const out = {};
    if (indCfg.ema.on) {
        out.ema = {
            fast: calculateEMA(closes, indCfg.ema.fast),
            slow: calculateEMA(closes, indCfg.ema.slow),
        };
    }
    if (indCfg.macd.on) {
        const m = calculateMACD(closes, indCfg.macd.fast, indCfg.macd.slow, indCfg.macd.signal);
        out.macd = { ml: m.macdLine, sl: m.signalLine, hist: m.histogram };
    }
    if (indCfg.rsi.on) {
        out.rsi = calculateRSI(closes, indCfg.rsi.period);
    }
    if (indCfg.bb.on) {
        const bb = calculateBollingerBands(closes, indCfg.bb.period, indCfg.bb.std);
        out.bb = { up: bb.upper, mid: bb.middle, lo: bb.lower };
    }
    return out;
}

function checkEntry(ind, i, candles, indCfg, logic) {
    const sigs = [];
    if (indCfg.ema.on && ind.ema) {
        const { fast, slow } = ind.ema;
        if (fast[i] != null && slow[i] != null && fast[i - 1] != null && slow[i - 1] != null) {
            sigs.push(fast[i] > slow[i] && fast[i - 1] <= slow[i - 1]);
        }
    }
    if (indCfg.macd.on && ind.macd) {
        const { hist } = ind.macd;
        if (hist[i] != null && hist[i - 1] != null) {
            sigs.push(hist[i] > 0 && hist[i - 1] <= 0);
        }
    }
    if (indCfg.rsi.on && ind.rsi) {
        const r = ind.rsi;
        if (r[i] != null && r[i - 1] != null) {
            sigs.push(r[i] > indCfg.rsi.os && r[i - 1] <= indCfg.rsi.os);
        }
    }
    if (indCfg.bb.on && ind.bb) {
        const { lo } = ind.bb;
        if (lo[i] != null && lo[i - 1] != null) {
            sigs.push(candles[i - 1].close < lo[i - 1] && candles[i].close >= lo[i]);
        }
    }
    if (!sigs.length) return false;
    return logic === 'AND' ? sigs.every(Boolean) : sigs.some(Boolean);
}

function checkExit(ind, i, candles, indCfg, logic) {
    const sigs = [];
    if (indCfg.ema.on && ind.ema) {
        const { fast, slow } = ind.ema;
        if (fast[i] != null && slow[i] != null && fast[i - 1] != null && slow[i - 1] != null) {
            sigs.push(fast[i] < slow[i] && fast[i - 1] >= slow[i - 1]);
        }
    }
    if (indCfg.macd.on && ind.macd) {
        const { hist } = ind.macd;
        if (hist[i] != null && hist[i - 1] != null) {
            sigs.push(hist[i] < 0 && hist[i - 1] >= 0);
        }
    }
    if (indCfg.rsi.on && ind.rsi) {
        const r = ind.rsi;
        if (r[i] != null && r[i - 1] != null) {
            sigs.push(r[i] < indCfg.rsi.ob && r[i - 1] >= indCfg.rsi.ob);
        }
    }
    if (indCfg.bb.on && ind.bb) {
        const { up } = ind.bb;
        if (up[i] != null && up[i - 1] != null) {
            sigs.push(candles[i - 1].close > up[i - 1] && candles[i].close <= up[i]);
        }
    }
    if (!sigs.length) return false;
    return logic === 'AND' ? sigs.every(Boolean) : sigs.some(Boolean);
}

function warmupBars(indCfg) {
    return Math.max(
        60,
        (indCfg.ema.on ? indCfg.ema.slow : 0) + (indCfg.macd.on ? indCfg.macd.slow : 0) + 15
    );
}

function runBacktest(candles, strategy) {
    const { ind: indCfg, logic, risk, capital } = strategy;
    const ind = buildIndicators(candles, indCfg);
    const cap = capital;
    const rpt = risk.rpt / 100;
    const slPct = risk.sl / 100;
    const tpPct = risk.tp / 100;

    let bal = cap;
    let pos = null;
    const trades = [];
    const equity = [{ x: new Date(candles[0].time), y: bal }];
    const buyM = { x: [], y: [] };
    const sellM = { x: [], y: [] };
    const start = warmupBars(indCfg);

    for (let i = start; i < candles.length; i++) {
        const c = candles[i];
        const t = new Date(c.time);
        if (pos) {
            const slP = pos.entry * (1 - slPct);
            const tpP = pos.entry * (1 + tpPct);
            let ex = null;
            let reason = '';
            if (c.low <= slP) {
                ex = slP;
                reason = 'Stop Loss';
            } else if (c.high >= tpP) {
                ex = tpP;
                reason = 'Take Profit';
            } else if (checkExit(ind, i, candles, indCfg, logic)) {
                ex = c.close;
                reason = 'Signal Exit';
            }
            if (ex != null) {
                const pct = ((ex - pos.entry) / pos.entry) * 100;
                const amt = bal * rpt * (pct / 100);
                bal += amt;
                trades.push({
                    id: trades.length + 1,
                    entryTs: pos.time,
                    exitTs: c.time,
                    entryTime: new Date(pos.time).toLocaleString('en-IN', {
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
                    entry: pos.entry,
                    exit: ex,
                    pct,
                    amt,
                    result: amt >= 0 ? 'WIN' : 'LOSS',
                    reason,
                });
                sellM.x.push(t);
                sellM.y.push(ex);
                equity.push({ x: t, y: bal });
                pos = null;
            }
        } else if (checkEntry(ind, i, candles, indCfg, logic)) {
            pos = { entry: c.close, time: c.time };
            buyM.x.push(t);
            buyM.y.push(c.close);
        }
    }

    if (pos) {
        const last = candles[candles.length - 1];
        const pct = ((last.close - pos.entry) / pos.entry) * 100;
        const amt = bal * rpt * (pct / 100);
        bal += amt;
        trades.push({
            id: trades.length + 1,
            entryTs: pos.time,
            exitTs: last.time,
            entryTime: new Date(pos.time).toLocaleString('en-IN', { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
            exitTime: new Date(last.time).toLocaleString('en-IN', { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
            entry: pos.entry,
            exit: last.close,
            pct,
            amt,
            result: amt >= 0 ? 'WIN' : 'LOSS',
            reason: 'End of Data',
        });
        equity.push({ x: new Date(last.time), y: bal });
    }

    if (!trades.length) return null;

    const wins = trades.filter((t) => t.result === 'WIN');
    const loss = trades.filter((t) => t.result === 'LOSS');
    const wr = ((wins.length / trades.length) * 100).toFixed(1);
    const ret = (((bal - cap) / cap) * 100).toFixed(2);
    const gw = wins.reduce((a, b) => a + b.amt, 0);
    const gl = Math.abs(loss.reduce((a, b) => a + b.amt, 0));
    const pf = gl === 0 ? gw.toFixed(2) : (gw / gl).toFixed(2);

    let peak = cap;
    let mdd = 0;
    for (const { y } of equity) {
        if (y > peak) peak = y;
        const d = ((peak - y) / peak) * 100;
        if (d > mdd) mdd = d;
    }

    const rets = equity.slice(1).map((e, j) => (e.y - equity[j].y) / equity[j].y);
    const avgR = rets.reduce((a, b) => a + b, 0) / Math.max(rets.length, 1);
    const vrn = rets.reduce((a, b) => a + (b - avgR) ** 2, 0) / Math.max(rets.length, 1);
    const sharpe = vrn > 0 ? ((avgR / Math.sqrt(vrn)) * Math.sqrt(252)).toFixed(2) : '0.00';

    const best = Math.max(...trades.map((t) => t.pct)).toFixed(2);
    const worst = Math.min(...trades.map((t) => t.pct)).toFixed(2);

    const durMs = trades.reduce((a, t) => a + (t.exitTs - t.entryTs), 0);
    const avgDurH = durMs / trades.length / 3600000;

    return {
        trades,
        equity,
        ind,
        markers: { buy: buyM, sell: sellM },
        stats: {
            ret,
            wr,
            mdd: mdd.toFixed(2),
            sharpe,
            total: trades.length,
            pf,
            best,
            worst,
            finalBal: bal.toFixed(0),
            wins: wins.length,
            losses: loss.length,
            avgTradeHours: avgDurH,
        },
    };
}
