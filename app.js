/**
 * Forex AI Dashboard Core Logic (app.js) — Live Broker Integration Edition
 * All market data, order placement, and account state is now driven through the
 * Node.js backend server (server.js) via REST API calls and a persistent WebSocket.
 */

// ==========================================
// DOM ELEMENT CACHE
// ==========================================
const DOM = {
    navItems: document.querySelectorAll('.nav-item'),
    tabViews: document.querySelectorAll('.tab-view'),
    headerTitle: document.getElementById('header-title'),
    pairSelect: document.getElementById('pair-select'),
    timeframeSelect: document.getElementById('timeframe-select'),
    chartPairIndicator: document.getElementById('chart-pair-indicator'),
    headerBalance: document.getElementById('header-balance'),
    headerEquity: document.getElementById('header-equity'),
    headerPnL: document.getElementById('header-pnl'),
    dashBalance: document.getElementById('dash-balance'),
    dashProfit: document.getElementById('dash-profit'),
    dashProfitPct: document.getElementById('dash-profit-pct'),
    dashWinrate: document.getElementById('dash-winrate'),
    dashTotalTrades: document.getElementById('dash-total-trades'),
    dashMarginLevel: document.getElementById('dash-margin-level'),
    dashFreeMargin: document.getElementById('dash-free-margin'),
    dashPositionsBody: document.getElementById('dash-positions-body'),
    dashTradesBody: document.getElementById('dash-trades-body'),
    dashMlStatus: document.getElementById('dash-ml-status'),
    sentimentPointer: document.getElementById('sentiment-pointer'),
    sentimentVal: document.getElementById('sentiment-val'),
    marginCard: document.getElementById('margin-card'),
    btnTrainModel: document.getElementById('btn-train-model'),
    trainEpochs: document.getElementById('train-epochs'),
    trainProgressBar: document.getElementById('train-progress-bar'),
    trainProgressFill: document.getElementById('train-progress-fill'),
    trainStatus: document.getElementById('train-status'),
    trainEpochCounter: document.getElementById('train-epoch-counter'),
    trainLoss: document.getElementById('train-loss'),
    trainValLoss: document.getElementById('train-val-loss'),
    lossCanvas: document.getElementById('loss-canvas'),
    btnRunPrediction: document.getElementById('btn-run-prediction'),
    forecastTableBody: document.getElementById('forecast-table-body'),
    toggleSma50: document.getElementById('toggle-sma50'),
    toggleSma200: document.getElementById('toggle-sma200'),
    toggleBb: document.getElementById('toggle-bb'),
    backtestStrategy: document.getElementById('backtest-strategy'),
    backtestLots: document.getElementById('backtest-lots'),
    backtestLeverage: document.getElementById('backtest-leverage'),
    backtestTp: document.getElementById('backtest-tp'),
    backtestSl: document.getElementById('backtest-sl'),
    btnRunBacktest: document.getElementById('btn-run-backtest'),
    btActiveStrategyLabel: document.getElementById('backtest-active-strategy-label'),
    btNetProfit: document.getElementById('bt-net-profit'),
    btWinRate: document.getElementById('bt-win-rate'),
    btProfitFactor: document.getElementById('bt-profit-factor'),
    btDrawdown: document.getElementById('bt-drawdown'),
    backtestTradesBody: document.getElementById('backtest-trades-body'),
    equityCurveContainer: document.getElementById('equity-curve-container'),
    simPairLabel: document.getElementById('sim-pair-label'),
    simSpreadVal: document.getElementById('sim-spread-val'),
    simTickerPrice: document.getElementById('sim-ticker-price'),
    simLots: document.getElementById('sim-lots'),
    simTp: document.getElementById('sim-tp'),
    simSl: document.getElementById('sim-sl'),
    btnSimBuy: document.getElementById('btn-sim-buy'),
    btnSimSell: document.getElementById('btn-sim-sell'),
    simPositionsBody: document.getElementById('sim-positions-body'),
    simMarginUsedBadge: document.getElementById('sim-margin-used'),
    simLedgerBalance: document.getElementById('sim-ledger-balance'),
    simLedgerEquity: document.getElementById('sim-ledger-equity'),
    simLedgerMarginUsed: document.getElementById('sim-ledger-margin-used'),
    simLedgerFreeMargin: document.getElementById('sim-ledger-free-margin'),
    fullNewsList: document.getElementById('full-news-list'),

    // Broker settings modal
    brokerStatusTrigger: document.getElementById('broker-status-trigger'),
    brokerModal: document.getElementById('broker-settings-modal'),
    closeBrokerModal: document.getElementById('close-broker-modal'),
    settingsBrokerMode: document.getElementById('settings-broker-mode'),
    oandaCredentialsPane: document.getElementById('oanda-credentials-pane'),
    settingsOandaToken: document.getElementById('settings-oanda-token'),
    settingsOandaAccount: document.getElementById('settings-oanda-account'),
    btnSaveBrokerSettings: document.getElementById('btn-save-broker-settings'),
    headerBrokerStatus: document.getElementById('header-broker-status'),
    headerStatusDot: document.getElementById('header-status-dot'),
};

