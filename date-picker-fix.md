# Date Picker Fix

## Problem Explanation
- Custom backtest ranges were unreliable for edge cases:
  - invalid datetime values
  - start after end
  - start equals end
- This caused empty responses or confusing UX during data fetch.

## Root Cause Analysis
- Date parsing did not fully normalize edge cases for the Binance klines request.
- Equal start/end timestamps can effectively collapse the range for candle retrieval.
- Validation existed but needed stronger range compatibility with timeframe semantics.

## Step-by-Step Fix
1. Parse `datetime-local` values safely with `Date.parse`.
2. Reject invalid start/end with explicit error messages.
3. If `start > end`, swap values and update the input fields.
4. If `start === end`, auto-expand `end` by one selected timeframe window.
5. Build the URL only from normalized timestamps.

## Production-Ready Code Snippets
```javascript
function timeframeToMs(tf) {
  const map = {
    "15m": 15 * 60 * 1000,
    "1h": 60 * 60 * 1000,
    "4h": 4 * 60 * 60 * 1000,
    "1d": 24 * 60 * 60 * 1000,
  };
  return map[tf] || 60 * 60 * 1000;
}
```

```javascript
if (Number.isFinite(startMs) && Number.isFinite(endMs) && startMs > endMs) {
  [startMs, endMs] = [endMs, startMs];
  el("dateStart").value = formatDatetimeLocal(startMs);
  el("dateEnd").value = formatDatetimeLocal(endMs);
  toast("Start was after end — range was swapped so time runs forward.", "info");
}

if (Number.isFinite(startMs) && Number.isFinite(endMs) && startMs === endMs) {
  endMs = startMs + timeframeToMs(S.tf) - 1;
  el("dateEnd").value = formatDatetimeLocal(endMs);
  toast("Start and end were equal — adjusted to include one timeframe window.", "info");
}
```

```javascript
if (Number.isFinite(startMs)) url += `&startTime=${startMs}`;
if (Number.isFinite(endMs)) url += `&endTime=${endMs}`;
```

## Assumptions
- `datetime-local` values are interpreted in the user’s local timezone.
- Binance endpoint remains `/api/v3/klines` and uses millisecond timestamps.
- A same-start-end request should include one timeframe window for usability.

