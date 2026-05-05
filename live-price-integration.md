# Live Price Integration

## Problem Explanation
- Live price was shown in ticker only, not integrated with the active candlestick chart.
- No dedicated multi-asset live section existed for quick market visibility.
- Frequent updates risked unnecessary chart redraw cost.

## Root Cause Analysis
- Live websocket updates were not connected to chart overlay logic.
- UI lacked dedicated elements for BTC/ETH/SOL quick quote display.
- Redrawing full Plotly traces for each tick would degrade performance.

## Step-by-Step Fix
1. Added a `market-board` section in navbar with BTC/ETH/SOL live values.
2. Added a market websocket (`!miniTicker@arr`) to update those symbols efficiently.
3. Added `updateLivePriceOnPriceChart(price, tf)` to overlay a live dotted price line + label.
4. Avoided full chart re-render by using `Plotly.relayout(...)`.
5. Throttled overlay updates with `requestAnimationFrame` in app layer.

## Production-Ready Code Snippets
```javascript
function startMarketBoardFeed(state) {
  if (state.marketWs) state.marketWs.close();
  state.marketWs = new WebSocket("wss://stream.binance.com:9443/ws/!miniTicker@arr");
  state.marketWs.onmessage = (e) => {
    const arr = JSON.parse(e.data);
    if (!Array.isArray(arr)) return;
    for (const t of arr) {
      if (t.s === "BTCUSDT") setMarketBoardPrice("mkt-btc", +t.c);
      else if (t.s === "ETHUSDT") setMarketBoardPrice("mkt-eth", +t.c);
      else if (t.s === "SOLUSDT") setMarketBoardPrice("mkt-sol", +t.c);
    }
  };
}
```

```javascript
function updateLivePriceOnPriceChart(price, tf) {
  if (!window.Plotly || !Number.isFinite(price)) return;
  const host = document.getElementById("priceChart");
  if (!host || !host.data || !host.data.length) return;

  const xData = host.data[0]?.x;
  if (!xData || !xData.length) return;

  const lastX = new Date(xData[xData.length - 1]);
  const nextX = new Date(lastX.getTime() + timeframeToMs(tf || "1h"));

  Plotly.relayout(host, {
    shapes: [{
      type: "line", xref: "x", yref: "y",
      x0: lastX, x1: nextX, y0: price, y1: price,
      line: { color: "#00d4ff", width: 1, dash: "dot" }
    }],
    annotations: [{
      x: nextX, y: price, xref: "x", yref: "y",
      text: `Live ${price.toFixed(2)}`, showarrow: false
    }]
  });
}
```

```javascript
let liveOverlayRaf = null;
let liveOverlayPrice = null;

function onChartLivePrice(price) {
  liveOverlayPrice = price;
  if (liveOverlayRaf) return;
  liveOverlayRaf = requestAnimationFrame(() => {
    liveOverlayRaf = null;
    if (S.mode === "backtest") updateLivePriceOnPriceChart(liveOverlayPrice, S.tf);
  });
}
```

## Assumptions
- Live overlay is only required on the current backtest candlestick view.
- A single horizontal live line is sufficient (without appending synthetic candles).
- Binance websocket access is available from client browsers in deployment region.

