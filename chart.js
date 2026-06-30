/**
 * Forex Charting Engine
 * Wraps TradingView Lightweight Charts to provide zoomable, interactive candlestick charts,
 * indicator overlays, backtesting buy/sell arrows, and future price forecast lines.
 */

const ForexChart = {
    chart: null,
    candlestickSeries: null,
    sma50Series: null,
    sma200Series: null,
    bbUpperSeries: null,
    bbLowerSeries: null,
    bbBasisSeries: null,
    predictionSeries: null,
    container: null,
    
    // UI state
    visibleIndicators: {
        sma50: true,
        sma200: false,
        bollinger: false
    },

    /**
     * Initializes the chart inside a parent element.
     */
    init(containerId) {
        this.container = document.getElementById(containerId);
        if (!this.container) return;

        // Reset container content
        this.container.innerHTML = '';

        // Create the chart instance
        this.chart = LightweightCharts.createChart(this.container, {
            width: this.container.clientWidth,
            height: this.container.clientHeight || 450,
            layout: {
                background: { type: 'solid', color: '#131722' },
                textColor: '#d1d4dc',
                fontSize: 12,
                fontFamily: 'Inter, sans-serif',
            },
            grid: {
                vertLines: { color: 'rgba(42, 46, 57, 0.2)' },
                horzLines: { color: 'rgba(42, 46, 57, 0.2)' },
            },
            crosshair: {
                mode: LightweightCharts.CrosshairMode.Normal,
                vertLine: {
                    color: '#758696',
                    width: 1,
                    style: LightweightCharts.LineStyle.Dashed,
                },
                horzLine: {
                    color: '#758696',
                    width: 1,
                    style: LightweightCharts.LineStyle.Dashed,
                },
            },
            rightPriceScale: {
                borderColor: 'rgba(197, 203, 206, 0.3)',
                visible: true,
            },
            timeScale: {
                borderColor: 'rgba(197, 203, 206, 0.3)',
                timeVisible: true,
                secondsVisible: false,
                rightOffset: 12, // Leave blank space on the right for predictions
            },
        });

        // Add main candlestick series
        this.candlestickSeries = this.chart.addCandlestickSeries({
            upColor: '#10b981',
            downColor: '#ef4444',
            borderVisible: false,
            wickUpColor: '#10b981',
            wickDownColor: '#ef4444',
        });

        // Add indicator series
        this.sma50Series = this.chart.addLineSeries({
            color: '#3b82f6',
            lineWidth: 2,
            title: 'SMA 50',
        });

        this.sma200Series = this.chart.addLineSeries({
            color: '#ec4899',
            lineWidth: 2,
            title: 'SMA 200',
        });

        this.bbBasisSeries = this.chart.addLineSeries({
            color: 'rgba(245, 158, 11, 0.5)',
            lineWidth: 1.5,
            title: 'BB Basis',
        });

        this.bbUpperSeries = this.chart.addLineSeries({
            color: 'rgba(245, 158, 11, 0.3)',
            lineWidth: 1,
            lineStyle: LightweightCharts.LineStyle.Dashed,
            title: 'BB Upper',
        });

        this.bbLowerSeries = this.chart.addLineSeries({
            color: 'rgba(245, 158, 11, 0.3)',
            lineWidth: 1,
            lineStyle: LightweightCharts.LineStyle.Dashed,
            title: 'BB Lower',
        });

        // Add predictive line series
        this.predictionSeries = this.chart.addLineSeries({
            color: '#a855f7', // purple prediction line
            lineWidth: 2,
            lineStyle: LightweightCharts.LineStyle.Dotted,
            title: 'AI Prediction',
        });

        // Bind resize listener
        window.addEventListener('resize', () => this.resize());
        
        // Hide indicators by default according to state
        this.updateIndicatorsVisibility();
    },

    /**
     * Resizes the chart to fit parent.
     */
    resize() {
        if (this.chart && this.container) {
            this.chart.resize(this.container.clientWidth, this.container.clientHeight);
        }
    },

    /**
     * Toggles visibility of technical indicators.
     */
    setIndicatorVisibility(indicator, isVisible) {
        if (indicator in this.visibleIndicators) {
            this.visibleIndicators[indicator] = isVisible;
            this.updateIndicatorsVisibility();
        }
    },

    updateIndicatorsVisibility() {
        if (!this.chart) return;
        
        // SMA 50
        if (this.visibleIndicators.sma50) {
            this.sma50Series.applyOptions({ visible: true });
        } else {
            this.sma50Series.applyOptions({ visible: false });
        }

        // SMA 200
        if (this.visibleIndicators.sma200) {
            this.sma200Series.applyOptions({ visible: true });
        } else {
            this.sma200Series.applyOptions({ visible: false });
        }

        // Bollinger Bands
        const bbVisible = this.visibleIndicators.bollinger;
        this.bbBasisSeries.applyOptions({ visible: bbVisible });
        this.bbUpperSeries.applyOptions({ visible: bbVisible });
        this.bbLowerSeries.applyOptions({ visible: bbVisible });
    },

    /**
     * Updates chart data.
     */
    updateData(enrichedData) {
        if (!this.chart) return;

        // Set candles
        const candles = enrichedData.map(d => ({
            time: d.time,
            open: d.open,
            high: d.high,
            low: d.low,
            close: d.close
        }));
        this.candlestickSeries.setData(candles);

        // Set indicators (filtering out null warm-up values)
        const sma50Data = enrichedData
            .filter(d => d.sma50 !== null)
            .map(d => ({ time: d.time, value: d.sma50 }));
        this.sma50Series.setData(sma50Data);

        const sma200Data = enrichedData
            .filter(d => d.sma200 !== null)
            .map(d => ({ time: d.time, value: d.sma200 }));
        this.sma200Series.setData(sma200Data);

        const bbBasisData = enrichedData
            .filter(d => d.bbBasis !== null)
            .map(d => ({ time: d.time, value: d.bbBasis }));
        this.bbBasisSeries.setData(bbBasisData);

        const bbUpperData = enrichedData
            .filter(d => d.bbUpper !== null)
            .map(d => ({ time: d.time, value: d.bbUpper }));
        this.bbUpperSeries.setData(bbUpperData);

        const bbLowerData = enrichedData
            .filter(d => d.bbLower !== null)
            .map(d => ({ time: d.time, value: d.bbLower }));
        this.bbLowerSeries.setData(bbLowerData);

        // Remove prediction markers when standard data updates
        this.predictionSeries.setData([]);
    },

    /**
     * Draws buy/sell marker indicators on the chart.
     */
    drawMarkers(trades) {
        if (!this.chart || !this.candlestickSeries) return;

        const markers = [];
        trades.forEach(trade => {
            // Draw open marker
            markers.push({
                time: trade.openTime,
                position: trade.type === 'BUY' ? 'belowBar' : 'aboveBar',
                color: trade.type === 'BUY' ? '#10b981' : '#ef4444',
                shape: trade.type === 'BUY' ? 'arrowUp' : 'arrowDown',
                text: `${trade.type} @ ${trade.openPrice}`
            });

            // Draw close marker if closed
            if (trade.closeTime) {
                markers.push({
                    time: trade.closeTime,
                    position: 'inLine',
                    color: '#9ca3af',
                    shape: 'circle',
                    text: `CLOSE @ ${trade.closePrice} (${trade.closeReason})`
                });
            }
        });

        // Sort markers by time (required by Lightweight Charts)
        markers.sort((a, b) => a.time - b.time);

        this.candlestickSeries.setMarkers(markers);
    },

    /**
     * Overlay the future machine learning predictions.
     */
    drawPredictions(lastBarTimestamp, lastBarClose, predictions, timeframeMinutes = 15) {
        if (!this.chart || !predictions || predictions.length === 0) return;

        const timeframeSec = timeframeMinutes * 60;
        
        // Construct the line starting from the last known close
        const predictionPoints = [
            { time: lastBarTimestamp, value: lastBarClose }
        ];

        predictions.forEach((predVal, index) => {
            const futureTimestamp = lastBarTimestamp + (index + 1) * timeframeSec;
            predictionPoints.push({
                time: futureTimestamp,
                value: parseFloat(predVal.toFixed(8))
            });
        });

        // Update the prediction line series
        this.predictionSeries.setData(predictionPoints);
        
        // Auto scroll to make future predictions visible
        this.chart.timeScale().scrollToPosition(10, true);
    }
};

// Expose on window for browser scripts
if (typeof window !== 'undefined') {
    window.ForexChart = ForexChart;
}