// ==========================================
// APPLICATION STATE
// ==========================================
const STATE = {
    activeTab: 'dashboard',
    activePair: 'EUR/USD',
    timeframeMin: 15,

    // Chart data (updated from backend)
    historicalData: [],

    // Live price tracker per pair (from WebSocket)
    livePrices: {
        'EUR/USD': { bid: 1.0849, ask: 1.0851, close: 1.0850, time: Math.floor(Date.now() / 1000) },
        'GBP/USD': { bid: 1.2719, ask: 1.2721, close: 1.2720, time: Math.floor(Date.now() / 1000) },
        'USD/JPY': { bid: 156.39, ask: 156.41, close: 156.40, time: Math.floor(Date.now() / 1000) },
        'AUD/USD': { bid: 0.6649, ask: 0.6651, close: 0.6650, time: Math.floor(Date.now() / 1000) },
    },

    // Account state (polled from backend)
    balance: 10000.00,
    equity: 10000.00,
    marginUsed: 0,
    freeMargin: 10000.00,
    openPositions: [],
    closedTrades: [],

    // ML Training State
    isMlTrained: false,
    trainingLossHistory: [],
    trainingValLossHistory: [],

    // Broker config (matches server defaults)
    brokerMode: 'MOCK',

    // Backtester equity curve chart
    btEquityChart: null,
    btEquitySeries: null,

    // News events
    newsEvents: [],

    // WebSocket reference
    ws: null,
    wsReconnectTimer: null,

    // Candle accumulation tracking for live chart updates
    candleTickCounts: {},
    candleTickLimit: 15,
};

// News templates for mock-side random generation
const NEWS_TEMPLATES = [
    { text: "Federal Reserve hints at interest rate hikes to combat inflation", impact: "high", pairDrift: { 'EUR/USD': -0.005, 'GBP/USD': -0.005, 'USD/JPY': 0.8, 'AUD/USD': -0.004 } },
    { text: "European Central Bank expands stimulus program; Euro weakens", impact: "medium", pairDrift: { 'EUR/USD': -0.003, 'GBP/USD': 0.001, 'USD/JPY': 0.1, 'AUD/USD': 0 } },
    { text: "Bank of Japan intervenes in FX markets to support yen", impact: "high", pairDrift: { 'EUR/USD': 0.001, 'GBP/USD': 0.001, 'USD/JPY': -1.2, 'AUD/USD': 0.001 } },
    { text: "UK unemployment rates hit historic low; Sterling rallies", impact: "medium", pairDrift: { 'EUR/USD': -0.001, 'GBP/USD': 0.004, 'USD/JPY': 0.2, 'AUD/USD': 0 } },
    { text: "US Retail Sales data beats expectations; safe-haven dollar in demand", impact: "low", pairDrift: { 'EUR/USD': -0.001, 'GBP/USD': -0.001, 'USD/JPY': 0.15, 'AUD/USD': -0.001 } },
    { text: "China industrial output slows; commodity currencies retreat", impact: "medium", pairDrift: { 'EUR/USD': -0.001, 'GBP/USD': -0.001, 'USD/JPY': 0.05, 'AUD/USD': -0.005 } },
    { text: "OPEC agrees to cut crude output; oil surges; inflation fears rise", impact: "high", pairDrift: { 'EUR/USD': -0.002, 'GBP/USD': -0.001, 'USD/JPY': 0.3, 'AUD/USD': 0.003 } },
    { text: "Geopolitical tensions trigger gold and safe-haven flows", impact: "high", pairDrift: { 'EUR/USD': -0.003, 'GBP/USD': -0.003, 'USD/JPY': -0.6, 'AUD/USD': -0.003 } },
];

