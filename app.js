/**
 * SolShield 前端交互主逻辑（零第三方依赖 ES Module）
 */

import {
  DEFAULT_SOLANA_RPC,
  PRESET_TOKENS,
  estimateSwapImpact,
  evaluateSafetyReport,
  fetchOnChainMintInfo,
  fetchSolMarketPrice,
  fetchTokenAndPools,
  fetchWalletSolBalance,
  formatAge,
  formatCompactNumber,
  formatPrice,
  formatUsd,
  isValidSolanaAddress,
  shortenAddress,
} from './api.js';

// 本地配置持久化键名
const STORAGE_CG_KEY = 'solshield_coingecko_api_key';
const STORAGE_RPC_URL = 'solshield_solana_rpc_url';

// 应用运行时状态
const state = {
  useLocalProxy: false,
  solPriceUsd: null,
  currentMint: null,
  currentReport: null,
  currentToken: null,
  currentPools: [],
  currentOnChain: null,
  wallet: {
    provider: null,
    providerName: '',
    pubkey: null,
    solBalance: null,
  },
};

// DOM 元素索引
const el = {
  solPriceVal: document.getElementById('solPriceVal'),
  solChangeVal: document.getElementById('solChangeVal'),
  walletBtn: document.getElementById('walletBtn'),
  walletBtnText: document.getElementById('walletBtnText'),
  walletStrip: document.getElementById('walletStrip'),
  walletProviderBadge: document.getElementById('walletProviderBadge'),
  walletAddressText: document.getElementById('walletAddressText'),
  walletSolBalance: document.getElementById('walletSolBalance'),
  walletUsdBalance: document.getElementById('walletUsdBalance'),
  refreshBalanceBtn: document.getElementById('refreshBalanceBtn'),
  disconnectWalletBtn: document.getElementById('disconnectWalletBtn'),

  searchForm: document.getElementById('searchForm'),
  mintInput: document.getElementById('mintInput'),
  clearInputBtn: document.getElementById('clearInputBtn'),
  presetsList: document.getElementById('presetsList'),

  loadingBanner: document.getElementById('loadingBanner'),
  errorBanner: document.getElementById('errorBanner'),
  errorTitle: document.getElementById('errorTitle'),
  errorMessage: document.getElementById('errorMessage'),
  reportSection: document.getElementById('reportSection'),

  verdictCard: document.getElementById('verdictCard'),
  tokenAvatar: document.getElementById('tokenAvatar'),
  tokenName: document.getElementById('tokenName'),
  tokenSymbol: document.getElementById('tokenSymbol'),
  verdictPill: document.getElementById('verdictPill'),
  tokenAddressShort: document.getElementById('tokenAddressShort'),
  copyMintBtn: document.getElementById('copyMintBtn'),
  shareLinkBtn: document.getElementById('shareLinkBtn'),
  solscanTokenLink: document.getElementById('solscanTokenLink'),
  tokenPrice: document.getElementById('tokenPrice'),
  tokenPriceChange: document.getElementById('tokenPriceChange'),
  scoreRing: document.getElementById('scoreRing'),
  safetyScore: document.getElementById('safetyScore'),
  verdictSummary: document.getElementById('verdictSummary'),

  metricLiquidity: document.getElementById('metricLiquidity'),
  metricTopPool: document.getElementById('metricTopPool'),
  metricVolume: document.getElementById('metricVolume'),
  metricFdv: document.getElementById('metricFdv'),
  metricLiqRatio: document.getElementById('metricLiqRatio'),
  metricPoolAge: document.getElementById('metricPoolAge'),
  metricPoolCount: document.getElementById('metricPoolCount'),

  tradesCountBadge: document.getElementById('tradesCountBadge'),
  buysLabel: document.getElementById('buysLabel'),
  sellsLabel: document.getElementById('sellsLabel'),
  pressureBuyBar: document.getElementById('pressureBuyBar'),
  pressureSellBar: document.getElementById('pressureSellBar'),

  proofMintAuth: document.getElementById('proofMintAuth'),
  proofFreezeAuth: document.getElementById('proofFreezeAuth'),
  proofDecimals: document.getElementById('proofDecimals'),
  proofSupply: document.getElementById('proofSupply'),

  swapAmountInput: document.getElementById('swapAmountInput'),
  swapPresets: document.getElementById('swapPresets'),
  impactBadge: document.getElementById('impactBadge'),
  impactMeterFill: document.getElementById('impactMeterFill'),
  impactPctText: document.getElementById('impactPctText'),
  impactUsdText: document.getElementById('impactUsdText'),
  impactPlainText: document.getElementById('impactPlainText'),

  checksGrid: document.getElementById('checksGrid'),
  geckoTerminalLink: document.getElementById('geckoTerminalLink'),
  poolsTableBody: document.getElementById('poolsTableBody'),

  openSettingsBtn: document.getElementById('openSettingsBtn'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  settingsModal: document.getElementById('settingsModal'),
  settingsForm: document.getElementById('settingsForm'),
  cgKeyInput: document.getElementById('cgKeyInput'),
  rpcUrlInput: document.getElementById('rpcUrlInput'),
  resetSettingsBtn: document.getElementById('resetSettingsBtn'),
  toast: document.getElementById('toast'),
};

/**
 * 读取本地设置
 */
function getSettings() {
  return {
    apiKey: (localStorage.getItem(STORAGE_CG_KEY) || '').trim(),
    rpcUrl: (localStorage.getItem(STORAGE_RPC_URL) || DEFAULT_SOLANA_RPC).trim() || DEFAULT_SOLANA_RPC,
  };
}

/**
 * 显示轻提示 Toast
 */
let toastTimer = null;
function showToast(message) {
  el.toast.textContent = message;
  el.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.classList.add('hidden');
  }, 2600);
}

