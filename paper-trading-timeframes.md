# Paper Trading Timeframes

## Problem Explanation
- Paper trading used intervals not aligned with required production intervals.
- Timeframe selection in the main bar and paper mode could drift out of sync.

## Root Cause Analysis
- Paper selector still contained old values (`1m`, `5m`, `15m`).
- Main timeframe changes did not consistently propagate to paper timeframe.
- Active paper session could continue after timeframe switch without explicit reset.

## Step-by-Step Fix
1. Updated paper timeframe options to only:
   - `15m`
   - `1h`
   - `1d`
2. Added sync rules:
   - entering paper mode syncs paper select to main timeframe when compatible
   - changing main timeframe updates paper select + label if compatible
3. If paper trading is active and timeframe changes, stop session and notify user to restart with new interval.
4. Standardized interval label display (`toUpperCase()`).

## Production-Ready Code Snippets
```html
<select id="paperTfSel">
  <option value="15m">15m (Paper)</option>
  <option value="1h" selected>1h (Paper)</option>
  <option value="1d">1d (Paper)</option>
</select>
```

```javascript
function setMode(mode) {
  S.mode = mode;
  if (mode === "paper") {
    const allowed = ["15m", "1h", "1d"];
    if (allowed.includes(S.tf) && el("paperTfSel")) el("paperTfSel").value = S.tf;
  }
}
```

```javascript
document.querySelectorAll("#tfBtns .nav-btn").forEach((b) => {
  b.onclick = () => {
    S.tf = b.dataset.tf;
    const allowed = ["15m", "1h", "1d"];
    if (allowed.includes(S.tf) && el("paperTfSel")) {
      el("paperTfSel").value = S.tf;
      el("paperIntLbl").textContent = String(S.tf).toUpperCase();
    }
    if (S.mode === "paper" && S.paper.running) {
      stopPaper();
      toast(`Timeframe changed to ${S.tf}. Start paper trading again to use new interval.`, "info");
    }
  };
});
```

## Assumptions
- Paper trading is intended to run on candle-close logic only.
- Session restart on interval change is acceptable and safer than in-place migration.
- Historical warmup for paper mode remains at fixed candle count (`limit=200`).