// ==========================================
// APPLICATION INITIALIZATION
// ==========================================
function initApp() {
    // Tab navigation
    DOM.navItems.forEach(item => {
        item.addEventListener('click', () => switchTab(item.getAttribute('data-tab')));
    });

    // Pair & timeframe selectors
    DOM.pairSelect.addEventListener('change', e => {
        STATE.activePair = e.target.value;
        loadMarketData();
        updateTickerLabels();
    });
    DOM.timeframeSelect.addEventListener('change', e => {
        STATE.timeframeMin = parseInt(e.target.value);
        loadMarketData();
    });

    // Chart indicator toggles
    DOM.toggleSma50.addEventListener('click', () => {
        DOM.toggleSma50.classList.toggle('active');
        ForexChart.setIndicatorVisibility('sma50', DOM.toggleSma50.classList.contains('active'));
    });
    DOM.toggleSma200.addEventListener('click', () => {
        DOM.toggleSma200.classList.toggle('active');
        ForexChart.setIndicatorVisibility('sma200', DOM.toggleSma200.classList.contains('active'));
    });
    DOM.toggleBb.addEventListener('click', () => {
        DOM.toggleBb.classList.toggle('active');
        ForexChart.setIndicatorVisibility('bollinger', DOM.toggleBb.classList.contains('active'));
    });

    // ML training & prediction
    DOM.btnTrainModel.addEventListener('click', runMLTraining);
    DOM.btnRunPrediction.addEventListener('click', runMLPrediction);

    // Backtester
    DOM.btnRunBacktest.addEventListener('click', runHistoricalBacktest);

    // Paper trading orders
    DOM.btnSimBuy.addEventListener('click', () => executeLiveOrder('BUY'));
    DOM.btnSimSell.addEventListener('click', () => executeLiveOrder('SELL'));

    // Broker settings modal
    DOM.brokerStatusTrigger.addEventListener('click', () => {
        DOM.brokerModal.style.display = 'flex';
    });
    DOM.closeBrokerModal.addEventListener('click', () => {
        DOM.brokerModal.style.display = 'none';
    });
    DOM.brokerModal.addEventListener('click', e => {
        if (e.target === DOM.brokerModal) DOM.brokerModal.style.display = 'none';
    });
    DOM.settingsBrokerMode.addEventListener('change', () => {
        DOM.oandaCredentialsPane.style.display =
            DOM.settingsBrokerMode.value === 'OANDA' ? 'flex' : 'none';
    });
    DOM.btnSaveBrokerSettings.addEventListener('click', saveBrokerSettings);

    // Initial load
    loadBrokerConfig();
    loadMarketData();
    updateTickerLabels();

    // Start WebSocket connection to server
    connectWebSocket();

    // Poll backend account state every 2 seconds
    setInterval(pollAccountState, 2000);

    // Poll backend positions every 1.5 seconds
    setInterval(pollPositions, 1500);

    // Poll closed trades every 5 seconds
    setInterval(pollClosedTrades, 5000);

    // Simulate news events locally (random macro events)
    for (let i = 0; i < 5; i++) injectMacroNews(true);
    renderNewsList();
    setInterval(() => {
        injectMacroNews(false);
        renderNewsList();
        // Send news drift shock to backend mock server
        const event = STATE.newsEvents[0];
        if (event && STATE.brokerMode === 'MOCK') {
            const driftMap = NEWS_TEMPLATES.find(t => t.text === event.text);
            if (driftMap && driftMap.pairDrift[STATE.activePair]) {
                fetch('/api/news-shock', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ drift: driftMap.pairDrift[STATE.activePair] })
                }).catch(() => {});
            }
        }
    }, 45000);
}

// ==========================================
// TAB NAVIGATION
// ==========================================
function switchTab(tabId) {
    DOM.navItems.forEach(item =>
        item.classList.toggle('active', item.getAttribute('data-tab') === tabId)
    );
    DOM.tabViews.forEach(view =>
        view.classList.toggle('active', view.id === `tab-${tabId}`)
    );
    STATE.activeTab = tabId;
    const titles = {
        dashboard: "Dashboard Overview",
        charts: "AI Charting & Predictive Analysis",
        backtester: "Strategy Backtesting & Optimization",
        simulator: "Live Paper Trading Simulator",
        news: "Global News & Volatility Sentiments"
    };
    DOM.headerTitle.innerText = titles[tabId] || "Forex AI Dashboard";

    if (tabId === 'charts') {
        setTimeout(() => ForexChart.resize(), 50);
    } else if (tabId === 'backtester' && STATE.btEquityChart) {
        setTimeout(() => {
            const c = DOM.equityCurveContainer;
            STATE.btEquityChart.resize(c.clientWidth, c.clientHeight);
        }, 50);
    }
}

// ==========================================
// BROKER SETTINGS
// ==========================================
async function loadBrokerConfig() {
    try {
        const res = await fetch('/api/config');
        const cfg = await res.json();
        STATE.brokerMode = cfg.mode;
        updateBrokerStatusUI(cfg.mode);
        DOM.settingsBrokerMode.value = cfg.mode;
    } catch (e) {
        updateBrokerStatusUI('OFFLINE');
    }
}

async function saveBrokerSettings() {
    const mode = DOM.settingsBrokerMode.value;
    const token = DOM.settingsOandaToken.value.trim();
    const accountId = DOM.settingsOandaAccount.value.trim();

    DOM.btnSaveBrokerSettings.disabled = true;
    DOM.btnSaveBrokerSettings.innerText = 'Connecting...';

    try {
        const res = await fetch('/api/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode, token, accountId })
        });
        const result = await res.json();
        STATE.brokerMode = result.mode;
        updateBrokerStatusUI(result.mode);
        DOM.brokerModal.style.display = 'none';

        // Reload chart data with new broker source
        await loadMarketData();

        // Reconnect WebSocket to get the new stream
        connectWebSocket();
    } catch (e) {
        alert(`Failed to update broker configuration: ${e.message}`);
    } finally {
        DOM.btnSaveBrokerSettings.disabled = false;
        DOM.btnSaveBrokerSettings.innerText = 'Apply & Connect API';
    }
}

function updateBrokerStatusUI(mode) {
    const statusDot = DOM.headerStatusDot;
    const statusLabel = DOM.headerBrokerStatus;

    const configs = {
        MOCK: { color: 'purple', text: 'Mock Server', dotClass: 'purple' },
        OANDA: { color: 'green', text: 'OANDA Demo', dotClass: 'green' },
        OFFLINE: { color: 'red', text: 'Offline', dotClass: 'red' }
    };
    const c = configs[mode] || configs.OFFLINE;

    statusDot.className = `status-dot ${c.dotClass}`;
    statusDot.style.cssText = `width:7.5px;height:7.5px;border-radius:50%;display:inline-block;`;
    statusLabel.innerHTML = `<span class="status-dot ${c.dotClass}" style="width:7.5px;height:7.5px;border-radius:50%;display:inline-block;margin-right:6px;"></span>${c.text}`;
}

