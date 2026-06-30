/**
 * Forex Algorithmic Backtester
 * Simulates historical trades using technical strategies and Machine Learning.
 * Evaluates strategy profitability, drawdown, win rates, and generates equity curves.
 */

const ForexBacktester = {
    // Standard backtest settings
    defaultSettings: {
        initialBalance: 10000,
        lotSize: 0.1,         // Standard lot size (100,000 units of base currency)
        leverage: 100,       // 100:1 leverage
        spreadPips: 1.5,
        takeProfitPips: 50,
        stopLossPips: 30,
        commissionsPerLot: 5 // $5 round-turn commission per lot
    },

    /**
     * Runs a backtest on historical data with the specified strategy and parameters.
     */
    async run(data, strategyName, userSettings = {}, onProgress) {
        const settings = { ...this.defaultSettings, ...userSettings };
        const pairConfig = window.ForexData.PAIRS[settings.pairName || 'EUR/USD'];
        const pipVal = pairConfig.pipSize;
        const decimals = pairConfig.decimals;
        
        let balance = settings.initialBalance;
        let peakBalance = balance;
        let maxDrawdown = 0;
        
        const trades = [];
        const equityCurve = [];
        let activePosition = null;

        // Spread adjustment in price units
        const spreadOffset = settings.spreadPips * pipVal;
        
        // Setup strategy specific variables
        let mlModel = null;
        let startIdx = 50; // Warmup period for indicators

        if (strategyName === 'ML_PREDICT') {
            // ML strategy: Split data into 60% Train, 40% Test. Run ML backtest on the Test set.
            const trainCutoff = Math.floor(data.length * 0.60);
            startIdx = trainCutoff;
            
            if (onProgress) onProgress("Training ML model on historical data (60% training split)...", 10);
            
            // Build and train a temporary model for the backtest
            const trainData = data.slice(0, trainCutoff);
            const { X, y } = ForexPredictor.prepareData(trainData);
            
            if (X.length > 0) {
                const inputDim = X[0].length;
                const outputDim = ForexPredictor.predictAhead;
                
                // Build fresh model
                const model = tf.sequential();
                model.add(tf.layers.dense({ units: 32, activation: 'relu', inputShape: [inputDim] }));
                model.add(tf.layers.dense({ units: 16, activation: 'relu' }));
                model.add(tf.layers.dense({ units: outputDim, activation: 'linear' }));
                model.compile({ optimizer: tf.train.adam(0.01), loss: 'meanSquaredError' });
                
                const xsTensor = tf.tensor2d(X);
                const ysTensor = tf.tensor2d(y);
                
                const moments = tf.moments(xsTensor, 0);
                const xMean = moments.mean.dataSync();
                const xStd = moments.variance.sqrt().dataSync();
                const normalizedX = xsTensor.sub(moments.mean).div(moments.variance.sqrt().add(1e-8));
                
                // Fast training for backtest (15 epochs)
                await model.fit(normalizedX, ysTensor, {
                    epochs: 15,
                    batchSize: 64,
                    verbose: 0,
                    callbacks: {
                        onEpochEnd: (epoch) => {
                            if (onProgress) {
                                const pct = 10 + Math.floor((epoch / 15) * 80);
                                onProgress(`Training ML Model... Epoch ${epoch + 1}/15`, pct);
                            }
                        }
                    }
                });
                
                mlModel = { model, xMean, xStd };
                
                xsTensor.dispose();
                ysTensor.dispose();
                normalizedX.dispose();
                moments.mean.dispose();
                moments.variance.dispose();
            } else {
                throw new Error("Insufficient data for ML training in backtest.");
            }
        }

        if (onProgress) onProgress("Running historical simulation...", 90);

        // Run main backtest loop
        for (let i = startIdx; i < data.length; i++) {
            const candle = data[i];
            const currentClose = candle.close;
            const currentTime = candle.time;

            // Update equity curve
            let currentEquity = balance;
            if (activePosition) {
                const pnl = this.calculatePnL(activePosition, currentClose, pairConfig, settings);
                currentEquity = balance + pnl;
            }
            equityCurve.push({ time: currentTime, value: parseFloat(currentEquity.toFixed(2)) });
            
            // Track Drawdown
            if (currentEquity > peakBalance) {
                peakBalance = currentEquity;
            } else {
                const dd = ((peakBalance - currentEquity) / peakBalance) * 100;
                if (dd > maxDrawdown) maxDrawdown = dd;
            }

            // 1. Check existing position stop-loss / take-profit triggers
            if (activePosition) {
                const tpPrice = activePosition.takeProfit;
                const slPrice = activePosition.stopLoss;
                let closed = false;
                let closePrice = 0;
                let closeReason = '';

                // Buy SL/TP checking
                if (activePosition.type === 'BUY') {
                    if (candle.high >= tpPrice) {
                        closePrice = tpPrice;
                        closed = true;
                        closeReason = 'Take Profit';
                    } else if (candle.low <= slPrice) {
                        closePrice = slPrice;
                        closed = true;
                        closeReason = 'Stop Loss';
                    }
                } 
                // Sell SL/TP checking
                else if (activePosition.type === 'SELL') {
                    if (candle.low <= tpPrice) {
                        closePrice = tpPrice;
                        closed = true;
                        closeReason = 'Take Profit';
                    } else if (candle.high >= slPrice) {
                        closePrice = slPrice;
                        closed = true;
                        closeReason = 'Stop Loss';
                    }
                }

                if (closed) {
                    const pnl = this.calculatePnL(activePosition, closePrice, pairConfig, settings);
                    balance += pnl;
                    
                    trades.push({
                        ...activePosition,
                        closeTime: currentTime,
                        closePrice: parseFloat(closePrice.toFixed(decimals)),
                        pnl: parseFloat(pnl.toFixed(2)),
                        result: pnl >= 0 ? 'WIN' : 'LOSS',
                        closeReason: closeReason
                    });
                    
                    activePosition = null;
                }
            }

            // 2. Generate Signals & Enter Trades (if no active position)
            if (!activePosition) {
                let signal = 'HOLD'; // BUY, SELL, HOLD

                if (strategyName === 'RSI') {
                    const prevRsi = data[i - 1].rsi;
                    const rsi = candle.rsi;
                    
                    if (prevRsi !== null && rsi !== null) {
                        // Mean reversion: RSI falls below 30 then crosses back above -> BUY
                        if (prevRsi < 30 && rsi >= 30) {
                            signal = 'BUY';
                        }
                        // RSI rises above 70 then crosses back below -> SELL
                        else if (prevRsi > 70 && rsi <= 70) {
                            signal = 'SELL';
                        }
                    }
                } 
                else if (strategyName === 'SMA_CROSS') {
                    const prevSma50 = data[i - 1].sma50;
                    const prevSma200 = data[i - 1].sma200;
                    const sma50 = candle.sma50;
                    const sma200 = candle.sma200;

                    if (prevSma50 && prevSma200 && sma50 && sma200) {
                        // Golden cross: SMA 50 crosses above SMA 200 -> BUY
                        if (prevSma50 <= prevSma200 && sma50 > sma200) {
                            signal = 'BUY';
                        }
                        // Death cross: SMA 50 crosses below SMA 200 -> SELL
                        else if (prevSma50 >= prevSma200 && sma50 < sma200) {
                            signal = 'SELL';
                        }
                    }
                } 
                else if (strategyName === 'ML_PREDICT' && mlModel) {
                    // Prepare features for candle i
                    const features = [];
                    // Past close returns
                    for (let k = 0; k < ForexPredictor.lookback; k++) {
                        const prevClose = data[i - k].close;
                        features.push((prevClose - currentClose) / currentClose);
                    }
                    
                    const rsi = candle.rsi !== null ? candle.rsi / 100 : 0.5;
                    features.push(rsi - 0.5);
                    
                    if (candle.bbBasis && candle.bbUpper && candle.bbLower) {
                        const range = candle.bbUpper - candle.bbLower;
                        const bbPct = range > 0 ? (currentClose - candle.bbLower) / range : 0.5;
                        features.push(bbPct - 0.5);
                    } else {
                        features.push(0);
                    }
                    
                    const sma50Diff = candle.sma50 ? (currentClose - candle.sma50) / currentClose : 0;
                    const sma200Diff = candle.sma200 ? (currentClose - candle.sma200) / currentClose : 0;
                    features.push(sma50Diff);
                    features.push(sma200Diff);
                    
                    const macdHist = candle.macdHist ? candle.macdHist / currentClose : 0;
                    features.push(macdHist * 10);

                    // Scale
                    const normalizedFeatures = features.map((val, idx) => {
                        const mean = mlModel.xMean[idx] || 0;
                        const std = mlModel.xStd[idx] || 1;
                        return (val - mean) / (std + 1e-8);
                    });

                    // Run prediction
                    let predictedGrowth = 0;
                    tf.tidy(() => {
                        const inputTensor = tf.tensor2d([normalizedFeatures]);
                        const outputTensor = mlModel.model.predict(inputTensor);
                        const predictionArr = outputTensor.dataSync();
                        // Sum the predicted returns for the target horizon to see net trend direction
                        predictedGrowth = predictionArr.reduce((sum, val) => sum + val, 0);
                    });

                    // Enter trades if forecasted trend magnitude is strong enough (e.g. > 0.1% cumulative move)
                    const entryThreshold = 0.001;
                    if (predictedGrowth > entryThreshold) {
                        signal = 'BUY';
                    } else if (predictedGrowth < -entryThreshold) {
                        signal = 'SELL';
                    }
                }

                // Execute Signal
                if (signal === 'BUY') {
                    const entryPrice = currentClose + (spreadOffset / 2); // buy at Ask
                    activePosition = {
                        type: 'BUY',
                        openTime: currentTime,
                        openPrice: parseFloat(entryPrice.toFixed(decimals)),
                        takeProfit: parseFloat((entryPrice + settings.takeProfitPips * pipVal).toFixed(decimals)),
                        stopLoss: parseFloat((entryPrice - settings.stopLossPips * pipVal).toFixed(decimals)),
                        sizeLots: settings.lotSize
                    };
                    balance -= settings.commissionsPerLot * settings.lotSize; // Subtract commissions
                } 
                else if (signal === 'SELL') {
                    const entryPrice = currentClose - (spreadOffset / 2); // sell at Bid
                    activePosition = {
                        type: 'SELL',
                        openTime: currentTime,
                        openPrice: parseFloat(entryPrice.toFixed(decimals)),
                        takeProfit: parseFloat((entryPrice - settings.takeProfitPips * pipVal).toFixed(decimals)),
                        stopLoss: parseFloat((entryPrice + settings.stopLossPips * pipVal).toFixed(decimals)),
                        sizeLots: settings.lotSize
                    };
                    balance -= settings.commissionsPerLot * settings.lotSize;
                }
            }
        }

        // Clean up open models if any to prevent memory leaks
        if (mlModel && mlModel.model) {
            mlModel.model.dispose();
        }

        if (onProgress) onProgress("Finalizing metrics...", 100);

        // Calculate final stats
        const winningTrades = trades.filter(t => t.pnl > 0).length;
        const losingTrades = trades.filter(t => t.pnl <= 0).length;
        const winRate = trades.length > 0 ? (winningTrades / trades.length) * 100 : 0;
        
        let grossProfits = 0;
        let grossLosses = 0;
        trades.forEach(t => {
            if (t.pnl > 0) grossProfits += t.pnl;
            else grossLosses += Math.abs(t.pnl);
        });

        const profitFactor = grossLosses > 0 ? grossProfits / grossLosses : grossProfits > 0 ? 99.9 : 0;
        const netProfit = balance - settings.initialBalance;

        // Calculate simple Sharpe Ratio (ratio of avg trade returns to standard deviation of trade returns)
        let sharpeRatio = 0;
        if (trades.length > 1) {
            const returns = trades.map(t => t.pnl);
            const meanReturn = returns.reduce((a, b) => a + b, 0) / returns.length;
            const variance = returns.reduce((sq, val) => sq + Math.pow(val - meanReturn, 2), 0) / (returns.length - 1);
            const stdDev = Math.sqrt(variance);
            sharpeRatio = stdDev > 0 ? (meanReturn / stdDev) * Math.sqrt(252) : 0; // Annualized (approx)
        }

        return {
            strategyName,
            netProfit: parseFloat(netProfit.toFixed(2)),
            initialBalance: settings.initialBalance,
            finalBalance: parseFloat(balance.toFixed(2)),
            totalTrades: trades.length,
            winRate: parseFloat(winRate.toFixed(2)),
            profitFactor: parseFloat(profitFactor.toFixed(2)),
            maxDrawdown: parseFloat(maxDrawdown.toFixed(2)),
            sharpeRatio: parseFloat(sharpeRatio.toFixed(2)),
            trades,
            equityCurve
        };
    },

    /**
     * Calculates Profit & Loss (PnL) in USD for a trade based on lot size and pip movements.
     */
    calculatePnL(position, currentPrice, pairConfig, settings) {
        const sizeLots = position.sizeLots;
        const units = sizeLots * 100000; // 1 Lot = 100k units of base currency
        const decimals = pairConfig.decimals;
        
        let pipsMoved = 0;
        if (position.type === 'BUY') {
            pipsMoved = (currentPrice - position.openPrice) / pairConfig.pipSize;
        } else {
            pipsMoved = (position.openPrice - currentPrice) / pairConfig.pipSize;
        }

        // Standard profit calculation: 
        // PnL = (Pips Moved) * (Pip Value per 1 Lot for that pair). 
        // For major pairs quoted against USD, 1 pip of a standard lot = $10. 
        // For USD/JPY, we convert by dividing by USDJPY price, but simplified: 
        // 1 Pip move for 0.1 Lot is generally $1 USD (for EURUSD, GBPUSD), 
        // for JPY it varies but around $0.65 - $0.90 USD. Let's simplify standard Pip Value formulas:
        const pipValueUSD = pairConfig.decimals === 2 ? (10 / currentPrice) : 10; // USD/JPY pip value calculation
        
        const grossPnL = pipsMoved * (pipValueUSD * sizeLots);
        return grossPnL;
    }
};

// Expose on window for browser scripts
if (typeof window !== 'undefined') {
    window.ForexBacktester = ForexBacktester;
} else if (typeof module !== 'undefined') {
    module.exports = ForexBacktester;
}
