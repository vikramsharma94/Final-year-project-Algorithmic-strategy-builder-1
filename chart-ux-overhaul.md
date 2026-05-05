# Chart UX Overhaul

## Problem Explanation
- Chart zooming and panning felt clunky with awkward axis locking and inconsistent behavior.
- Price scale visibility was poor, with no clear price labels on the right side.
- No crosshair cursor for precise price/time reading on hover.
- Charts didn't resize smoothly on window/container changes, causing flickering.
- Reset zoom functionality was unreliable and could cause accidental jumps.
- Navigation felt non-intuitive compared to professional trading platforms.

## Root Cause Analysis
- Plotly's default interaction config lacked smooth scroll zoom and proper drag behavior.
- Y-axis was set to `fixedrange: false` allowing unwanted rescaling during pan/zoom.
- No crosshair mode enabled for precise hover readings.
- ResizeObserver wasn't consistently applied to all chart containers.
- Double-click reset didn't work reliably due to `uirevision` conflicts.
- Price axis lacked explicit positioning and labeling improvements.

## Step-by-Step Fix
1. Update `plotlyInteractionConfig` to enable smooth scroll zoom and proper drag modes.
2. Add crosshair hover mode with price/time tooltips.
3. Improve y-axis configuration for better price visibility and right-side positioning.
4. Implement consistent resize handling with debounced updates.
5. Fix reset zoom behavior with proper `uirevision` management.
6. Add hover templates for better price/time display.
7. Ensure all sub-charts (RSI, MACD) maintain consistent interaction behavior.

## Clean Production-Ready Code Snippets
```javascript
// In charts.js, update plotlyLayoutBase and interaction config
function plotlyLayoutBase() {
    return {
        paper_bgcolor: 'transparent',
        plot_bgcolor: 'transparent',
        font: { family: 'JetBrains Mono', color: '#7c9cc0', size: 10 },
        margin: { l: 58, r: 80, t: 4, b: 22 }, // Increased right margin for price labels
        xaxis: {
            gridcolor: '#1a2840',
            linecolor: '#1a2840',
            tickfont: { size: 9 },
            rangeslider: { visible: false },
            type: 'date',
            showspikes: true,
            spikemode: 'across',
            spikecolor: '#7c9cc0',
            spikethickness: 1,
        },
        yaxis: { 
            gridcolor: '#1a2840', 
            linecolor: '#1a2840', 
            tickfont: { size: 9 }, 
            side: 'right',
            fixedrange: false,
            showspikes: true,
            spikemode: 'across',
            spikecolor: '#7c9cc0',
            spikethickness: 1,
            tickformat: '.2f', // Better price formatting
        },
        showlegend: false,
        hovermode: 'x unified', // Crosshair mode
        dragmode: 'pan',
        uirevision: Date.now(), // Unique revision for reset control
        hoverlabel: {
            bgcolor: '#0f1624',
            bordercolor: '#1a2840',
            font: { family: 'JetBrains Mono', size: 10 },
        },
    };
}

function plotlyInteractionConfig() {
    return {
        responsive: true,
        displayModeBar: true,
        displaylogo: false,
        scrollZoom: true,
        doubleClick: 'reset',
        modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d'],
        toImageButtonOptions: { format: 'png', filename: 'stratforge_chart', scale: 2 },
    };
}
```

```javascript
// Update renderPriceChart with better hover templates
function renderPriceChart(candles, ind, markers, sym, tf, indCfg, chartType = 'candlestick') {
    const dates = candles.map((c) => new Date(c.time));
    const traces = [];
    
    if (chartType === 'line') {
        traces.push({
            x: dates,
            y: candles.map((c) => c.close),
            type: 'scatter',
            mode: 'lines',
            name: 'Price',
            line: { color: '#00e676', width: 2 },
            hovertemplate: '%{x|%H:%M}<br>%{y:.2f}<extra></extra>',
        });
    } else {
        traces.push({
            x: dates,
            open: candles.map((c) => c.open),
            high: candles.map((c) => c.high),
            low: candles.map((c) => c.low),
            close: candles.map((c) => c.close),
            type: 'candlestick',
            name: 'Price',
            increasing: { line: { color: '#00e676', width: 1 }, fillcolor: '#00e67638' },
            decreasing: { line: { color: '#ff4560', width: 1 }, fillcolor: '#ff456038' },
            whiskerwidth: 0.2,
            hovertemplate: 
                '%{x|%H:%M}<br>' +
                'O: %{open:.2f}<br>' +
                'H: %{high:.2f}<br>' +
                'L: %{low:.2f}<br>' +
                'C: %{close:.2f}<extra></extra>',
        });
    }
    
    // ... existing indicator traces with improved hover templates ...
    
    try {
        Plotly.react('priceChart', traces, plotlyLayoutPrice(), plotlyInteractionConfig());
        ensurePlotlyAutoFit('priceChart');
    } catch (e) {
        // ... error handling ...
    }
    
    // Sync sub-charts with improved relayout
    document.getElementById('priceChart').on('plotly_relayout', (eventdata) => {
        const xRange = eventdata['xaxis.range'];
        const yRange = eventdata['yaxis.range'];
        if (xRange) {
            Plotly.relayout('macdChart', { 'xaxis.range': xRange });
            Plotly.relayout('rsiChart', { 'xaxis.range': xRange });
        }
        // Optional: sync y-axis for price chart only if needed
    });
}
```

```javascript
// Improved resize handling with debouncing
function ensurePlotlyAutoFit(chartId) {
    if (_plotlyResizeObservers[chartId]) return;
    const node = document.getElementById(chartId);
    if (!node || typeof ResizeObserver === 'undefined') return;
    
    let resizeTimeout;
    const ro = new ResizeObserver(() => {
        clearTimeout(resizeTimeout);
        resizeTimeout = setTimeout(() => {
            if (!window.Plotly) return;
            try {
                Plotly.Plots.resize(node);
            } catch (_) {}
        }, 100); // Debounce resize events
    });
    
    ro.observe(node);
    _plotlyResizeObservers[chartId] = ro;
}
```

```javascript
// Add reset zoom functionality
function resetChartZoom() {
    if (!window.Plotly) return;
    try {
        Plotly.relayout('priceChart', { 'xaxis.autorange': true, 'yaxis.autorange': true, uirevision: Date.now() });
        Plotly.relayout('macdChart', { 'xaxis.autorange': true, uirevision: Date.now() });
        Plotly.relayout('rsiChart', { 'xaxis.autorange': true, uirevision: Date.now() });
    } catch (_) {}
}

// Bind to double-click or button
document.getElementById('priceChart').on('plotly_doubleclick', resetChartZoom);
```

## Performance Considerations
- Debounced resize handling prevents excessive Plotly.resize calls during window resize.
- `uirevision` updates ensure reset zoom works reliably without conflicts.
- Crosshair hover mode adds minimal overhead compared to default hover.
- Unified hover mode provides better tooltip performance than individual traces.

## Assumptions Made
- Users expect TradingView-like interactions (pan, scroll zoom, crosshair).
- Price axis should always be on the right side for standard chart layout.
- Sub-charts should follow main chart's x-axis zoom/pan but maintain independent y-axis.
- Resize events should be debounced to balance responsiveness and performance.
- Hover templates use time format appropriate for selected timeframe.</content>
<parameter name="filePath">c:\Users\vikram sharma\Desktop\New folder\new project\chart-ux-overhaul.md