// ==========================================
// WEBSOCKET REAL-TIME FEED
// ==========================================
function connectWebSocket() {
    if (STATE.ws) {
        STATE.ws.onclose = null;
        STATE.ws.close();
        STATE.ws = null;
    }
    if (STATE.wsReconnectTimer) {
        clearTimeout(STATE.wsReconnectTimer);
        STATE.wsReconnectTimer = null;
    }

    const wsUrl = `ws://${window.location.host}/ws`;
    STATE.ws = new WebSocket(wsUrl);

    STATE.ws.onopen = () => {
        console.log('WebSocket connected to backend price stream.');
        updateBrokerStatusUI(STATE.brokerMode);
    };

    STATE.ws.onmessage = (event) => {
        try {
            const msg = JSON.parse(event.data);
            if (msg.type === 'TICK') {
                handleIncomingTick(msg);
            }
        } catch (e) {
            console.error('WS message parse error:', e);
        }
    };

    STATE.ws.onerror = () => {
        updateBrokerStatusUI('OFFLINE');
    };

    STATE.ws.onclose = () => {
        updateBrokerStatusUI('OFFLINE');
        // Auto-reconnect every 4 seconds
        STATE.wsReconnectTimer = setTimeout(connectWebSocket, 4000);
    };
}

function handleIncomingTick(msg) {
    const { pair, bid, ask, close, time } = msg;

    // Update live price cache
    STATE.livePrices[pair] = { bid, ask, close, time };

    const config = ForexData.PAIRS[pair];
    if (!config) return;

    // Update price ticker on paper trading tab
    if (pair === STATE.activePair && STATE.activeTab === 'simulator') {
        const prevClose = STATE.historicalData.length > 1
            ? STATE.historicalData[STATE.historicalData.length - 2]?.close || close
            : close;
        const dir = close >= prevClose ? 'up' : 'down';
        DOM.simTickerPrice.innerText = close.toFixed(config.decimals);
        DOM.simTickerPrice.className = `ticker-big-price flash-${dir}`;
        setTimeout(() => { DOM.simTickerPrice.className = 'ticker-big-price'; }, 150);
    }

    // Update live candle in historical data for the active pair
    if (pair === STATE.activePair && STATE.historicalData.length > 0) {
        const lastBar = STATE.historicalData[STATE.historicalData.length - 1];
        lastBar.close = close;
        lastBar.high = Math.max(lastBar.high, close);
        lastBar.low = Math.min(lastBar.low, close);

        // Candle tick counting → close candle and open a new one periodically
        if (!STATE.candleTickCounts[pair]) STATE.candleTickCounts[pair] = 0;
        STATE.candleTickCounts[pair]++;

        if (STATE.candleTickCounts[pair] >= STATE.candleTickLimit) {
            STATE.candleTickCounts[pair] = 0;
            STATE.historicalData = ForexData.enrichData(STATE.historicalData);
            const newTime = lastBar.time + (STATE.timeframeMin * 60);
            STATE.historicalData.push({
                time: newTime, open: close, high: close, low: close, close, volume: 0
            });
            if (STATE.historicalData.length > 1000) STATE.historicalData.shift();

            // Auto-run prediction on candle close if model is ready
            if (STATE.isMlTrained) setTimeout(runMLPrediction, 100);
        }

        // Push updated candle to chart
        ForexChart.updateData(STATE.historicalData);
    }
}

