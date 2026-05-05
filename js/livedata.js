const MINI_LEN = 50;

function drawMiniChart(canvas, prices) {
    if (!canvas || !prices.length) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const pad = 2;
    const range = max - min || 1;
    ctx.strokeStyle = '#00e67680';
    ctx.lineWidth = 1;
    ctx.beginPath();
    prices.forEach((p, i) => {
        const x = pad + (i / Math.max(prices.length - 1, 1)) * (w - pad * 2);
        const y = pad + (1 - (p - min) / range) * (h - pad * 2);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });
    ctx.stroke();
}

function setMarketBoardPrice(id, val) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = Number.isFinite(val) ? `$${val.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : '—';
}

function startMarketBoardFeed(state) {
    if (state.marketWs) {
        try {
            state.marketWs.close();
        } catch (_) {}
    }
    state.marketWs = new WebSocket('wss://stream.binance.com:9443/ws/!miniTicker@arr');
    state.marketWs.onmessage = (e) => {
        const arr = JSON.parse(e.data);
        if (!Array.isArray(arr)) return;
        for (const t of arr) {
            if (t.s === 'BTCUSDT') setMarketBoardPrice('mkt-btc', +t.c);
            else if (t.s === 'ETHUSDT') setMarketBoardPrice('mkt-eth', +t.c);
            else if (t.s === 'SOLUSDT') setMarketBoardPrice('mkt-sol', +t.c);
        }
    };
}

/**
 * @param {{ sym: string, liveWs: WebSocket|null, marketWs?: WebSocket|null, livePrice: number, tickPrices: number[], paper?: object }} state
 * @param {(price: number, chgPct: number, prev: number) => void} onPaperMark
 * @param {(price: number, chgPct: number, prev: number) => void} onChartLivePrice
 */
function startLiveFeed(state, onPaperMark, onChartLivePrice) {
    if (state.liveWs) {
        try {
            state.liveWs.close();
        } catch (_) {}
    }
    state.tickPrices = [];
    const sym = state.sym.toLowerCase();
    state.liveWs = new WebSocket(`wss://stream.binance.com:9443/ws/${sym}@miniTicker`);
    let prev = 0;
    state.liveWs.onmessage = (e) => {
        const d = JSON.parse(e.data);
        const price = +d.c;
        const chg = +d.P;
        const priceEl = document.getElementById('tickerPrice');
        const chgEl = document.getElementById('tickerChg');
        if (priceEl) {
            priceEl.textContent = price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            priceEl.className = 'ticker-price' + (price < prev ? ' down' : '');
        }
        if (chgEl) {
            chgEl.textContent = `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`;
            chgEl.className = 'ticker-chg ' + (chg >= 0 ? 'pos' : 'neg');
        }
        state.livePrice = price;
        state.tickPrices.push(price);
        if (state.tickPrices.length > MINI_LEN) state.tickPrices.shift();
        const mini = document.getElementById('miniTickChart');
        if (mini) {
            drawMiniChart(mini, state.tickPrices);
        }
        if (typeof onPaperMark === 'function') onPaperMark(price, chg, prev);
        if (typeof onChartLivePrice === 'function') onChartLivePrice(price, chg, prev);
        prev = price;
    };
    state.liveWs.onopen = () => {
        if (!window.__sfLiveToastOnce && typeof toast === 'function') {
            window.__sfLiveToastOnce = true;
            toast('Live feed connected', 'success');
        }
    };
    const symEl = document.getElementById('tickerSym');
    if (symEl) symEl.textContent = state.sym.replace('USDT', '/USDT');
    startMarketBoardFeed(state);
}
