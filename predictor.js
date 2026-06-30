/**
 * Forex Machine Learning Predictor (TensorFlow.js)
 * Builds, trains, and runs predictive neural network models on currency price movements.
 * Uses percentage differences relative to the reference price to ensure scale-invariance across different currency pairs.
 */

const ForexPredictor = {
    model: null,
    isTraining: false,
    lookback: 20,      // Number of historical candles to analyze
    predictAhead: 8,  // Number of future candles to predict
    
    // Normalization parameters
    scaler: {
        xMean: null,
        xStd: null
    },

    /**
     * Prepares training features and targets from historical candle data.
     * Features:
     * - Past candle returns: (close[t - i] - close[t]) / close[t] for i = 1..lookback
     * - Technical indicators: RSI/100, (Close - SMA50)/Close, Bollinger Band % width, MACD/Close
     * Target:
     * - Future candle returns: (close[t + j] - close[t]) / close[t] for j = 1..predictAhead
     */
    prepareData(enrichedData) {
        const X = [];
        const y = [];
        const len = enrichedData.length;
        
        // Ensure we have enough data to look back and look forward
        for (let t = this.lookback; t < len - this.predictAhead; t++) {
            const currentClose = enrichedData[t].close;
            const features = [];
            
            // 1. Past close relative returns
            for (let i = 0; i < this.lookback; i++) {
                const prevClose = enrichedData[t - i].close;
                features.push((prevClose - currentClose) / currentClose);
            }
            
            // 2. Add indicators normalized to scale
            // RSI (0-100) -> scale to (0-1)
            const rsi = enrichedData[t].rsi !== null ? enrichedData[t].rsi / 100 : 0.5;
            features.push(rsi - 0.5); // Center around 0
            
            // Close relative to Bollinger Bands
            if (enrichedData[t].bbBasis && enrichedData[t].bbUpper && enrichedData[t].bbLower) {
                const range = enrichedData[t].bbUpper - enrichedData[t].bbLower;
                const bbPct = range > 0 ? (currentClose - enrichedData[t].bbLower) / range : 0.5;
                features.push(bbPct - 0.5);
            } else {
                features.push(0);
            }
            
            // Close relative to SMA50 & SMA200
            const sma50Diff = enrichedData[t].sma50 ? (currentClose - enrichedData[t].sma50) / currentClose : 0;
            const sma200Diff = enrichedData[t].sma200 ? (currentClose - enrichedData[t].sma200) / currentClose : 0;
            features.push(sma50Diff);
            features.push(sma200Diff);
            
            // MACD histogram relative to close
            const macdHist = enrichedData[t].macdHist ? enrichedData[t].macdHist / currentClose : 0;
            features.push(macdHist * 10); // scale up slightly for sensitivity

            X.push(features);

            // Targets: percentage change of next 'predictAhead' closes relative to currentClose
            const targets = [];
            for (let j = 1; j <= this.predictAhead; j++) {
                const futureClose = enrichedData[t + j].close;
                targets.push((futureClose - currentClose) / currentClose);
            }
            y.push(targets);
        }

        return { X, y };
    },

    /**
     * Builds a Neural Network model for multi-step forecasting.
     */
    buildModel(inputDim, outputDim) {
        const model = tf.sequential();
        
        // Input Dense Layer
        model.add(tf.layers.dense({
            units: 64,
            activation: 'relu',
            inputShape: [inputDim],
            kernelRegularizer: tf.regularizers.l2({ l2: 1e-4 })
        }));
        
        // Hidden Layer 1
        model.add(tf.layers.dense({
            units: 32,
            activation: 'relu',
            kernelRegularizer: tf.regularizers.l2({ l2: 1e-4 })
        }));
        
        // Dropout to prevent overfitting
        model.add(tf.layers.dropout({ rate: 0.1 }));

        // Hidden Layer 2
        model.add(tf.layers.dense({
            units: 16,
            activation: 'relu'
        }));
        
        // Output Layer: predicts percentage returns for the next N intervals
        model.add(tf.layers.dense({
            units: outputDim,
            activation: 'linear'
        }));

        model.compile({
            optimizer: tf.train.adam(0.005),
            loss: 'meanSquaredError',
            metrics: ['mae']
        });

        this.model = model;
        return model;
    },

    /**
     * Trains the model using TensorFlow.js
     */
    async train(enrichedData, epochs = 40, onEpochEnd) {
        if (this.isTraining) return;
        this.isTraining = true;

        try {
            const { X, y } = this.prepareData(enrichedData);
            if (X.length === 0) {
                throw new Error("Not enough data to prepare features.");
            }

            const inputDim = X[0].length;
            const outputDim = this.predictAhead;

            // Build new model
            this.buildModel(inputDim, outputDim);

            // Convert to Tensors
            const xsTensor = tf.tensor2d(X);
            const ysTensor = tf.tensor2d(y);

            // Standardize input features
            const moments = tf.moments(xsTensor, 0);
            this.scaler.xMean = moments.mean.dataSync();
            this.scaler.xStd = moments.variance.sqrt().dataSync();

            // Handle features with zero standard deviation
            const normalizedX = xsTensor.sub(moments.mean).div(moments.variance.sqrt().add(1e-8));

            // Train model
            await this.model.fit(normalizedX, ysTensor, {
                epochs: epochs,
                batchSize: 32,
                validationSplit: 0.15,
                shuffle: true,
                callbacks: {
                    onEpochEnd: (epoch, logs) => {
                        if (onEpochEnd) {
                            onEpochEnd(epoch + 1, epochs, logs.loss, logs.val_loss);
                        }
                    }
                }
            });

            // Cleanup tensors
            xsTensor.dispose();
            ysTensor.dispose();
            normalizedX.dispose();
            moments.mean.dispose();
            moments.variance.dispose();

        } finally {
            this.isTraining = false;
        }
    },

    /**
     * Generates predictions for the next N periods using the trained model.
     * Returns an array of predicted future prices.
     */
    predict(enrichedData) {
        if (!this.model) {
            return null;
        }

        const len = enrichedData.length;
        if (len < this.lookback) return null;

        const currentCandle = enrichedData[len - 1];
        const currentClose = currentCandle.close;
        
        // Build single feature vector
        const features = [];
        
        // 1. Past close relative returns
        for (let i = 0; i < this.lookback; i++) {
            const prevClose = enrichedData[len - 1 - i].close;
            features.push((prevClose - currentClose) / currentClose);
        }
        
        // 2. Indicators
        const rsi = currentCandle.rsi !== null ? currentCandle.rsi / 100 : 0.5;
        features.push(rsi - 0.5);
        
        if (currentCandle.bbBasis && currentCandle.bbUpper && currentCandle.bbLower) {
            const range = currentCandle.bbUpper - currentCandle.bbLower;
            const bbPct = range > 0 ? (currentClose - currentCandle.bbLower) / range : 0.5;
            features.push(bbPct - 0.5);
        } else {
            features.push(0);
        }
        
        const sma50Diff = currentCandle.sma50 ? (currentClose - currentCandle.sma50) / currentClose : 0;
        const sma200Diff = currentCandle.sma200 ? (currentClose - currentCandle.sma200) / currentClose : 0;
        features.push(sma50Diff);
        features.push(sma200Diff);
        
        const macdHist = currentCandle.macdHist ? currentCandle.macdHist / currentClose : 0;
        features.push(macdHist * 10);

        // Normalize feature vector using stored scaling parameters
        const normalizedFeatures = features.map((val, idx) => {
            const mean = this.scaler.xMean ? this.scaler.xMean[idx] : 0;
            const std = this.scaler.xStd ? this.scaler.xStd[idx] : 1;
            return (val - mean) / (std + 1e-8);
        });

        // Run prediction
        let predictions = [];
        tf.tidy(() => {
            const inputTensor = tf.tensor2d([normalizedFeatures]);
            const outputTensor = this.model.predict(inputTensor);
            const relativeReturns = outputTensor.dataSync(); // Array of size predictAhead
            
            // Map returns back to prices: price_j = currentClose * (1 + return_j)
            predictions = Array.from(relativeReturns).map(ret => {
                return currentClose * (1 + ret);
            });
        });

        return predictions;
    }
};

// Expose on window for browser scripts
if (typeof window !== 'undefined') {
    window.ForexPredictor = ForexPredictor;
} else if (typeof module !== 'undefined') {
    module.exports = ForexPredictor;
}