/**
 * 检测是否运行在本地 server.mjs 下（支持可选服务端 API Key 代理）
 */
async function detectLocalProxy() {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data?.ok) {
        state.useLocalProxy = Boolean(data.hasCoingeckoKey);
      }
    }
  } catch {
    state.useLocalProxy = false;
  }
}

/**
 * 加载顶部 CoinGecko 实时 SOL 价格
 */
async function loadSolTicker() {
  const { apiKey } = getSettings();
  try {
    const sol = await fetchSolMarketPrice({
      apiKey,
      useProxy: state.useLocalProxy && !apiKey,
    });
    if (sol.usd !== null) {
      state.solPriceUsd = sol.usd;
      el.solPriceVal.textContent = `$${sol.usd.toFixed(2)}`;
      if (sol.change24h !== null) {
        const sign = sol.change24h >= 0 ? '+' : '';
        el.solChangeVal.textContent = `${sign}${sol.change24h.toFixed(2)}%`;
        el.solChangeVal.className = `ticker-change ${sol.change24h >= 0 ? 'text-green' : 'text-red'}`;
      }
      updateWalletUsdDisplay();
    }
  } catch {
    el.solPriceVal.textContent = 'Unavailable';
    el.solChangeVal.textContent = '';
  }
}

/**
 * 渲染预设代币按钮
 */
function renderPresets() {
  el.presetsList.innerHTML = '';
  for (const item of PRESET_TOKENS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-pill';
    btn.dataset.mint = item.mint;
    btn.innerHTML = `<span>${item.symbol}</span><small>${item.tag}</small>`;
    btn.addEventListener('click', () => {
      el.mintInput.value = item.mint;
      toggleClearButton();
      runTokenCheck(item.mint, { updateUrl: true });
    });
    el.presetsList.appendChild(btn);
  }
}

/**
 * 高亮当前选中的预设按钮
 */
function highlightPreset(mint) {
  const pills = el.presetsList.querySelectorAll('.preset-pill');
  pills.forEach((pill) => {
    pill.classList.toggle('active', pill.dataset.mint === mint);
  });
}

function toggleClearButton() {
  el.clearInputBtn.classList.toggle('hidden', !el.mintInput.value.trim());
}

/**
 * 执行完整代币安全体检（并行请求 GeckoTerminal + Solana Mainnet RPC）
 */
