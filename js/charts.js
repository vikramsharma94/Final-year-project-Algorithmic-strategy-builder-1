const _plotlyResizeObservers = {};

function ensurePlotlyAutoFit(chartId) {
    if (_plotlyResizeObservers[chartId]) return;
    const node = document.getElementById(chartId);
    if (!node || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
        if (!window.Plotly) return;
        try {
            Plotly.Plots.resize(node);
        } catch (_) {}
    });
    ro.observe(node);
    _plotlyResizeObservers[chartId] = ro;
}

function plotlyLayoutBase() {
    return {
        paper_bgcolor: 'transparent',
        plot_bgcolor: 'transparent',
        font: { family: 'JetBrains Mono', color: '#7c9cc0', size: 10 },
        margin: { l: 58, r: 8, t: 4, b: 22 },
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
        },
        showlegend: false,
        hovermode: 'x unified',
        dragmode: 'pan',
        uirevision: 'keep',
        hoverlabel: {
            bgcolor: '#0f1624',
            bordercolor: '#1a2840',
            font: { family: 'JetBrains Mono', size: 10 },
        },
    };
}

/** Price chart: range slider under candles for quick scrub/zoom */
function plotlyLayoutPrice() {
    const base = plotlyLayoutBase();
    return {
        ...base,
        margin: { ...base.margin, b: 48 },
        xaxis: {
            ...base.xaxis,
            rangeslider: {
                visible: true,
                thickness: 0.085,
                bgcolor: '#0a0f1a',
                bordercolor: '#1a2840',
                borderwidth: 1,
            },
        },
    };
}

function plotlyLayoutRSI() {
    const base = plotlyLayoutBase();
    return {
        ...base,
        hovermode: 'x unified',
        yaxis: {
            ...base.yaxis,
            range: [0, 100],
            fixedrange: true,
        },
        shapes: [
            { type: 'line', y0: 30, y1: 30, xref: 'paper', x0: 0, x1: 1, line: { color: '#00e67640', width: 1, dash: 'dot' } },
            { type: 'line', y0: 70, y1: 70, xref: 'paper', x0: 0, x1: 1, line: { color: '#ff456040', width: 1, dash: 'dot' } },
        ],
    };
}

function plotlyLayoutMACD(values) {
    const base = plotlyLayoutBase();
    const max = Math.max(...values.map(v => Math.abs(v || 0))) || 1;

    return {
        ...base,
        hovermode: 'x unified',
        yaxis: {
            ...base.yaxis,
            range: [-max * 1.1, max * 1.1],
            fixedrange: true,
        },
        shapes: [
            { type: 'line', y0: 0, y1: 0, xref: 'paper', x0: 0, x1: 1, line: { color: '#7c9cc040', width: 1, dash: 'dot' } },
        ],
    };
}

function plotlyInteractionConfig() {
    return {
        responsive: true,
        scrollZoom: true,
        doubleClick: 'reset',
        displayModeBar: true,
        displaylogo: false,
        modeBarButtonsToRemove: ['lasso2d', 'select2d'],
    };
}

function timeframeToMs(tf) {
    const map = { '15m': 15 * 60 * 1000, '1h': 60 * 60 * 1000, '4h': 4 * 60 * 60 * 1000, '1d': 24 * 60 * 60 * 1000 };
    return map[tf] || 60 * 60 * 1000;
}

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
            hovertemplate: 'Close: %{y:.2f}<extra></extra>',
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
        });
    }
    if (ind.ema && indCfg.ema.on) {
        traces.push({
            x: dates,
            y: ind.ema.fast,
            type: 'scatter',
            mode: 'lines',
            name: `EMA${indCfg.ema.fast}`,
            line: { color: '#00d4ff', width: 1.5 },
            hovertemplate: 'Fast EMA: %{y:.2f}<extra></extra>',
        });
        traces.push({
            x: dates,
            y: ind.ema.slow,
            type: 'scatter',
            mode: 'lines',
            name: `EMA${indCfg.ema.slow}`,
            line: { color: '#f59e0b', width: 1.5 },
            hovertemplate: 'Slow EMA: %{y:.2f}<extra></extra>',
        });
    }
    if (ind.bb && indCfg.bb.on) {
        traces.push({
            x: dates,
            y: ind.bb.up,
            type: 'scatter',
            mode: 'lines',
            name: 'BB Upper',
            line: { color: '#a78bfa', width: 1, dash: 'dot' },
        });
        traces.push({
            x: dates,
            y: ind.bb.lo,
            type: 'scatter',
            mode: 'lines',
            name: 'BB Lower',
            line: { color: '#a78bfa', width: 1, dash: 'dot' },
            fill: 'tonexty',
            fillcolor: '#a78bfa0a',
        });
    }
    if (markers.buy.x.length) {
        traces.push({
            x: markers.buy.x,
            y: markers.buy.y,
            type: 'scatter',
            mode: 'markers',
            name: 'Buy',
            marker: { symbol: 'triangle-up', size: 10, color: '#00e676' },
            hovertemplate: 'BUY @ %{y:.2f}<extra></extra>',
        });
    }
    if (markers.sell.x.length) {
        traces.push({
            x: markers.sell.x,
            y: markers.sell.y,
            type: 'scatter',
            mode: 'markers',
            name: 'Sell',
            marker: { symbol: 'triangle-down', size: 10, color: '#ff4560' },
            hovertemplate: 'SELL @ %{y:.2f}<extra></extra>',
        });
    }
    try {
        Plotly.react('priceChart', traces, plotlyLayoutPrice(), plotlyInteractionConfig());
        ensurePlotlyAutoFit('priceChart');
    } catch (e) {
        console.error(e);
        const pc = document.getElementById('priceChart');
        if (pc) pc.innerHTML = `<div class="chart-loading"><div>Chart error: ${String(e.message || e)}</div></div>`;
        if (typeof toast === 'function') toast('Price chart failed to render — try reloading.', 'error');
        return;
    }
    // Sync sub-charts with main chart zoom/pan
    document.getElementById('priceChart').on('plotly_relayout', (eventdata) => {
        const xRange = eventdata['xaxis.range'];
        if (xRange) {
            Plotly.relayout('macdChart', { 'xaxis.range': xRange });
            Plotly.relayout('rsiChart', { 'xaxis.range': xRange });
        }
    });
    const chartInfo = document.getElementById('chartInfo');
    if (chartInfo) {
        chartInfo.textContent = `${candles.length} candles · ${sym} ${String(tf).toUpperCase()} · Toolbar + scroll zoom · Double-click resets · Drag range slider`;
    }
}

