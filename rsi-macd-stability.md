# RSI & MACD Stability

## Problem Explanation
- RSI values could exceed 0-100 range due to calculation errors or extreme market conditions, leading to misleading visualizations.
- MACD chart y-axis autoscaled wildly, causing zero-line to drift and histogram bars to distort, making momentum signals hard to interpret.
- No visual reference lines for RSI oversold/overbought levels, reducing indicator utility.
- Charts did not maintain consistent scaling across zoom/pan operations, breaking indicator readability.

## Root Cause Analysis
- RSI calculation in `calculateRSI` function didn't clamp output to [0,100], allowing values outside bounds.
- MACD layout used default autoscaling without zero-centering, causing extreme values to dominate the view.
- RSI chart lacked horizontal reference lines for oversold (30) and overbought (70) levels.
- Plotly's `uirevision` and `fixedrange` settings allowed y-axis to rescale during interactions, violating indicator constraints.
- No explicit y-axis range enforcement for MACD to keep zero-line visually centered.

## Step-by-Step Fix
1. Modify RSI calculation to clamp values between 0 and 100.
2. Update MACD chart layout to use symmetric y-axis range based on max absolute value, ensuring zero-line centering.
3. Add horizontal reference lines to RSI chart for oversold (30) and overbought (70) levels.
4. Set `fixedrange: true` for y-axis in both RSI and MACD charts to prevent zoom/pan from breaking constraints.
5. Add visual background fills for RSI zones (oversold green, overbought red).
6. Ensure chart interactions (zoom/pan) respect these fixed ranges.

## Clean Production-Ready Code Snippets
```javascript
// In indicators.js or wherever calculateRSI is defined
function calculateRSI(closes, period) {
    // ... existing RSI calculation logic ...
    const rsiValues = // ... your RSI computation ...
    // Add clamping at the end
    return rsiValues.map(v => Math.max(0, Math.min(100, v)));
}
```

```javascript
// In charts.js, update renderSubCharts function
function renderSubCharts(candles, ind, indCfg) {
    const dates = candles.map((c) => new Date(c.time));
    const layout = () => ({
        ...plotlyLayoutBase(),
        margin: { l: 58, r: 8, t: 4, b: 18 },
    });

    if (ind.macd && indCfg.macd.on) {
        // Calculate symmetric range for MACD
        const allMacd = [...ind.macd.ml, ...ind.macd.sl, ...ind.macd.hist].filter(v => v != null);
        const maxAbs = Math.max(...allMacd.map(Math.abs));
        const macdRange = [-maxAbs * 1.1, maxAbs * 1.1];

        const macdLayout = { ...layout() };
        macdLayout.yaxis = { ...macdLayout.yaxis, range: macdRange, fixedrange: true };

        const hc = ind.macd.hist.map((v) => (v == null ? '#1a2840' : v >= 0 ? '#00e67670' : '#ff456070'));
        try {
            Plotly.react(
                'macdChart',
                [
                    {
                        x: dates,
                        y: ind.macd.ml,
                        type: 'scatter',
                        mode: 'lines',
                        name: 'MACD',
                        line: { color: '#00d4ff', width: 1.5 },
                    },
                    {
                        x: dates,
                        y: ind.macd.sl,
                        type: 'scatter',
                        mode: 'lines',
                        name: 'Signal',
                        line: { color: '#f59e0b', width: 1.5 },
                    },
                    { x: dates, y: ind.macd.hist, type: 'bar', name: 'Histogram', marker: { color: hc } },
                ],
                macdLayout,
                plotlyInteractionConfig()
            );
            ensurePlotlyAutoFit('macdChart');
        } catch (e) {
            console.error(e);
        }
    }

    if (ind.rsi && indCfg.rsi.on) {
        const rsiInfo = document.getElementById('rsiInfo');
        const { os, ob } = indCfg.rsi;
        if (rsiInfo) rsiInfo.textContent = `OS: ${os} | OB: ${ob}`;
        const l = { ...layout() };
        l.yaxis = { ...l.yaxis, range: [0, 100], fixedrange: true };
        l.shapes = [
            { type: 'line', x0: dates[0], x1: dates[dates.length - 1], y0: os, y1: os, line: { color: '#00e67640', width: 1, dash: 'dot' } },
            { type: 'line', x0: dates[0], x1: dates[dates.length - 1], y0: ob, y1: ob, line: { color: '#ff456040', width: 1, dash: 'dot' } },
            { type: 'rect', x0: dates[0], x1: dates[dates.length - 1], y0: 0, y1: os, fillcolor: '#00e67606', line: { width: 0 } },
            { type: 'rect', x0: dates[0], x1: dates[dates.length - 1], y0: ob, y1: 100, fillcolor: '#ff456006', line: { width: 0 } },
        ];
        try {
            Plotly.react(
                'rsiChart',
                [
                    {
                        x: dates,
                        y: ind.rsi,
                        type: 'scatter',
                        mode: 'lines',
                        name: 'RSI',
                        line: { color: '#a78bfa', width: 1.5 },
                        fill: 'tozeroy',
                        fillcolor: '#a78bfa0d',
                    },
                ],
                l,
                plotlyInteractionConfig()
            );
            ensurePlotlyAutoFit('rsiChart');
        } catch (e) {
            console.error(e);
        }
    }
}
```

## Performance Considerations
- Clamping RSI values adds minimal computational overhead.
- MACD range calculation requires iterating through all values once per render, but this is acceptable for typical chart sizes (500-1000 candles).
- Using `fixedrange: true` prevents expensive y-axis rescaling during interactions, improving responsiveness.
- `Plotly.react` is used instead of `Plotly.newPlot` to enable efficient updates.

## Assumptions Made
- RSI oversold/overbought levels are configurable via UI (30/70 defaults).
- MACD symmetric scaling assumes histogram values are the primary concern for centering.
- Chart interactions should still allow x-axis zoom/pan for time navigation.
- Background fills use low opacity to avoid visual clutter.</content>
<parameter name="filePath">c:\Users\vikram sharma\Desktop\New folder\new project\rsi-macd-stability.md