async function runTokenCheck(rawMint, { updateUrl = false } = {}) {
  const mint = rawMint.trim();
  if (!isValidSolanaAddress(mint)) {
    showError('Invalid Solana Address', 'Please paste a valid Base58 Solana mint address (32–44 characters).');
    return;
  }

  state.currentMint = mint;
  highlightPreset(mint);
  el.errorBanner.classList.add('hidden');
  el.loadingBanner.classList.remove('hidden');

  if (updateUrl) {
    const url = new URL(window.location.href);
    url.searchParams.set('mint', mint);
    window.history.replaceState({}, '', url.toString());
  }

  const { rpcUrl } = getSettings();

  try {
    const [marketRes, onChainRes] = await Promise.allSettled([
      fetchTokenAndPools(mint, { useProxy: false }),
      fetchOnChainMintInfo(mint, { rpcUrl }),
    ]);

    if (marketRes.status === 'rejected') {
      throw marketRes.reason;
    }

    const { token, pools } = marketRes.value;
    const onChain = onChainRes.status === 'fulfilled' ? onChainRes.value : null;

    const report = evaluateSafetyReport({ token, pools, onChain });

    state.currentToken = token;
    state.currentPools = pools;
    state.currentOnChain = onChain;
    state.currentReport = report;

    renderReport(token, pools, onChain, report);
    el.loadingBanner.classList.add('hidden');
    el.reportSection.classList.remove('hidden');
  } catch (err) {
    el.loadingBanner.classList.add('hidden');
    el.reportSection.classList.add('hidden');
    showError(
      'Unable to fetch token safety data',
      err?.message || 'Network or rate-limit error. Please try again in a few seconds.',
    );
  }
}

function showError(title, message) {
  el.errorTitle.textContent = title;
  el.errorMessage.textContent = message;
  el.errorBanner.classList.remove('hidden');
}

/**
 * 渲染完整安全体检报告
 */
