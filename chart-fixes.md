# Chart Fixes

## Problem Explanation
- Charts had inconsistent interaction behavior and did not always adapt smoothly to container size changes.
- Users needed vertical wheel-based zoom and smoother navigation across `price`, `MACD`, and `RSI`.

## Root Cause Analysis
- Plotly charts were rendered responsively but did not explicitly watch parent resizes.
- Interaction mode/config was not standardized for all chart panes.
- Container/layout changes could occur without explicit Plotly resize calls.

## Step-by-Step Fix
1. Added a shared Plotly interaction config (`scrollZoom`, mode bar, reset behavior).
2. Added `ensurePlotlyAutoFit(chartId)` using `ResizeObserver` and `Plotly.Plots.resize`.
3. Enabled non-fixed y-axis interactions (`fixedrange: false`) in shared layout.
4. Applied the same interaction + autofit to:
   - `priceChart`
   - `macdChart`
   - `rsiChart`
5. Kept chart UX consistent (zoom drag, wheel zoom, double-click reset).

## Production-Ready Code Snippets
```javascript
const _plotlyResizeObservers = {};

function ensurePlotlyAutoFit(chartId) {
  if (_plotlyResizeObservers[chartId]) return;
  const node = document.getElementById(chartId);
  if (!node || typeof ResizeObserver === "undefined") return;

  const ro = new ResizeObserver(() => {
    if (!window.Plotly) return;
    try {
      Plotly.Plots.resize(node);
    } catch (_) {}
  });

  ro.observe(node);
  _plotlyResizeObservers[chartId] = ro;
}
```

```javascript
function plotlyInteractionConfig() {
  return {
    responsive: true,
    displayModeBar: true,
    displaylogo: false,
    scrollZoom: true,
    doubleClick: "reset",
    modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d"],
  };
}
```

```javascript
// After each Plotly.react call
Plotly.react("priceChart", traces, plotlyLayoutPrice(), plotlyInteractionConfig());
ensurePlotlyAutoFit("priceChart");
```

## Assumptions
- Plotly CDN remains available and unchanged.
- Browser supports `ResizeObserver` (modern Chromium/Firefox/Safari).
- Desired behavior is zoom/pan interaction (not static read-only charts).

