/**
 * Forex Data Engine
 * Generates high-fidelity historical candle data and simulates real-time tick feeds.
 * Provides standard technical indicators (SMA, EMA, RSI, MACD, Bollinger Bands).
 */

const ForexData = {
    // Config for standard Forex pairs
    PAIRS: {
        'EUR/USD': { basePrice: 1.0850, pipSize: 0.0001, decimals: 4, volatility: 0.0015, spreadPips: 1.2 },
        'GBP/USD': { basePrice: 1.2720, pipSize: 0.0001, decimals: 4, volatility: 0.0020, spreadPips: 1.6 },
        'USD/JPY': { basePrice: 156.40, pipSize: 0.01,   decimals: 2, volatility: 0.0025, spreadPips: 1.4 },
        'AUD/USD': { basePrice: 0.6650, pipSize: 0.0001, decimals: 4, volatility: 0.0018, spreadPips: 1.5 }
    },

    /**
     * Generates a sequence of historical candlestick bars.
     * Uses a random walk with drift, daily cycles, and noise.
     */
    generateHistoricalData(pairName, numBars = 1000, timeframeMinutes = 15) {
        const config = this.PAIRS[pairName];
        if (!config) throw new Error(`Unknown Forex pair: ${pairName}`);

        const data = [];
        let price = config.basePrice;
        const timeframeSec = timeframeMinutes * 60;
        
        // Start date: numBars intervals ago
        let currentTimestamp = Math.floor(Date.now() / 1000) - (numBars * timeframeSec);

        // Volatility scaler
        const vol = config.volatility;
        
        // Create cycles (e.g. sinusoidal long-term wave + daily wave)
        for (let i = 0; i < numBars; i++) {
            const date = new Date(currentTimestamp * 1000);
            const hour = date.getUTCHours();
            
            // Liquidity and volatility vary by session (Tokyo, London, NY)
            let sessionVolMultiplier = 1.0;
            if (hour >= 0 && hour < 8) sessionVolMultiplier = 0.7; // Asian session (quieter for EUR/USD)
            else if (hour >= 8 && hour < 12) sessionVolMultiplier = 1.5; // London overlap
            else if (hour >= 12 && hour < 17) sessionVolMultiplier = 1.8; // London/NY overlap (highest volume)
            else if (hour >= 17 && hour < 22) sessionVolMultiplier = 0.9; // NY close
            
            const currentVol = vol * sessionVolMultiplier;
            
            // Trend component (slow sin wave)
            const trend = 0.0001 * Math.sin(i / 100) + 0.00005 * Math.sin(i / 15);
            
            // Random walk step
            const randomChange = (Math.random() - 0.5) * 2 * currentVol * price;
            const newClose = price + randomChange + (trend * price);
            
            // Ensure no negative prices
            const close = Math.max(0.0001, newClose);
            const open = price;
            
            // Make high and low
            const maxSpread = currentVol * 1.5 * price;
            const high = Math.max(open, close) + Math.random() * maxSpread;
            const low = Math.min(open, close) - Math.random() * maxSpread;
            
            // Volatility-based volume
            const volume = Math.floor(100 + Math.random() * 900 * sessionVolMultiplier);

            data.push({
                time: currentTimestamp,
                open: parseFloat(open.toFixed(config.decimals)),
                high: parseFloat(high.toFixed(config.decimals)),
                low: parseFloat(low.toFixed(config.decimals)),
                close: parseFloat(close.toFixed(config.decimals)),
                volume: volume
            });

            price = close;
            currentTimestamp += timeframeSec;
        }

        return data;
    },

    /**
     * Technical Indicator: Simple Moving Average (SMA)
     */
    calculateSMA(data, period) {
        const sma = [];
        for (let i = 0; i < data.length; i++) {
            if (i < period - 1) {
                sma.push(null);
                continue;
            }
            let sum = 0;
            for (let j = 0; j < period; j++) {
                sum += data[i - j].close;
            }
            sma.push(parseFloat((sum / period).toFixed(8)));
        }
        return sma;
    },

    /**
     * Technical Indicator: Exponential Moving Average (EMA)
     */
    calculateEMA(data, period) {
        const ema = [];
        if (data.length === 0) return ema;

        const k = 2 / (period + 1);
        let emaVal = data[0].close; // Start with first close as initial EMA
        ema.push(parseFloat(emaVal.toFixed(8)));

        for (let i = 1; i < data.length; i++) {
            emaVal = data[i].close * k + emaVal * (1 - k);
            ema.push(parseFloat(emaVal.toFixed(8)));
        }

        // Pad the start to match SMA formatting (nulls for warm-up, optional but standard)
        for (let i = 0; i < period - 1; i++) {
            ema[i] = null;
        }

        return ema;
    },

    /**
     * Technical Indicator: Relative Strength Index (RSI)
     */
    calculateRSI(data, period = 14) {
        const rsi = [];
        if (data.length < period) {
            return new Array(data.length).fill(null);
        }

        let gains = 0;
        let losses = 0;

        // Warm up first period
        for (let i = 1; i <= period; i++) {
            const change = data[i].close - data[i - 1].close;
            if (change > 0) gains += change;
            else losses -= change;
        }

        let avgGain = gains / period;
        let avgLoss = losses / period;
        
        for (let i = 0; i < period; i++) {
            rsi.push(null);
        }
        
        let rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
        rsi.push(parseFloat((100 - 100 / (1 + rs)).toFixed(2)));

        for (let i = period + 1; i < data.length; i++) {
            const change = data[i].close - data[i - 1].close;
            let currentGain = change > 0 ? change : 0;
            let currentLoss = change < 0 ? -change : 0;

            // Wilder's smoothing technique
            avgGain = (avgGain * (period - 1) + currentGain) / period;
            avgLoss = (avgLoss * (period - 1) + currentLoss) / period;

            rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
            rsi.push(parseFloat((100 - 100 / (1 + rs)).toFixed(2)));
        }

        return rsi;
    },

    /**
     * Technical Indicator: Moving Average Convergence Divergence (MACD)
     */
    calculateMACD(data, fastPeriod = 12, slowPeriod = 26, signalPeriod = 9) {
        const fastEMA = this.calculateEMA(data, fastPeriod);
        const slowEMA = this.calculateEMA(data, slowPeriod);
        
        const macdLine = [];
        for (let i = 0; i < data.length; i++) {
            if (fastEMA[i] === null || slowEMA[i] === null) {
                macdLine.push(null);
            } else {
                macdLine.push(parseFloat((fastEMA[i] - slowEMA[i]).toFixed(8)));
            }
        }

        // Calculate Signal Line (EMA of MACD Line)
        const signalLine = [];
        // First valid MACD index is slowPeriod - 1
        const firstValidIndex = slowPeriod - 1;
        
        if (data.length < firstValidIndex + signalPeriod) {
            return {
                macd: new Array(data.length).fill(null),
                signal: new Array(data.length).fill(null),
                histogram: new Array(data.length).fill(null)
            };
        }

        // Pad signal line
        for (let i = 0; i < firstValidIndex + signalPeriod - 1; i++) {
            signalLine.push(null);
        }

        // Initialize Signal EMA
        let sum = 0;
        for (let i = firstValidIndex; i < firstValidIndex + signalPeriod; i++) {
            sum += macdLine[i];
        }
        let signalEMA = sum / signalPeriod;
        signalLine.push(parseFloat(signalEMA.toFixed(8)));

        const k = 2 / (signalPeriod + 1);
        for (let i = firstValidIndex + signalPeriod; i < data.length; i++) {
            signalEMA = macdLine[i] * k + signalEMA * (1 - k);
            signalLine.push(parseFloat(signalEMA.toFixed(8)));
        }

        // Calculate Histogram
        const histogram = [];
        for (let i = 0; i < data.length; i++) {
            if (macdLine[i] === null || signalLine[i] === null) {
                histogram.push(null);
            } else {
                histogram.push(parseFloat((macdLine[i] - signalLine[i]).toFixed(8)));
            }
        }

        return {
            macd: macdLine,
            signal: signalLine,
            histogram: histogram
        };
    },

    /**
     * Technical Indicator: Bollinger Bands
     */
    calculateBollingerBands(data, period = 20, multiplier = 2) {
        const sma = this.calculateSMA(data, period);
        const upper = [];
        const lower = [];

        for (let i = 0; i < data.length; i++) {
            if (sma[i] === null) {
                upper.push(null);
                lower.push(null);
                continue;
            }

            // Calculate standard deviation
            let sumSqDiff = 0;
            for (let j = 0; j < period; j++) {
                const diff = data[i - j].close - sma[i];
                sumSqDiff += diff * diff;
            }
            const stdDev = Math.sqrt(sumSqDiff / period);

            upper.push(parseFloat((sma[i] + stdDev * multiplier).toFixed(8)));
            lower.push(parseFloat((sma[i] - stdDev * multiplier).toFixed(8)));
        }

        return {
            basis: sma,
            upper: upper,
            lower: lower
        };
    },

    /**
     * Appends calculated indicators to the chart data format.
     */
    enrichData(data) {
        const sma50 = this.calculateSMA(data, 50);
        const sma200 = this.calculateSMA(data, 200);
        const rsi = this.calculateRSI(data, 14);
        const macdObj = this.calculateMACD(data, 12, 26, 9);
        const bbObj = this.calculateBollingerBands(data, 20, 2);

        return data.map((d, index) => ({
            ...d,
            sma50: sma50[index],
            sma200: sma200[index],
            rsi: rsi[index],
            macd: macdObj.macd[index],
            macdSignal: macdObj.signal[index],
            macdHist: macdObj.histogram[index],
            bbBasis: bbObj.basis[index],
            bbUpper: bbObj.upper[index],
            bbLower: bbObj.lower[index]
        }));
    }
};

// Universal export: supports both Node.js (CommonJS) and browser globals
if (typeof module !== 'undefined' && module.exports) {
    module.exports = ForexData;
} else if (typeof window !== 'undefined') {
    window.ForexData = ForexData;
}