function renderReport(token, pools, onChain, report) {
  const verdictKey = report.verdict.toLowerCase(); // green | amber | red

  // 1. 顶部结论卡片
  el.verdictCard.className = `verdict-card glass-card verdict-${verdictKey}`;
  el.verdictPill.className = `status-pill pill-${verdictKey}`;
  el.verdictPill.textContent = report.verdictLabel;

  el.scoreRing.className = `score-ring ring-${verdictKey}`;
  el.safetyScore.textContent = String(report.score);

  el.tokenName.textContent = token.name;
  el.tokenSymbol.textContent = token.symbol;
  el.tokenAddressShort.textContent = shortenAddress(token.address, 6);
  el.solscanTokenLink.href = `https://solscan.io/token/${encodeURIComponent(token.address)}`;
  el.geckoTerminalLink.href = `https://www.geckoterminal.com/solana/tokens/${encodeURIComponent(token.address)}`;

  if (token.imageUrl) {
    el.tokenAvatar.innerHTML = `<img src="${escapeAttr(token.imageUrl)}" alt="${escapeAttr(token.symbol)} logo" loading="lazy" />`;
  } else {
    el.tokenAvatar.textContent = (token.symbol || '?').slice(0, 2);
  }

  el.tokenPrice.textContent = formatPrice(token.priceUsd);
  const chg = report.metrics.priceChange24h;
  if (chg !== null) {
    const sign = chg >= 0 ? '+' : '';
    el.tokenPriceChange.textContent = `${sign}${chg.toFixed(2)}% (24h)`;
    el.tokenPriceChange.className = `price-change ${chg >= 0 ? 'text-green' : 'text-red'}`;
  } else {
    el.tokenPriceChange.textContent = '24h change N/A';
    el.tokenPriceChange.className = 'price-change muted';
  }

  el.verdictSummary.textContent = report.summary;

  // 2. 四项关键指标
  el.metricLiquidity.textContent = formatUsd(report.metrics.totalLiquidityUsd);
  el.metricTopPool.textContent = `Top pool: ${formatUsd(report.metrics.topPoolLiquidityUsd)}`;
  el.metricVolume.textContent = formatUsd(token.volume24hUsd);
  el.metricFdv.textContent = formatUsd(token.fdvUsd || token.marketCapUsd);
  el.metricLiqRatio.textContent =
    report.metrics.liqToFdvRatio !== null
      ? `Liq / FDV: ${(report.metrics.liqToFdvRatio * 100).toFixed(2)}%`
      : 'Liq / FDV: N/A';
  el.metricPoolAge.textContent = formatAge(report.metrics.oldestPoolDays);
  el.metricPoolCount.textContent = `Pools scanned: ${pools.length}`;

  // 3. 24h 买卖压力条
  const buys = report.metrics.totalBuys24h;
  const sells = report.metrics.totalSells24h;
  const totalTrades = buys + sells;
  const buyPct = totalTrades > 0 ? Math.round((buys / totalTrades) * 100) : 50;
  const sellPct = 100 - buyPct;

  el.tradesCountBadge.textContent = `${formatCompactNumber(totalTrades)} trades (24h)`;
  el.buysLabel.textContent = `Buys: ${formatCompactNumber(buys)} (${buyPct}%)`;
  el.sellsLabel.textContent = `Sells: ${formatCompactNumber(sells)} (${sellPct}%)`;
  el.pressureBuyBar.style.width = `${buyPct}%`;
  el.pressureSellBar.style.width = `${sellPct}%`;

  // 4. Solana 链上原始证明
  if (onChain && onChain.found) {
    el.proofMintAuth.textContent = onChain.mintAuthority ? shortenAddress(onChain.mintAuthority, 6) : 'Revoked (null)';
    el.proofMintAuth.className = `mono ${onChain.mintAuthority ? 'text-amber' : 'text-green'}`;

    el.proofFreezeAuth.textContent = onChain.freezeAuthority ? shortenAddress(onChain.freezeAuthority, 6) : 'Revoked (null)';
    el.proofFreezeAuth.className = `mono ${onChain.freezeAuthority ? 'text-amber' : 'text-green'}`;

    el.proofDecimals.textContent = onChain.decimals !== null ? String(onChain.decimals) : '—';
    el.proofSupply.textContent = onChain.supplyUi !== null ? formatCompactNumber(onChain.supplyUi) : '—';
  } else {
    el.proofMintAuth.textContent = 'RPC unavailable';
    el.proofMintAuth.className = 'mono muted';
    el.proofFreezeAuth.textContent = 'RPC unavailable';
    el.proofFreezeAuth.className = 'mono muted';
    el.proofDecimals.textContent = token.decimals !== null ? String(token.decimals) : '—';
    el.proofSupply.textContent = token.totalSupply ? formatCompactNumber(token.totalSupply) : '—';
  }

  // 5. 六项大白话安全检查
  el.checksGrid.innerHTML = '';
  for (const check of report.checks) {
    const card = document.createElement('div');
    card.className = `check-item status-${check.status}`;
    card.innerHTML = `
      <div class="check-item-top">
        <h4>${escapeHtml(check.title)}</h4>
        <span class="status-pill pill-${check.status}">${escapeHtml(check.badge)}</span>
      </div>
      <p>${escapeHtml(check.detail)}</p>
    `;
    el.checksGrid.appendChild(card);
  }

  // 6. 流动性池明细表格
  el.poolsTableBody.innerHTML = '';
  if (pools.length === 0) {
    el.poolsTableBody.innerHTML = '<tr><td colspan="6" class="muted">No active Solana DEX pools found.</td></tr>';
  } else {
    for (const pool of pools) {
      const ageDays = pool.createdAt ? Math.max(0, (Date.now() - Date.parse(pool.createdAt)) / 86_400_000) : null;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>
          <a class="pool-link" href="https://www.geckoterminal.com/solana/pools/${encodeURIComponent(pool.address)}" target="_blank" rel="noopener noreferrer">
            ${escapeHtml(pool.name)} ↗
          </a>
        </td>
        <td>${escapeHtml(pool.dex)}</td>
        <td class="num">${formatUsd(pool.reserveUsd)}</td>
        <td class="num">${formatUsd(pool.volume24hUsd)}</td>
        <td class="num">
          <span class="text-green">${formatCompactNumber(pool.buys24h)}</span>
          <span class="muted">/</span>
          <span class="text-red">${formatCompactNumber(pool.sells24h)}</span>
        </td>
        <td class="num">${formatAge(ageDays)}</td>
      `;
      el.poolsTableBody.appendChild(tr);
    }
  }

  // 7. 同步刷新快速滑点估算器
  updateSwapImpact();
}

/**
 * 实时计算并渲染快速滑点估算器
 */
function updateSwapImpact() {
  if (!state.currentReport) return;
  const amount = Number(el.swapAmountInput.value);
  const topPoolLiq = state.currentReport.metrics.topPoolLiquidityUsd;
  const result = estimateSwapImpact(amount, topPoolLiq);

  const severityMap = {
    low: { pill: 'pill-green', color: 'var(--green)' },
    medium: { pill: 'pill-amber', color: 'var(--amber)' },
    high: { pill: 'pill-red', color: 'var(--red)' },
  };
  const style = severityMap[result.severity] || severityMap.low;

  el.impactBadge.className = `status-pill ${style.pill}`;
  el.impactBadge.textContent = `~${result.impactPct.toFixed(2)}%`;

  el.impactPctText.textContent = `${result.impactPct.toFixed(2)}%`;
  el.impactUsdText.textContent = formatUsd(result.estimatedSlippageUsd);
  el.impactPlainText.textContent = result.plainText;

  // 进度条以 10% 冲击作为满格，方便直观感知
  const barWidth = Math.max(2, Math.min(100, (result.impactPct / 10) * 100));
  el.impactMeterFill.style.width = `${barWidth}%`;
  el.impactMeterFill.style.background = style.color;
}

/**
 * 检测并连接 Phantom / Solflare 钱包
 */
function getInjectedSolanaWallet() {
  if (window.solana?.isPhantom) {
    return { provider: window.solana, name: 'Phantom' };
  }
  if (window.solflare?.isSolflare) {
    return { provider: window.solflare, name: 'Solflare' };
  }
  if (window.solana) {
    return { provider: window.solana, name: 'Solana Wallet' };
  }
  return null;
}

async function connectWallet() {
  const detected = getInjectedSolanaWallet();
  if (!detected) {
    showToast('No Solana wallet detected. Install Phantom or Solflare to connect.');
    window.open('https://phantom.app/', '_blank', 'noopener,noreferrer');
    return;
  }

  try {
    const resp = await detected.provider.connect();
    const pubkey = (resp?.publicKey || detected.provider.publicKey)?.toString();
    if (!pubkey) {
      throw new Error('Wallet did not return a public key.');
    }

    state.wallet.provider = detected.provider;
    state.wallet.providerName = detected.name;
    state.wallet.pubkey = pubkey;

    el.walletBtnText.textContent = shortenAddress(pubkey, 4);
    el.walletProviderBadge.textContent = detected.name;
    el.walletAddressText.textContent = shortenAddress(pubkey, 6);
    el.walletStrip.classList.remove('hidden');

    showToast(`Connected to ${detected.name}`);
    await refreshWalletBalance();
  } catch (err) {
    showToast(err?.message || 'Wallet connection cancelled.');
  }
}

async function refreshWalletBalance() {
  if (!state.wallet.pubkey) return;
  const { rpcUrl } = getSettings();
  el.walletSolBalance.textContent = 'Loading SOL...';
  try {
    const sol = await fetchWalletSolBalance(state.wallet.pubkey, { rpcUrl });
    state.wallet.solBalance = sol;
    el.walletSolBalance.textContent = `${sol.toFixed(4)} SOL`;
    updateWalletUsdDisplay();
  } catch {
    el.walletSolBalance.textContent = 'Balance unavailable';
    el.walletUsdBalance.textContent = '';
  }
}

function updateWalletUsdDisplay() {
  if (state.wallet.solBalance !== null && state.solPriceUsd !== null) {
    const usd = state.wallet.solBalance * state.solPriceUsd;
    el.walletUsdBalance.textContent = `(~${formatUsd(usd)})`;
  }
}

async function disconnectWallet() {
  try {
    await state.wallet.provider?.disconnect?.();
  } catch {
    // 忽略部分钱包断开时的非致命报错
  }
  state.wallet = { provider: null, providerName: '', pubkey: null, solBalance: null };
  el.walletBtnText.textContent = 'Connect Wallet';
  el.walletStrip.classList.add('hidden');
  showToast('Wallet disconnected');
}

/**
 * 复制文本到剪贴板
 */
async function copyToClipboard(text, successMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg);
  } catch {
    showToast('Copy failed — please copy manually from the address bar.');
  }
}

/**
 * 基础 HTML 转义，防止代币名称中包含特殊字符造成 XSS
 */
function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeAttr(str) {
  return escapeHtml(str);
}

/**
 * 绑定所有页面事件
 */
function bindEvents() {
  el.searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runTokenCheck(el.mintInput.value, { updateUrl: true });
  });

  el.mintInput.addEventListener('input', toggleClearButton);
  el.clearInputBtn.addEventListener('click', () => {
    el.mintInput.value = '';
    toggleClearButton();
    el.mintInput.focus();
  });

  el.copyMintBtn.addEventListener('click', () => {
    if (state.currentMint) {
      copyToClipboard(state.currentMint, 'Token mint address copied!');
    }
  });

  el.shareLinkBtn.addEventListener('click', () => {
    if (!state.currentMint) return;
    const shareUrl = new URL(window.location.href);
    shareUrl.searchParams.set('mint', state.currentMint);
    copyToClipboard(shareUrl.toString(), 'Shareable Pre-Swap Check link copied!');
  });

  el.swapAmountInput.addEventListener('input', () => {
    el.swapPresets.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
    updateSwapImpact();
  });

  el.swapPresets.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    el.swapPresets.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    el.swapAmountInput.value = chip.dataset.amount;
    updateSwapImpact();
  });

  el.walletBtn.addEventListener('click', () => {
    if (state.wallet.pubkey) {
      copyToClipboard(state.wallet.pubkey, 'Wallet address copied!');
    } else {
      connectWallet();
    }
  });

  el.refreshBalanceBtn.addEventListener('click', refreshWalletBalance);
  el.disconnectWalletBtn.addEventListener('click', disconnectWallet);

  // 设置弹窗交互
  el.openSettingsBtn.addEventListener('click', () => {
    const { apiKey, rpcUrl } = getSettings();
    el.cgKeyInput.value = apiKey;
    el.rpcUrlInput.value = rpcUrl;
    el.settingsModal.classList.remove('hidden');
  });

  const closeSettings = () => el.settingsModal.classList.add('hidden');
  el.closeSettingsBtn.addEventListener('click', closeSettings);
  el.settingsModal.addEventListener('click', (e) => {
    if (e.target === el.settingsModal) closeSettings();
  });

  el.resetSettingsBtn.addEventListener('click', () => {
    localStorage.removeItem(STORAGE_CG_KEY);
    localStorage.removeItem(STORAGE_RPC_URL);
    el.cgKeyInput.value = '';
    el.rpcUrlInput.value = DEFAULT_SOLANA_RPC;
    showToast('Settings reset to defaults');
  });

  el.settingsForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = el.cgKeyInput.value.trim();
    const rpc = el.rpcUrlInput.value.trim() || DEFAULT_SOLANA_RPC;
    if (key) {
      localStorage.setItem(STORAGE_CG_KEY, key);
    } else {
      localStorage.removeItem(STORAGE_CG_KEY);
    }
    localStorage.setItem(STORAGE_RPC_URL, rpc);
    closeSettings();
    showToast('Settings saved');
    loadSolTicker();
    if (state.currentMint) {
      runTokenCheck(state.currentMint);
    }
  });
}

/**
 * 启动入口
 */
async function init() {
  renderPresets();
  bindEvents();
  await detectLocalProxy();
  loadSolTicker();

  // 检查 URL `?mint=` 参数；若无则默认加载 JUP 展示完整真实体检报告
  const params = new URLSearchParams(window.location.search);
  const initialMint = params.get('mint') || PRESET_TOKENS[1].mint; // 默认 JUP
  el.mintInput.value = initialMint;
  toggleClearButton();
  runTokenCheck(initialMint, { updateUrl: false });
}

init();
