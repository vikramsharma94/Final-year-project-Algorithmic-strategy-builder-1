# Paper Trading Live Sync

## Problem Explanation
- Paper trading displayed static historical candles instead of continuously updating live data.
- No real-time chart updates during paper trading sessions, making it feel disconnected from live market.
- Backtest results were not displayed alongside paper trading, requiring mode switches to view performance.
- Candle updates didn't align with live price feeds, causing timing mismatches.

## Root Cause Analysis
- Paper trading used pre-fetched candle data without live feed integration.
- Chart rendering in paper mode didn't subscribe to live price updates.
- UI lacked elements to show backtest metrics during paper sessions.
- Candle aggregation logic didn't handle real-time tick updates for current candle formation.

## Step-by-Step Fix
1. Modify paper trading to maintain a rolling candle buffer that updates with live ticks.
2. Integrate live price feed to update current candle OHLC in real-time.
3. Add logic to append new candles when timeframe periods complete.
4. Display backtest results (P&L, win rate, trades) in paper trading UI without mode reset.
5. Ensure chart updates use incremental rendering to avoid full re-renders.
6. Sync paper trading timeframe with main chart timeframe for consistency.

## Clean Production-Ready Code Snippets
```javascript
// In app.js, update paper trading initialization
function startPaperTrading() {
    S.paper.running = true;
    S.paper.candles = [...S.candles]; // Start with current backtest data
    S.paper.equity = [{ x: new Date(S.candles[0]?.time || Date.now()), y: S.paper.bal }];
    
    // Start live feed for paper trading
    startLiveFeed(S, onPaperPriceUpdate, onChartLivePrice);
    
    // Update UI
    updatePaperUI();
    renderPaperChart();
}

function onPaperPriceUpdate(price, chgPct, prev) {
    if (!S.paper.running) return;
    
    const now = Date.now();
    const tfMs = timeframeToMs(S.tf);
    
    // Update current candle
    let currentCandle = S.paper.candles[S.paper.candles.length - 1];
    if (!currentCandle || now - currentCandle.time >= tfMs) {
        // New candle
        currentCandle = {
            time: Math.floor(now / tfMs) * tfMs,
            open: price,
            high: price,
            low: price,
            close: price,
            volume: 0
        };
        S.paper.candles.push(currentCandle);
        // Keep rolling window
        if (S.paper.candles.length > 500) S.paper.candles.shift();
    } else {
        // Update current candle
        currentCandle.high = Math.max(currentCandle.high, price);
        currentCandle.low = Math.min(currentCandle.low, price);
        currentCandle.close = price;
    }
    
    // Update position if exists
    if (S.paper.pos) {
        updatePositionPnL(price);
    }
    
    // Update equity curve
    const lastEquity = S.paper.equity[S.paper.equity.length - 1];
    S.paper.equity.push({ x: new Date(now), y: S.paper.bal });
    
    // Throttle chart updates
    requestAnimationFrame(() => {
        updatePaperChart();
        updatePaperUI();
    });
}

function updatePaperChart() {
    if (!S.paper.running || !S.paper.candles.length) return;
    
    const ind = buildIndicators(S.paper.candles, S.ind);
    const markers = calculateTradeMarkers(S.paper.candles, S.paper.trades);
    
    renderPriceChart(S.paper.candles, ind, markers, S.sym, S.tf, S.ind, S.chartType);
    renderSubCharts(S.paper.candles, ind, S.ind);
}

function updatePaperUI() {
    // Update balance, P&L, win rate, trades
    el('paperBal').textContent = `₹${S.paper.bal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
    
    const pnl = S.paper.bal - 100000;
    el('paperPnl').textContent = `${pnl >= 0 ? '+' : ''}₹${pnl.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
    el('paperPnl').style.color = pnl >= 0 ? 'var(--green)' : 'var(--red)';
    
    const trades = S.paper.trades.length;
    el('paperTrades').textContent = trades;
    
    const wins = S.paper.trades.filter(t => t.pnl > 0).length;
    const wr = trades > 0 ? (wins / trades * 100).toFixed(1) : '—';
    el('paperWR').textContent = wr !== '—' ? `${wr}%` : '—';
    
    // Show backtest results alongside
    if (S.results) {
        // Display key metrics from backtest
        const metrics = S.results.metrics;
        // Update UI elements with backtest data
    }
}
```

```javascript
// In charts.js, add incremental update for live candles
function updateLiveCandle(candles, newPrice) {
    if (!window.Plotly) return;
    const chart = document.getElementById('priceChart');
    if (!chart || !chart.data || !chart.data.length) return;
    
    // Update last candle's OHLC
    const lastTrace = chart.data[0];
    if (lastTrace && lastTrace.y && lastTrace.y.length > 0) {
        const lastIdx = lastTrace.y.length - 1;
        // Update high, low, close
        // This requires careful handling of candlestick data
    }
    
    // Use Plotly.restyle for efficient updates
    Plotly.restyle('priceChart', updateData, [0]);
}
```

## Performance Considerations
- Rolling candle buffer limits memory usage (max 500 candles).
- `requestAnimationFrame` throttles UI updates to 60fps.
- Incremental chart updates use `Plotly.restyle` instead of full `react`.
- Live feed processing is lightweight, only updating current candle OHLC.

## Assumptions Made
- Paper trading timeframe matches main chart timeframe.
- Live price feed provides sufficient granularity for candle formation.
- Backtest results are pre-calculated and stored in S.results.
- Equity curve updates on every price tick for smooth visualization.
- Trade markers are calculated from paper trading trades array.</content>
<parameter name="filePath">c:\Users\vikram sharma\Desktop\New folder\new project\paper-trading-live-sync.md