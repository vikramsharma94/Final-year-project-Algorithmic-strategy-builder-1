function exportStratForgePDF(results, meta, getCapitalFn) {
    if (!results) {
        if (typeof toast === 'function') toast('Run a backtest first', 'error');
        return;
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    const { stats, trades } = results;
    const { sym, tf, ind, risk, logic } = meta;

    doc.setFillColor(6, 9, 15);
    doc.rect(0, 0, 210, 297, 'F');

    doc.setTextColor(0, 212, 255);
    doc.setFontSize(22);
    doc.setFont('helvetica', 'bold');
    doc.text('STRATFORGE', 15, 18);
    doc.setTextColor(124, 156, 192);
    doc.setFontSize(10);
    doc.text('Algorithmic Trading Strategy Report', 15, 26);
    doc.setTextColor(61, 88, 120);
    doc.text(`${new Date().toLocaleString('en-IN')}   |   ${sym}  ${String(tf).toUpperCase()}`, 15, 32);

    doc.setDrawColor(26, 40, 64);
    doc.line(15, 36, 195, 36);

    doc.setTextColor(0, 212, 255);
    doc.setFontSize(12);
    doc.text('STRATEGY CONFIGURATION', 15, 45);
    doc.setTextColor(200, 220, 240);
    doc.setFontSize(9);
    let y = 53;
    const cfg = [];
    if (ind.ema.on) cfg.push(`EMA Cross: Fast ${ind.ema.fast}  /  Slow ${ind.ema.slow}`);
    if (ind.macd.on)
        cfg.push(`MACD: Fast ${ind.macd.fast}  /  Slow ${ind.macd.slow}  /  Signal ${ind.macd.signal}`);
    if (ind.rsi.on) cfg.push(`RSI: Period ${ind.rsi.period}  /  Oversold ${ind.rsi.os}  /  Overbought ${ind.rsi.ob}`);
    if (ind.bb.on) cfg.push(`Bollinger Bands: Period ${ind.bb.period}  /  Std Dev ${ind.bb.std}`);
    cfg.push(`Entry Logic: ${logic}  |  SL: ${risk.sl}%  |  TP: ${risk.tp}%  |  Risk/Trade: ${risk.rpt}%`);
    cfg.push(`Capital: ₹${Number(getCapitalFn()).toLocaleString('en-IN')}`);
    cfg.forEach((l) => {
        doc.text(l, 20, y);
        y += 6;
    });
    y += 4;

    doc.setTextColor(0, 212, 255);
    doc.setFontSize(12);
    doc.text('PERFORMANCE METRICS', 15, y);
    y += 8;
    doc.autoTable({
        startY: y,
        head: [['Metric', 'Value', 'Metric', 'Value']],
        body: [
            ['Total Return', `${stats.ret}%`, 'Win Rate', `${stats.wr}%`],
            ['Max Drawdown', `-${stats.mdd}%`, 'Sharpe Ratio', String(stats.sharpe)],
            ['Total Trades', String(stats.total), 'Profit Factor', String(stats.pf)],
            ['Avg Trade (h)', stats.avgTradeHours != null ? stats.avgTradeHours.toFixed(2) : '—', 'Best / Worst', `+${stats.best}% / ${stats.worst}%`],
            [
                'Final Balance',
                `₹${Number(stats.finalBal).toLocaleString('en-IN')}`,
                'Wins / Losses',
                `${stats.wins} / ${stats.losses}`,
            ],
        ],
        theme: 'grid',
        headStyles: { fillColor: [15, 22, 36], textColor: [0, 212, 255], fontSize: 9, fontStyle: 'bold' },
        bodyStyles: { fillColor: [10, 15, 26], textColor: [200, 220, 240], fontSize: 9 },
        alternateRowStyles: { fillColor: [12, 18, 30] },
        margin: { left: 15, right: 15 },
    });
    y = doc.lastAutoTable.finalY + 10;

    const eqCanvas = document.getElementById('equityChart');
    if (eqCanvas && eqCanvas.width > 0) {
        try {
            const img = eqCanvas.toDataURL('image/png');
            doc.setTextColor(0, 212, 255);
            doc.setFontSize(12);
            doc.text('EQUITY CURVE', 15, y);
            y += 6;
            doc.addImage(img, 'PNG', 15, y, 180, 72);
            y += 78;
        } catch (_) {}
    }

    doc.setTextColor(0, 212, 255);
    doc.setFontSize(12);
    doc.text(`TRADE LOG  (first ${Math.min(trades.length, 30)} of ${trades.length})`, 15, y);
    y += 5;
    doc.autoTable({
        startY: y,
        head: [['#', 'Entry', 'Exit', 'Entry $', 'Exit $', 'PnL %', 'Res', 'Why']],
        body: trades.slice(0, 30).map((t) => [
            t.id,
            t.entryTime,
            t.exitTime,
            t.entry.toLocaleString('en-US', { maximumFractionDigits: 2 }),
            t.exit.toLocaleString('en-US', { maximumFractionDigits: 2 }),
            `${t.pct >= 0 ? '+' : ''}${t.pct.toFixed(2)}%`,
            t.result,
            t.reason,
        ]),
        theme: 'grid',
        headStyles: { fillColor: [15, 22, 36], textColor: [0, 212, 255], fontSize: 7, fontStyle: 'bold' },
        bodyStyles: { fillColor: [10, 15, 26], textColor: [200, 220, 240], fontSize: 7 },
        alternateRowStyles: { fillColor: [12, 18, 30] },
        margin: { left: 15, right: 15 },
        didParseCell: (d) => {
            if (d.column.index === 6 && d.cell.raw === 'WIN') d.cell.styles.textColor = [0, 230, 118];
            if (d.column.index === 6 && d.cell.raw === 'LOSS') d.cell.styles.textColor = [255, 69, 96];
        },
    });

    doc.save(`StratForge_${sym}_${tf}_${Date.now()}.pdf`);
    if (typeof toast === 'function') toast('PDF exported!', 'success');
}
