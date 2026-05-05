/**
 * StratForge indicator engine — pure math on close-price arrays.
 */

function calculateEMA(data, period) {
    if (!data || data.length === 0 || period < 1) return [];
    const k = 2 / (period + 1);
    const res = [];
    let sum = 0;
    const n = data.length;
    for (let i = 0; i < period && i < n; i++) {
        sum += data[i];
        res.push(null);
    }
    if (n < period) return res;
    res[period - 1] = sum / period;
    for (let i = period; i < n; i++) {
        res.push(res[i - 1] * (1 - k) + data[i] * k);
    }
    return res;
}

/**
 * @returns {{ macdLine: (number|null)[], signalLine: (number|null)[], histogram: (number|null)[] }}
 */
function calculateMACD(data, fast, slow, signalPeriod) {
    const ef = calculateEMA(data, fast);
    const es = calculateEMA(data, slow);
    const ml = data.map((_, i) =>
        ef[i] != null && es[i] != null ? ef[i] - es[i] : null
    );
    const sig = new Array(ml.length).fill(null);
    const hist = new Array(ml.length).fill(null);
    const start = ml.findIndex((v) => v != null);
    if (start === -1) {
        return { macdLine: ml, signalLine: sig, histogram: hist };
    }
    const slice = ml.slice(start);
    const sigSlice = calculateEMA(slice, signalPeriod);
    for (let i = 0; i < sigSlice.length; i++) {
        const idx = start + i;
        sig[idx] = sigSlice[i];
        if (ml[idx] != null && sig[idx] != null) hist[idx] = ml[idx] - sig[idx];
    }
    return { macdLine: ml, signalLine: sig, histogram: hist };
}

function calculateRSI(data, period) {
    const n = data.length;
    const res = Array(n).fill(null);
    if (n <= period) return res;
    let avgGain = 0;
    let avgLoss = 0;
    for (let i = 1; i <= period; i++) {
        const d = data[i] - data[i - 1];
        if (d > 0) avgGain += d;
        else avgLoss -= d;
    }
    avgGain /= period;
    avgLoss /= period;
    const rs0 = avgLoss === 0 ? 999 : avgGain / avgLoss;
    res[period] = 100 - 100 / (1 + rs0);
    for (let i = period + 1; i < n; i++) {
        const d = data[i] - data[i - 1];
        avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period;
        avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period;
        const rs = avgLoss === 0 ? 999 : avgGain / avgLoss;
        res[i] = 100 - 100 / (1 + rs);
    }
    return res;
}

/**
 * @returns {{ upper: number[], middle: number[], lower: number[] }}
 */
function calculateBollingerBands(data, period, stdDev) {
    const up = [];
    const middle = [];
    const lower = [];
    const n = data.length;
    for (let i = 0; i < n; i++) {
        if (i < period - 1) {
            up.push(null);
            middle.push(null);
            lower.push(null);
            continue;
        }
        const slice = data.slice(i - period + 1, i + 1);
        const m = slice.reduce((a, b) => a + b, 0) / period;
        const v = slice.reduce((a, b) => a + (b - m) ** 2, 0) / period;
        const s = Math.sqrt(v);
        middle.push(m);
        up.push(m + stdDev * s);
        lower.push(m - stdDev * s);
    }
    return { upper: up, middle: middle, lower: lower };
}