// ==========================================
// MARKET DATA LOADING (via backend REST)
// ==========================================
async function loadMarketData() {
    try {
        const res = await fetch(`/api/history?pair=${encodeURIComponent(STATE.activePair)}&interval=${STATE.timeframeMin}&count=800`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        STATE.historicalData = await res.json();
    } catch (e) {
        console.warn('Failed to fetch history from backend, using local generation:', e.message);
        // Fallback: generate locally if server not reachable
        STATE.historicalData = ForexData.generateHistoricalData(STATE.activePair, 800, STATE.timeframeMin);
        STATE.historicalData = ForexData.enrichData(STATE.historicalData);
    }

    if (!ForexChart.chart) {
        ForexChart.init('main-chart-container');
    }
    ForexChart.updateData(STATE.historicalData);
    if (ForexChart.predictionSeries) ForexChart.predictionSeries.setData([]);

    // Reset ML state when pair or timeframe changes
    STATE.isMlTrained = false;
    DOM.btnRunPrediction.disabled = true;
    DOM.dashMlStatus.innerText = 'UNTRAINED';
    DOM.dashMlStatus.style.color = 'var(--color-warning)';
    DOM.forecastTableBody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:var(--text-muted);">Train the model to see future price predictions.</td></tr>`;
    STATE.trainingLossHistory = [];
    STATE.trainingValLossHistory = [];
    drawLossCurve();

    updateTickerLabels();
}

function updateTickerLabels() {
    const config = ForexData.PAIRS[STATE.activePair] || {};
    DOM.simPairLabel.innerText = STATE.activePair;
    DOM.simSpreadVal.innerText = `Spread: ${config.spreadPips || 1.5} pips`;
    DOM.chartPairIndicator.innerText = `${STATE.activePair} (${STATE.timeframeMin}M)`;
}

// ==========================================
// ACCOUNT & POSITIONS POLLING (backend REST)
// ==========================================
async function pollAccountState() {
    try {
        const res = await fetch('/api/account');
        if (!res.ok) return;
        const data = await res.json();
        STATE.balance = data.balance;
        STATE.equity = data.equity;
        STATE.marginUsed = data.marginUsed;
        STATE.freeMargin = data.freeMargin;
        updateLedgerUI();
    } catch (e) { /* silent fail */ }
}

async function pollPositions() {
    try {
        const res = await fetch('/api/positions');
        if (!res.ok) return;
        STATE.openPositions = await res.json();
        renderPositionTables();
    } catch (e) { /* silent fail */ }
}

async function pollClosedTrades() {
    try {
        const res = await fetch('/api/history/trades');
        if (!res.ok) return;
        STATE.closedTrades = await res.json();
        renderClosedTradesTable();
        renderDashboardStats();
    } catch (e) { /* silent fail */ }
}

// ==========================================
// PAPER ORDER EXECUTION (via backend REST)
// ==========================================
async function executeLiveOrder(type) {
    const config = ForexData.PAIRS[STATE.activePair];
    const lots = parseFloat(DOM.simLots.value) || 0.1;
    const tpPips = parseFloat(DOM.simTp.value) || 50;
    const slPips = parseFloat(DOM.simSl.value) || 30;
    const currentPrice = STATE.livePrices[STATE.activePair]?.close || 0;

    const spreadOffset = config.spreadPips * config.pipSize;
    const entryPrice = type === 'BUY' ? currentPrice + spreadOffset / 2 : currentPrice - spreadOffset / 2;
    const takeProfit = type === 'BUY'
        ? parseFloat((entryPrice + tpPips * config.pipSize).toFixed(config.decimals))
        : parseFloat((entryPrice - tpPips * config.pipSize).toFixed(config.decimals));
    const stopLoss = type === 'BUY'
        ? parseFloat((entryPrice - slPips * config.pipSize).toFixed(config.decimals))
        : parseFloat((entryPrice + slPips * config.pipSize).toFixed(config.decimals));

    DOM.btnSimBuy.disabled = true;
    DOM.btnSimSell.disabled = true;

    try {
        const res = await fetch('/api/order', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pair: STATE.activePair, type, lots, takeProfit, stopLoss })
        });
        const result = await res.json();
        if (!result.success) {
            alert(`Order Failed: ${result.error}`);
        } else {
            // Immediately poll positions
            await pollPositions();
            await pollAccountState();
        }
    } catch (e) {
        alert(`Network error placing order: ${e.message}`);
    } finally {
        DOM.btnSimBuy.disabled = false;
        DOM.btnSimSell.disabled = false;
    }
}