function renderSubCharts(candles, ind, indCfg) {
    const dates = candles.map((c) => new Date(c.time));
    const layout = () => ({
        ...plotlyLayoutBase(),
        margin: { l: 58, r: 8, t: 4, b: 18 },
    });

    if (ind.macd && indCfg.macd.on) {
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
                layout(),
                plotlyInteractionConfig()
            );
            ensurePlotlyAutoFit('macdChart');
        } catch (e) {
            console.error(e);
        }
    }

    if (ind.rsi && indCfg.rsi.on) {
        try {
            Plotly.react('rsiChart', [{ x: dates, y: ind.rsi, type: 'scatter', mode: 'lines', name: 'RSI', line: { color: '#a78bfa', width: 1.5 } }], plotlyLayoutRSI(), plotlyInteractionConfig());
            ensurePlotlyAutoFit('rsiChart');
        } catch (e) {
            console.error(e);
        }
    }
}

function updateLivePriceOnPriceChart(price) {
    const chart = document.getElementById('priceChart');
    if (!chart || !window.Plotly) return;

    Plotly.relayout(chart, {
        shapes: [{
            type: 'line',
            xref: 'paper',
            x0: 0,
            x1: 1,
            y0: price,
            y1: price,
            line: { dash: 'dot', color: '#00d4ff' },
        }],
    });
}

function renderEquity(equity, eqChartState) {
    const canvas = document.getElementById('equityChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (eqChartState.chart) eqChartState.chart.destroy();

    const ys = equity.map((e) => e.y);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const span = Math.max(maxY - minY, Math.abs(maxY) * 1e-6, 1);
    const pad = span * 0.08;
    const yMin = minY - pad;
    const yMax = maxY + pad;

    const profit = equity[equity.length - 1].y >= equity[0].y;
    const col = profit ? '#00e676' : '#ff4560';
    eqChartState.chart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: equity.map((e) =>
                e.x.toLocaleDateString('en-IN', { month: 'short', day: '2-digit' })
            ),
            datasets: [
                {
                    data: ys,
                    borderColor: col,
                    borderWidth: 2,
                    pointRadius: 0,
                    pointHoverRadius: 4,
                    fill: true,
                    tension: 0.35,
                    backgroundColor: (ctx2) => {
                        const { ctx: c, chartArea } = ctx2.chart;
                        if (!chartArea) return col + '20';
                        const g = c.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
                        g.addColorStop(0, col + '45');
                        g.addColorStop(1, col + '00');
                        return g;
                    },
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 500 },
            layout: { padding: { top: 10, bottom: 6, left: 4, right: 12 } },
            interaction: { intersect: false, mode: 'index', axis: 'x' },
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        title: (items) => {
                            const i = items[0]?.dataIndex;
                            return i != null && equity[i] ? String(equity[i].x.toLocaleString('en-IN')) : '';
                        },
                        label: (c) =>
                            `₹${Number(c.raw).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`,
                    },
                },
            },
            scales: {
                x: {
                    grid: { color: '#1a2840' },
                    ticks: { color: '#3d5878', font: { family: 'JetBrains Mono', size: 9 }, maxTicksLimit: 12 },
                },
                y: {
                    min: yMin,
                    max: yMax,
                    grid: { color: '#1a2840' },
                    ticks: {
                        color: '#3d5878',
                        font: { family: 'JetBrains Mono', size: 9 },
                        maxTicksLimit: 6,
                        callback: (v) => '₹' + v.toLocaleString('en-IN', { maximumFractionDigits: 0 }),
                    },
                },
            },
        },
    });
}

function appendPaperEquityPoint(eqChartState, point) {
    const canvas = document.getElementById('equityChart');
    if (!canvas || !eqChartState.chart) return;
    const ds = eqChartState.chart.data.datasets[0];
    ds.data.push(point.y);
    eqChartState.chart.data.labels.push(
        point.x.toLocaleDateString('en-IN', { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    );
    const ys = ds.data;
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const span = Math.max(maxY - minY, Math.abs(maxY) * 1e-6, 1);
    const pad = span * 0.08;
    eqChartState.chart.options.scales.y.min = minY - pad;
    eqChartState.chart.options.scales.y.max = maxY + pad;
    eqChartState.chart.update('none');
}