async function closeLivePosition(positionId) {
    try {
        const res = await fetch(`/api/order/${encodeURIComponent(positionId)}/close`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        const result = await res.json();
        if (!result.success) {
            alert(`Close Failed: ${result.error}`);
        } else {
            await pollPositions();
            await pollAccountState();
            await pollClosedTrades();
        }
    } catch (e) {
        alert(`Network error closing position: ${e.message}`);
    }
}

// Expose globally for table button onclick handlers
window.closeLivePosition = closeLivePosition;

// ==========================================
// UI RENDERING
// ==========================================
function updateLedgerUI() {
    const fmt = v => `$${parseFloat(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const unrealized = STATE.equity - STATE.balance;

    DOM.headerBalance.innerText = fmt(STATE.balance);
    DOM.headerEquity.innerText = fmt(STATE.equity);
    DOM.headerPnL.innerText = (unrealized >= 0 ? '+' : '') + fmt(unrealized);
    DOM.headerPnL.className = `badge-value ${unrealized >= 0 ? 'profit' : 'loss'}`;

    if (STATE.activeTab === 'simulator') {
        DOM.simMarginUsedBadge.innerText = `Used Margin: ${fmt(STATE.marginUsed)}`;
        DOM.simLedgerBalance.innerText = fmt(STATE.balance);
        DOM.simLedgerEquity.innerText = fmt(STATE.equity);
        DOM.simLedgerMarginUsed.innerText = fmt(STATE.marginUsed);
        DOM.simLedgerFreeMargin.innerText = fmt(STATE.freeMargin);
    }
}

function renderDashboardStats() {
    const fmt = v => `$${parseFloat(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const INITIAL_BALANCE = 10000.00;
    const netProfit = STATE.balance - INITIAL_BALANCE;
    const pctReturn = (netProfit / INITIAL_BALANCE) * 100;
    const wins = STATE.closedTrades.filter(t => t.pnl > 0).length;
    const total = STATE.closedTrades.length;
    const winrate = total > 0 ? (wins / total) * 100 : 0;
    const marginLevel = STATE.marginUsed > 0 ? (STATE.equity / STATE.marginUsed) * 100 : 100;

    DOM.dashBalance.innerText = fmt(STATE.balance);
    DOM.dashProfit.innerText = (netProfit >= 0 ? '+' : '') + fmt(netProfit);
    DOM.dashProfit.className = `stat-value ${netProfit >= 0 ? 'profit' : 'loss'}`;
    DOM.dashProfitPct.innerText = `${netProfit >= 0 ? '+' : ''}${pctReturn.toFixed(2)}% total returns`;
    DOM.dashWinrate.innerText = `${winrate.toFixed(1)}%`;
    DOM.dashTotalTrades.innerText = `${total} trades closed`;
    DOM.dashMarginLevel.innerText = `${marginLevel.toFixed(1)}%`;
    DOM.dashFreeMargin.innerText = `Free Margin: ${fmt(STATE.freeMargin)}`;

    if (marginLevel < 150) {
        DOM.marginCard.style.border = '1px solid var(--color-down)';
        DOM.marginCard.style.boxShadow = 'var(--glow-down)';
    } else {
        DOM.marginCard.style.border = '1px solid var(--border-color)';
        DOM.marginCard.style.boxShadow = 'none';
    }
}

function renderPositionTables() {
    const config = ForexData.PAIRS[STATE.activePair] || { decimals: 4 };
    const currentClose = STATE.livePrices[STATE.activePair]?.close || 0;
    const fmt2 = v => parseFloat(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    let html = '';
    if (!STATE.openPositions.length) {
        html = `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);">No open positions.</td></tr>`;
    } else {
        STATE.openPositions.forEach(pos => {
            const pnlClass = (pos.pnl || 0) >= 0 ? 'profit' : 'loss';
            const rowStr = `
                <tr>
                    <td><span class="badge ${pos.type === 'BUY' ? 'badge-buy' : 'badge-sell'}">${pos.type}</span></td>
                    <td style="font-family:var(--font-mono);">${(pos.lots || 0).toFixed(2)}</td>
                    <td style="font-family:var(--font-mono);">${(pos.openPrice || 0).toFixed(config.decimals)}</td>
                    <td style="font-family:var(--font-mono);">${currentClose.toFixed(config.decimals)}</td>
                    <td style="font-family:var(--font-mono);">${(pos.takeProfit || 0).toFixed(config.decimals)}</td>
                    <td style="font-family:var(--font-mono);">${(pos.stopLoss || 0).toFixed(config.decimals)}</td>
                    <td class="${pnlClass}" style="font-family:var(--font-mono);font-weight:700;">
                        ${(pos.pnl || 0) >= 0 ? '+' : ''}$${fmt2(pos.pnl || 0)}
                    </td>
                    <td>
                        <button class="btn btn-danger" style="padding:4px 8px;font-size:0.75rem;"
                            onclick="closeLivePosition('${pos.id}')">Close</button>
                    </td>
                </tr>`;
            html += rowStr;
        });
    }

    DOM.dashPositionsBody.innerHTML = html;
    DOM.simPositionsBody.innerHTML = html;
}

function renderClosedTradesTable() {
    const config = ForexData.PAIRS[STATE.activePair] || { decimals: 4 };
    const dateStr = t => new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        + ' ' + new Date(t * 1000).toLocaleDateString([], { month: 'short', day: '2-digit' });

    let html = '';
    if (!STATE.closedTrades.length) {
        html = `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);">No trades closed yet.</td></tr>`;
    } else {
        [...STATE.closedTrades].reverse().slice(0, 15).forEach(trade => {
            html += `
                <tr>
                    <td><span class="badge ${trade.type === 'BUY' ? 'badge-buy' : 'badge-sell'}">${trade.type}</span></td>
                    <td>${dateStr(trade.openTime)}</td>
                    <td>${dateStr(trade.closeTime)}</td>
                    <td style="font-family:var(--font-mono);">${(trade.lots || 0).toFixed(2)}</td>
                    <td style="font-family:var(--font-mono);">${(trade.openPrice || 0).toFixed(config.decimals)}</td>
                    <td style="font-family:var(--font-mono);">${(trade.closePrice || 0).toFixed(config.decimals)}</td>
                    <td class="${(trade.pnl || 0) >= 0 ? 'profit' : 'loss'}" style="font-family:var(--font-mono);font-weight:700;">
                        ${(trade.pnl || 0) >= 0 ? '+' : ''}$${(trade.pnl || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td><span class="badge ${trade.result === 'WIN' ? 'badge-win' : 'badge-loss'}">${trade.result}</span></td>
                </tr>`;
        });
    }
    DOM.dashTradesBody.innerHTML = html;
}

// ==========================================
// MACHINE LEARNING TRAINING
// ==========================================
async function runMLTraining() {
    DOM.btnTrainModel.disabled = true;
    DOM.trainProgressBar.style.display = 'block';
    DOM.trainStatus.innerText = 'Training...';
    STATE.trainingLossHistory = [];
    STATE.trainingValLossHistory = [];

    const epochs = parseInt(DOM.trainEpochs.value) || 40;

    try {
        await ForexPredictor.train(STATE.historicalData, epochs, (epoch, total, loss, valLoss) => {
            const pct = Math.floor((epoch / total) * 100);
            DOM.trainProgressFill.style.width = `${pct}%`;
            DOM.trainEpochCounter.innerText = `${epoch}/${total}`;
            DOM.trainLoss.innerText = loss.toFixed(6);
            DOM.trainValLoss.innerText = valLoss.toFixed(6);
            STATE.trainingLossHistory.push(loss);
            STATE.trainingValLossHistory.push(valLoss);
            drawLossCurve();
        });

        STATE.isMlTrained = true;
        DOM.trainStatus.innerText = 'Complete ✓';
        DOM.btnRunPrediction.disabled = false;
        DOM.dashMlStatus.innerText = 'READY';
        DOM.dashMlStatus.style.color = 'var(--color-up)';
        runMLPrediction();
    } catch (err) {
        DOM.trainStatus.innerText = 'Error';
        console.error('Training error:', err);
        alert(`Training Failed: ${err.message}`);
    } finally {
        DOM.btnTrainModel.disabled = false;
    }
}

function runMLPrediction() {
    if (!STATE.isMlTrained || !STATE.historicalData.length) return;

    const predictions = ForexPredictor.predict(STATE.historicalData);
    if (!predictions) return;

    const currentCandle = STATE.historicalData[STATE.historicalData.length - 1];
    ForexChart.drawPredictions(currentCandle.time, currentCandle.close, predictions, STATE.timeframeMin);

    const config = ForexData.PAIRS[STATE.activePair] || { decimals: 4 };
    let tableHtml = '';
    predictions.forEach((val, idx) => {
        const pctDiff = ((val - currentCandle.close) / currentCandle.close) * 100;
        const dir = pctDiff >= 0 ? 'BUY' : 'SELL';
        tableHtml += `
            <tr>
                <td style="font-family:var(--font-mono);font-weight:700;">+${idx + 1} Bar</td>
                <td style="font-family:var(--font-mono);">${val.toFixed(config.decimals)}</td>
                <td class="${pctDiff >= 0 ? 'profit' : 'loss'}">${pctDiff >= 0 ? '+' : ''}${pctDiff.toFixed(3)}%</td>
                <td><span class="badge ${dir === 'BUY' ? 'badge-buy' : 'badge-sell'}">${dir}</span></td>
            </tr>`;
    });
    DOM.forecastTableBody.innerHTML = tableHtml;

    // Update sentiment gauge
    const firstReturn = (predictions[0] - currentCandle.close) / currentCandle.close;
    const bound = 0.001;
    let score = ((firstReturn + bound) / (2 * bound)) * 100;
    score = Math.max(0, Math.min(100, score));
    DOM.sentimentPointer.style.left = `${score}%`;
    DOM.sentimentVal.innerText = `${score >= 60 ? 'BULLISH' : score <= 40 ? 'BEARISH' : 'NEUTRAL'} (${score.toFixed(0)}%)`;
}

function drawLossCurve() {
    const canvas = DOM.lossCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const trainH = STATE.trainingLossHistory;
    const valH = STATE.trainingValLossHistory;
    if (trainH.length < 2) return;

    const count = trainH.length;
    const maxVal = Math.max(...trainH, ...valH) * 1.1;
    const minVal = Math.min(...trainH, ...valH) * 0.9;
    const range = maxVal - minVal || 1;

    const getX = i => (i / (count - 1)) * canvas.width;
    const getY = v => canvas.height - ((v - minVal) / range) * canvas.height;

    ctx.beginPath();
    ctx.strokeStyle = '#a855f7';
    ctx.lineWidth = 2;
    ctx.moveTo(getX(0), getY(trainH[0]));
    for (let i = 1; i < count; i++) ctx.lineTo(getX(i), getY(trainH[i]));
    ctx.stroke();

    ctx.beginPath();
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.moveTo(getX(0), getY(valH[0]));
    for (let i = 1; i < count; i++) ctx.lineTo(getX(i), getY(valH[i]));
    ctx.stroke();
    ctx.setLineDash([]);
}

// ==========================================
// BACKTESTER
// ==========================================
async function runHistoricalBacktest() {
    DOM.btnRunBacktest.disabled = true;
    DOM.btActiveStrategyLabel.innerText = 'Running Simulation...';

    const strategy = DOM.backtestStrategy.value;
    const settings = {
        pairName: STATE.activePair,
        initialBalance: 10000,
        lotSize: parseFloat(DOM.backtestLots.value) || 0.1,
        leverage: parseFloat(DOM.backtestLeverage.value) || 100,
        takeProfitPips: parseFloat(DOM.backtestTp.value) || 40,
        stopLossPips: parseFloat(DOM.backtestSl.value) || 20,
        spreadPips: ForexData.PAIRS[STATE.activePair]?.spreadPips || 1.5
    };

    try {
        const results = await ForexBacktester.run(STATE.historicalData, strategy, settings, (msg, pct) => {
            DOM.btActiveStrategyLabel.innerText = `${msg} (${pct}%)`;
        });

        const labels = { RSI: 'RSI Mean Reversion', SMA_CROSS: 'SMA Crossover (50/200)', ML_PREDICT: 'Neural Network Walk-Forward' };
        DOM.btActiveStrategyLabel.innerText = labels[strategy] || strategy;
        DOM.btNetProfit.innerText = `${results.netProfit >= 0 ? '+' : ''}$${results.netProfit.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
        DOM.btNetProfit.className = `metric-value ${results.netProfit >= 0 ? 'profit' : 'loss'}`;
        DOM.btWinRate.innerText = `${results.winRate.toFixed(1)}%`;
        DOM.btProfitFactor.innerText = results.profitFactor.toFixed(2);
        DOM.btDrawdown.innerText = `${results.maxDrawdown.toFixed(1)}%`;

        const config = ForexData.PAIRS[STATE.activePair] || { decimals: 4 };
        let tradesHtml = '';
        if (!results.trades.length) {
            tradesHtml = `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);">No trades generated during this period.</td></tr>`;
        } else {
            [...results.trades].reverse().forEach(trade => {
                const dateStr = t => new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    + ' ' + new Date(t * 1000).toLocaleDateString([], { month: 'short', day: '2-digit' });
                tradesHtml += `
                    <tr>
                        <td><span class="badge ${trade.type === 'BUY' ? 'badge-buy' : 'badge-sell'}">${trade.type}</span></td>
                        <td>${dateStr(trade.openTime)}</td>
                        <td>${trade.closeTime ? dateStr(trade.closeTime) : 'Open'}</td>
                        <td style="font-family:var(--font-mono);">${(trade.openPrice || 0).toFixed(config.decimals)}</td>
                        <td style="font-family:var(--font-mono);">${(trade.closePrice || 0).toFixed(config.decimals)}</td>
                        <td style="font-family:var(--font-mono);">$${((trade.sizeLots || 0.1) * 5).toFixed(2)}</td>
                        <td class="${(trade.pnl || 0) >= 0 ? 'profit' : 'loss'}" style="font-family:var(--font-mono);font-weight:700;">
                            ${(trade.pnl || 0) >= 0 ? '+' : ''}$${(trade.pnl || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </td>
                        <td><span class="badge ${trade.result === 'WIN' ? 'badge-win' : 'badge-loss'}">${trade.result} (${trade.closeReason})</span></td>
                    </tr>`;
            });
        }
        DOM.backtestTradesBody.innerHTML = tradesHtml;
        ForexChart.drawMarkers(results.trades);
        renderBacktestEquityCurve(results.equityCurve);
    } catch (err) {
        console.error('Backtest error:', err);
        alert(`Backtest Error: ${err.message}`);
        DOM.btActiveStrategyLabel.innerText = 'Backtest Failed';
    } finally {
        DOM.btnRunBacktest.disabled = false;
    }
}

function renderBacktestEquityCurve(data) {
    const container = DOM.equityCurveContainer;
    container.innerHTML = '';
    STATE.btEquityChart = LightweightCharts.createChart(container, {
        width: container.clientWidth,
        height: container.clientHeight || 200,
        layout: { background: { type: 'solid', color: '#131722' }, textColor: '#9ca3af', fontSize: 10, fontFamily: 'Inter, sans-serif' },
        grid: { vertLines: { color: 'rgba(42,46,57,0.1)' }, horzLines: { color: 'rgba(42,46,57,0.1)' } },
        rightPriceScale: { borderColor: 'rgba(197,203,206,0.1)' },
        timeScale: { borderColor: 'rgba(197,203,206,0.1)' },
    });
    STATE.btEquitySeries = STATE.btEquityChart.addAreaSeries({
        lineColor: '#3b82f6',
        topColor: 'rgba(59,130,246,0.3)',
        bottomColor: 'rgba(59,130,246,0.0)',
        lineWidth: 2,
    });
    STATE.btEquitySeries.setData(data);
    STATE.btEquityChart.timeScale().fitContent();
}

// ==========================================
// NEWS FEED (local simulation)
// ==========================================
function injectMacroNews(isStartup = false) {
    const template = NEWS_TEMPLATES[Math.floor(Math.random() * NEWS_TEMPLATES.length)];
    STATE.newsEvents.unshift({
        time: isStartup ? Math.floor(Date.now() / 1000) - Math.floor(Math.random() * 7200) : Math.floor(Date.now() / 1000),
        text: template.text,
        impact: template.impact,
    });
    if (STATE.newsEvents.length > 20) STATE.newsEvents.pop();
}

function renderNewsList() {
    DOM.fullNewsList.innerHTML = STATE.newsEvents.map(evt => {
        const timeStr = new Date(evt.time * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        return `
            <div class="news-item impact-${evt.impact}">
                <div class="news-header">
                    <span>${timeStr}</span>
                    <span class="news-impact-tag">${evt.impact.toUpperCase()} IMPACT</span>
                </div>
                <div class="news-title">${evt.text}</div>
            </div>`;
    }).join('');
}

// ==========================================
// ENTRY POINT
// ==========================================
document.addEventListener('DOMContentLoaded', initApp);
