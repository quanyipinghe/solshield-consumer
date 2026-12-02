/**
 * SolShield 核心数据与安全评估模块（零第三方依赖 ES Module）
 * 兼容浏览器静态托管（GitHub Pages / http.server）与 Node.js 测试环境
 */

// 预设热门 Solana 代币列表（点击即可一键体检）
export const PRESET_TOKENS = [
  {
    symbol: 'SOL',
    name: 'Wrapped SOL',
    mint: 'So11111111111111111111111111111111111111112',
    tag: 'Native',
  },
  {
    symbol: 'JUP',
    name: 'Jupiter',
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    tag: 'DeFi',
  },
  {
    symbol: 'BONK',
    name: 'Bonk',
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    tag: 'Meme',
  },
  {
    symbol: 'WIF',
    name: 'dogwifhat',
    mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    tag: 'Meme',
  },
  {
    symbol: 'FARTCOIN',
    name: 'Fartcoin',
    mint: '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump',
    tag: 'Meme',
  },
  {
    symbol: 'PNUT',
    name: 'Peanut the Squirrel',
    mint: '2qEHjDLDLbuBgRYvsxhc5D6uDWAivNFZGan56P1tpump',
    tag: 'Meme',
  },
  {
    symbol: 'USDC',
    name: 'USD Coin',
    mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    tag: 'Stable',
  },
];

// 已知受监管稳定币（由发行方依法保留铸造与冻结权限，向新手做透明说明而非误报为跑路盘）
export const KNOWN_REGULATED_STABLECOINS = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC (Circle)
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT (Tether)
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', // PYUSD (PayPal)
]);

export const DEFAULT_SOLANA_RPC = 'https://api.mainnet-beta.solana.com';
const COINGECKO_BASE = 'https://api.coingecko.com/api/v3';
const GECKOTERMINAL_BASE = 'https://api.geckoterminal.com/api/v2';

// 内存缓存（30 秒有效期），避免频繁点击触发公共 API 限流
const MEMORY_CACHE = new Map();
const CACHE_TTL_MS = 30_000;

/**
 * 校验是否为合法的 Solana Base58 地址（长度 32~44，不含 0/O/I/l）
 */
export function isValidSolanaAddress(address) {
  if (typeof address !== 'string') return false;
  const trimmed = address.trim();
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed);
}

/**
 * 安全转换数值，遇到 null/undefined/NaN 时返回 null
 */
export function toFiniteNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

/**
 * 读取或写入内存缓存
 */
function getCached(key) {
  const entry = MEMORY_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    MEMORY_CACHE.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value) {
  MEMORY_CACHE.set(key, { ts: Date.now(), value });
}

/**
 * 带超时的 fetch 封装
 */
async function fetchJson(url, options = {}, timeoutMs = 12_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status} (${res.statusText || 'Request failed'})`);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 获取 CoinGecko 实时 SOL 美元价格及 24 小时涨跌幅
 */
export async function fetchSolMarketPrice({ apiKey = '', useProxy = false } = {}) {
  const cacheKey = `cg_sol_${Boolean(apiKey)}_${useProxy}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const query = 'simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true';
  const url = useProxy
    ? `/api/proxy/coingecko/${query}`
    : `${COINGECKO_BASE}/${query}`;

  const headers = { Accept: 'application/json' };
  if (apiKey && !useProxy) {
    // 兼容 CoinGecko Demo Key（CG- 开头）与 Pro Key
    const headerName = apiKey.startsWith('CG-') ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key';
    headers[headerName] = apiKey;
  }

  const data = await fetchJson(url, { headers });
  const sol = data?.solana || {};
  const result = {
    usd: toFiniteNumber(sol.usd),
    change24h: toFiniteNumber(sol.usd_24h_change),
    fetchedAt: new Date().toISOString(),
  };
  setCached(cacheKey, result);
  return result;
}

/**
 * 解析 GeckoTerminal 单个流动性池结构
 */
export function parsePoolItem(item) {
  if (!item || !item.attributes) return null;
  const attr = item.attributes;
  const h24Tx = attr.transactions?.h24 || {};
  const dexId = item.relationships?.dex?.data?.id || 'solana-dex';

  return {
    id: item.id || attr.address || '',
    address: attr.address || '',
    name: attr.name || 'Unknown Pool',
    dex: formatDexName(dexId),
    dexId,
    createdAt: attr.pool_created_at || null,
    reserveUsd: toFiniteNumber(attr.reserve_in_usd) ?? 0,
    volume24hUsd: toFiniteNumber(attr.volume_usd?.h24) ?? 0,
    priceChange24h: toFiniteNumber(attr.price_change_percentage?.h24),
    buys24h: toFiniteNumber(h24Tx.buys) ?? 0,
    sells24h: toFiniteNumber(h24Tx.sells) ?? 0,
    buyers24h: toFiniteNumber(h24Tx.buyers) ?? 0,
    sellers24h: toFiniteNumber(h24Tx.sellers) ?? 0,
    basePriceUsd: toFiniteNumber(attr.base_token_price_usd),
  };
}

/**
 * 解析 GeckoTerminal `/tokens/{mint}?include=top_pools` 返回数据
 */
export function parseGeckoTokenResponse(payload) {
  const attr = payload?.data?.attributes;
  if (!attr) {
    throw new Error('Token not found on Solana DEXs via CoinGecko / GeckoTerminal.');
  }

  const includedPools = Array.isArray(payload.included)
    ? payload.included
        .filter((item) => item?.type === 'pool')
        .map(parsePoolItem)
        .filter(Boolean)
    : [];

  return {
    token: {
      address: attr.address || '',
      name: attr.name || 'Unknown Token',
      symbol: (attr.symbol || 'UNKNOWN').toUpperCase(),
      decimals: toFiniteNumber(attr.decimals),
      imageUrl: attr.image_url && attr.image_url !== 'missing.png' ? attr.image_url : null,
      coingeckoCoinId: attr.coingecko_coin_id || null,
      totalSupply: attr.normalized_total_supply || attr.total_supply || null,
      priceUsd: toFiniteNumber(attr.price_usd),
      fdvUsd: toFiniteNumber(attr.fdv_usd),
      marketCapUsd: toFiniteNumber(attr.market_cap_usd),
      totalReserveUsd: toFiniteNumber(attr.total_reserve_in_usd) ?? 0,
      volume24hUsd: toFiniteNumber(attr.volume_usd?.h24) ?? 0,
    },
    includedPools,
  };
}

/**
 * 解析 GeckoTerminal `/tokens/{mint}/pools` 返回的池子列表
 */
export function parseGeckoPoolsResponse(payload) {
  if (!Array.isArray(payload?.data)) return [];
  return payload.data.map(parsePoolItem).filter(Boolean);
}

/**
 * 获取代币详情与 Solana DEX 流动性池列表（带限流容错降级）
 */
export async function fetchTokenAndPools(mint, { useProxy = false } = {}) {
  const cleanMint = mint.trim();
  if (!isValidSolanaAddress(cleanMint)) {
    throw new Error('Please enter a valid Solana token mint address (32–44 Base58 characters).');
  }

  const cacheKey = `gt_token_${cleanMint}_${useProxy}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const tokenPath = `networks/solana/tokens/${cleanMint}?include=top_pools`;
  const poolsPath = `networks/solana/tokens/${cleanMint}/pools?page=1`;

  const tokenUrl = useProxy
    ? `/api/proxy/geckoterminal/${tokenPath}`
    : `${GECKOTERMINAL_BASE}/${tokenPath}`;
  const poolsUrl = useProxy
    ? `/api/proxy/geckoterminal/${poolsPath}`
    : `${GECKOTERMINAL_BASE}/${poolsPath}`;

  const headers = { Accept: 'application/json' };

  const tokenPayload = await fetchJson(tokenUrl, { headers });
  const { token, includedPools } = parseGeckoTokenResponse(tokenPayload);

  // 尝试拉取更完整的池子列表；若遇限流则平滑降级到 includedPools
  let extraPools = [];
  try {
    const poolsPayload = await fetchJson(poolsUrl, { headers }, 8_000);
    extraPools = parseGeckoPoolsResponse(poolsPayload);
  } catch {
    extraPools = [];
  }

  // 按池子地址去重并按流动性深度降序排列
  const poolMap = new Map();
  for (const pool of [...extraPools, ...includedPools]) {
    if (!pool.address) continue;
    const existing = poolMap.get(pool.address);
    if (!existing || pool.reserveUsd > existing.reserveUsd) {
      poolMap.set(pool.address, pool);
    }
  }

  const pools = Array.from(poolMap.values())
    .sort((a, b) => (b.reserveUsd || 0) - (a.reserveUsd || 0))
    .slice(0, 8);

  const result = { token, pools };
  setCached(cacheKey, result);
  return result;
}

/**
 * 解析 Solana Mainnet RPC `getAccountInfo` (jsonParsed) 返回结果
 */
export function parseOnChainMintResponse(rpcPayload, mint) {
  if (rpcPayload?.error) {
    throw new Error(rpcPayload.error.message || 'Solana RPC returned an error');
  }

  const value = rpcPayload?.result?.value;
  if (!value) {
    return {
      found: false,
      mint,
      mintAuthority: null,
      freezeAuthority: null,
      decimals: null,
      supplyRaw: null,
      supplyUi: null,
      isInitialized: false,
      ownerProgram: null,
      isWrappedSol: mint === 'So11111111111111111111111111111111111111112',
    };
  }

  const info = value?.data?.parsed?.info || {};
  const decimals = toFiniteNumber(info.decimals);
  const supplyRaw = info.supply !== undefined ? String(info.supply) : null;
  let supplyUi = null;
  if (supplyRaw !== null && decimals !== null) {
    supplyUi = Number(supplyRaw) / Math.pow(10, decimals);
  }

  return {
    found: true,
    mint,
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
    decimals,
    supplyRaw,
    supplyUi,
    isInitialized: Boolean(info.isInitialized),
    ownerProgram: value.owner || null,
    isWrappedSol: mint === 'So11111111111111111111111111111111111111112',
  };
}

/**
 * 直接调用 Solana Mainnet RPC `getAccountInfo` (`jsonParsed`) 检查链上铸币/冻结权限
 */
export async function fetchOnChainMintInfo(mint, { rpcUrl = DEFAULT_SOLANA_RPC } = {}) {
  const cleanMint = mint.trim();
  const cacheKey = `rpc_mint_${cleanMint}_${rpcUrl}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const payload = await fetchJson(rpcUrl || DEFAULT_SOLANA_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getAccountInfo',
      params: [cleanMint, { encoding: 'jsonParsed' }],
    }),
  });

  const parsed = parseOnChainMintResponse(payload, cleanMint);
  setCached(cacheKey, parsed);
  return parsed;
}

/**
 * 通过 Solana Mainnet RPC `getBalance` 获取钱包真实 SOL 余额
 */
export async function fetchWalletSolBalance(pubkey, { rpcUrl = DEFAULT_SOLANA_RPC } = {}) {
  const payload = await fetchJson(rpcUrl || DEFAULT_SOLANA_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getBalance',
      params: [pubkey, { commitment: 'confirmed' }],
    }),
  });

  if (payload?.error) {
    throw new Error(payload.error.message || 'Unable to fetch SOL balance');
  }

  const lamports = toFiniteNumber(payload?.result?.value) ?? 0;
  return lamports / 1e9;
}

/**
 * 恒定乘积 AMM（x * y = k）滑点/价格冲击估算器
 * 在 50/50 池中，单边资产深度约为总流动性的一半（L / 2）
 */
export function estimateSwapImpact(amountUsd, poolLiquidityUsd) {
  const amount = toFiniteNumber(amountUsd) ?? 0;
  const liquidity = toFiniteNumber(poolLiquidityUsd) ?? 0;

  if (amount <= 0) {
    return {
      amountUsd: 0,
      poolLiquidityUsd: liquidity,
      impactPct: 0,
      estimatedSlippageUsd: 0,
      severity: 'low',
      plainText: 'Enter a USD trade size to preview how much your swap could move the price.',
    };
  }

  if (liquidity <= 0) {
    return {
      amountUsd: amount,
      poolLiquidityUsd: 0,
      impactPct: 100,
      estimatedSlippageUsd: amount,
      severity: 'high',
      plainText: 'No active liquidity pool was found — this trade cannot be executed safely.',
    };
  }

  const oneSideDepth = liquidity / 2;
  const impactFraction = amount / (oneSideDepth + amount);
  const impactPct = impactFraction * 100;
  const estimatedSlippageUsd = amount * impactFraction;

  let severity = 'low';
  let plainText = `A ${formatUsd(amount)} swap moves the price by ~${impactPct.toFixed(2)}% (~${formatUsd(estimatedSlippageUsd)}). Very smooth!`;

  if (impactPct >= 3) {
    severity = 'high';
    plainText = `Warning: A ${formatUsd(amount)} swap could push the price by ~${impactPct.toFixed(2)}% (~${formatUsd(estimatedSlippageUsd)} lost to slippage). Consider splitting into smaller orders.`;
  } else if (impactPct >= 0.75) {
    severity = 'medium';
    plainText = `Noticeable price impact: ~${impactPct.toFixed(2)}% (~${formatUsd(estimatedSlippageUsd)}). Fine for small trades, but watch your slippage setting.`;
  }

  return {
    amountUsd: amount,
    poolLiquidityUsd: liquidity,
    impactPct,
    estimatedSlippageUsd,
    severity,
    plainText,
  };
}

/**
 * 计算代币安全体检报告（0–100 分，Green / Amber / Red 明确结论 + 零术语大白话解释）
 */
export function evaluateSafetyReport({ token, pools = [], onChain = null, now = Date.now() }) {
  const topPool = pools[0] || null;
  const totalLiquidityUsd = Math.max(
    token.totalReserveUsd || 0,
    pools.reduce((sum, p) => sum + (p.reserveUsd || 0), 0),
  );
  const topPoolLiquidityUsd = topPool?.reserveUsd || totalLiquidityUsd;
  const valuationUsd = token.fdvUsd || token.marketCapUsd || null;
  const liqToFdvRatio = valuationUsd && valuationUsd > 0 ? totalLiquidityUsd / valuationUsd : null;

  // 聚合前几个池子的 24h 买卖单笔数
  const totalBuys24h = pools.reduce((sum, p) => sum + (p.buys24h || 0), 0);
  const totalSells24h = pools.reduce((sum, p) => sum + (p.sells24h || 0), 0);
  const totalTrades24h = totalBuys24h + totalSells24h;
  const buyPressurePct = totalTrades24h > 0 ? (totalBuys24h / totalTrades24h) * 100 : 50;

  // 计算最早活跃池子的年龄（天数）
  const poolAgesDays = pools
    .map((p) => (p.createdAt ? (now - Date.parse(p.createdAt)) / 86_400_000 : null))
    .filter((d) => Number.isFinite(d) && d >= 0);
  const oldestPoolDays = poolAgesDays.length > 0 ? Math.max(...poolAgesDays) : null;
  const topPoolAgeDays = topPool?.createdAt
    ? Math.max(0, (now - Date.parse(topPool.createdAt)) / 86_400_000)
    : null;

  const isStablecoin = KNOWN_REGULATED_STABLECOINS.has(token.address);
  const checks = [];
  let score = 100;
  let hasCriticalRedFlag = false;

  // 1. 链上铸币权限（Mint Authority）
  if (!onChain || !onChain.found) {
    score -= 10;
    checks.push({
      id: 'mint-authority',
      title: 'Can creators print unlimited coins?',
      status: 'amber',
      badge: 'Unverified',
      detail: 'Could not read on-chain Mint Authority from Solana RPC right now. Verify on Solscan before swapping.',
    });
  } else if (onChain.mintAuthority === null) {
    checks.push({
      id: 'mint-authority',
      title: 'Can creators print unlimited coins?',
      status: 'green',
      badge: 'No — Locked',
      detail: 'Mint Authority is permanently revoked on Solana. Nobody can print new tokens out of thin air.',
    });
  } else if (isStablecoin) {
    score -= 8;
    checks.push({
      id: 'mint-authority',
      title: 'Can creators print unlimited coins?',
      status: 'amber',
      badge: 'Issuer Managed',
      detail: 'Regulated stablecoin: the issuer keeps Mint Authority to mint/burn coins 1:1 against real-world dollars.',
    });
  } else {
    score -= 38;
    hasCriticalRedFlag = true;
    checks.push({
      id: 'mint-authority',
      title: 'Can creators print unlimited coins?',
      status: 'red',
      badge: 'Yes — Active',
      detail: `Danger: Mint Authority is still active (${shortenAddress(onChain.mintAuthority)}). The creator could dilute your holdings at any time.`,
    });
  }

  // 2. 链上冻结权限（Freeze Authority）
  if (!onChain || !onChain.found) {
    score -= 8;
    checks.push({
      id: 'freeze-authority',
      title: 'Can your wallet be frozen?',
      status: 'amber',
      badge: 'Unverified',
      detail: 'On-chain Freeze Authority status could not be loaded right now.',
    });
  } else if (onChain.freezeAuthority === null) {
    checks.push({
      id: 'freeze-authority',
      title: 'Can your wallet be frozen?',
      status: 'green',
      badge: 'No — Safe',
      detail: 'Freeze Authority is disabled on-chain. No one can lock your tokens or stop you from selling.',
    });
  } else if (isStablecoin) {
    score -= 8;
    checks.push({
      id: 'freeze-authority',
      title: 'Can your wallet be frozen?',
      status: 'amber',
      badge: 'Compliance Control',
      detail: 'Regulated stablecoin: the issuer retains Freeze Authority for legal compliance. Standard for USDC/USDT.',
    });
  } else {
    score -= 35;
    hasCriticalRedFlag = true;
    checks.push({
      id: 'freeze-authority',
      title: 'Can your wallet be frozen?',
      status: 'red',
      badge: 'Yes — Risky',
      detail: `Danger: Freeze Authority is active (${shortenAddress(onChain.freezeAuthority)}). A malicious creator could block you from selling.`,
    });
  }

  // 3. 流动性深度（Liquidity Depth）
  if (totalLiquidityUsd >= 500_000) {
    checks.push({
      id: 'liquidity-depth',
      title: 'Is there enough cash in the pool to sell?',
      status: 'green',
      badge: formatUsd(totalLiquidityUsd),
      detail: `Deep liquidity (${formatUsd(totalLiquidityUsd)} across top Solana pools). Everyday swaps can enter and exit smoothly.`,
    });
  } else if (totalLiquidityUsd >= 50_000) {
    score -= 15;
    checks.push({
      id: 'liquidity-depth',
      title: 'Is there enough cash in the pool to sell?',
      status: 'amber',
      badge: formatUsd(totalLiquidityUsd),
      detail: `Moderate liquidity (${formatUsd(totalLiquidityUsd)}). Fine for small trades, but larger orders may face noticeable slippage.`,
    });
  } else {
    score -= 35;
    hasCriticalRedFlag = true;
    checks.push({
      id: 'liquidity-depth',
      title: 'Is there enough cash in the pool to sell?',
      status: 'red',
      badge: formatUsd(totalLiquidityUsd),
      detail: `Very thin liquidity (${formatUsd(totalLiquidityUsd)}). Even a modest buy or sell can swing the price dramatically.`,
    });
  }

  // 4. 流动性 / 估值比（Liquidity-to-FDV Ratio）
  if (liqToFdvRatio === null) {
    score -= 5;
    checks.push({
      id: 'liq-fdv',
      title: 'Is the price backed by real liquidity?',
      status: 'amber',
      badge: 'N/A',
      detail: 'Full valuation (FDV) data is unavailable, so liquidity-to-valuation ratio cannot be calculated.',
    });
  } else if (liqToFdvRatio >= 0.02 || totalLiquidityUsd >= 5_000_000) {
    checks.push({
      id: 'liq-fdv',
      title: 'Is the price backed by real liquidity?',
      status: 'green',
      badge: `${(liqToFdvRatio * 100).toFixed(2)}% ratio`,
      detail: 'Healthy backing relative to market valuation. Harder for a single whale to manipulate the chart.',
    });
  } else if (liqToFdvRatio >= 0.005) {
    score -= 10;
    checks.push({
      id: 'liq-fdv',
      title: 'Is the price backed by real liquidity?',
      status: 'amber',
      badge: `${(liqToFdvRatio * 100).toFixed(2)}% ratio`,
      detail: 'Liquidity is somewhat thin compared to total valuation. Expect sharper price swings during high volatility.',
    });
  } else {
    score -= 20;
    checks.push({
      id: 'liq-fdv',
      title: 'Is the price backed by real liquidity?',
      status: 'red',
      badge: `${(liqToFdvRatio * 100).toFixed(2)}% ratio`,
      detail: 'Valuation is very high compared to actual pool cash. Prices can drop rapidly if early holders sell.',
    });
  }

  // 5. 交易池历史年龄（Pool Age）
  const referenceAgeDays = oldestPoolDays ?? topPoolAgeDays;
  if (referenceAgeDays === null) {
    score -= 5;
    checks.push({
      id: 'pool-age',
      title: 'How long has this token been trading?',
      status: 'amber',
      badge: 'Unknown',
      detail: 'Pool launch timestamp is not available from DEX data.',
    });
  } else if (referenceAgeDays >= 30) {
    checks.push({
      id: 'pool-age',
      title: 'How long has this token been trading?',
      status: 'green',
      badge: formatAge(referenceAgeDays),
      detail: `Established trading history (${formatAge(referenceAgeDays)} old). Survived past the risky first-week launch window.`,
    });
  } else if (referenceAgeDays >= 7) {
    score -= 10;
    checks.push({
      id: 'pool-age',
      title: 'How long has this token been trading?',
      status: 'amber',
      badge: formatAge(referenceAgeDays),
      detail: `Relatively new token (${formatAge(referenceAgeDays)} old). Still early — size your trade carefully.`,
    });
  } else {
    score -= 22;
    checks.push({
      id: 'pool-age',
      title: 'How long has this token been trading?',
      status: 'red',
      badge: formatAge(referenceAgeDays),
      detail: `Brand-new pool (${formatAge(referenceAgeDays)} old). Newly launched tokens carry the highest rug-pull and volatility risk.`,
    });
  }

  // 6. 24 小时买卖压力（Buy vs Sell Pressure）
  if (totalTrades24h === 0) {
    score -= 12;
    checks.push({
      id: 'buy-sell-pressure',
      title: 'Are people actively buying & selling?',
      status: 'amber',
      badge: 'No 24h Trades',
      detail: 'Zero DEX trades recorded in the last 24 hours. Make sure this market is still active before buying.',
    });
  } else if (buyPressurePct < 25 && totalTrades24h >= 30) {
    score -= 14;
    checks.push({
      id: 'buy-sell-pressure',
      title: 'Are people actively buying & selling?',
      status: 'red',
      badge: `${Math.round(buyPressurePct)}% Buys`,
      detail: `Heavy sell pressure: ${formatCompactNumber(totalSells24h)} sells vs ${formatCompactNumber(totalBuys24h)} buys in the last 24h.`,
    });
  } else if (buyPressurePct < 40 || totalTrades24h < 20) {
    score -= 6;
    checks.push({
      id: 'buy-sell-pressure',
      title: 'Are people actively buying & selling?',
      status: 'amber',
      badge: `${Math.round(buyPressurePct)}% Buys`,
      detail: `Mixed 24h activity (${formatCompactNumber(totalBuys24h)} buys / ${formatCompactNumber(totalSells24h)} sells). Keep an eye on momentum.`,
    });
  } else {
    checks.push({
      id: 'buy-sell-pressure',
      title: 'Are people actively buying & selling?',
      status: 'green',
      badge: `${Math.round(buyPressurePct)}% Buys`,
      detail: `Healthy two-way market with ${formatCompactNumber(totalBuys24h)} buys and ${formatCompactNumber(totalSells24h)} sells in the last 24h.`,
    });
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  let verdict = 'GREEN';
  let verdictLabel = 'Looks Safe for Everyday Swaps';
  let summary = `${token.symbol} passed on-chain authority checks and has solid Solana DEX liquidity. Always double-check slippage before confirming.`;

  if (hasCriticalRedFlag || score < 50) {
    verdict = 'RED';
    verdictLabel = 'High Risk — Pause Before Swapping';
    summary = `${token.symbol} triggered critical safety warnings (active creator controls or very thin liquidity). Beginners should avoid or research thoroughly.`;
  } else if (score < 78) {
    verdict = 'AMBER';
    verdictLabel = 'Proceed With Caution';
    summary = isStablecoin
      ? `${token.symbol} is a widely traded regulated stablecoin. Issuer mint/freeze controls are normal for fiat-backed stablecoins.`
      : `${token.symbol} has a few yellow flags (newer pool, tighter liquidity, or mixed trading pressure). Start small and verify your slippage.`;
  }

  return {
    score,
    verdict,
    verdictLabel,
    summary,
    checks,
    metrics: {
      totalLiquidityUsd,
      topPoolLiquidityUsd,
      liqToFdvRatio,
      oldestPoolDays: referenceAgeDays,
      topPoolAgeDays,
      totalBuys24h,
      totalSells24h,
      buyPressurePct,
      priceChange24h: topPool?.priceChange24h ?? null,
    },
  };
}

/**
 * 格式化 DEX 标识符为可读名称
 */
export function formatDexName(dexId = '') {
  return dexId
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim() || 'Solana DEX';
}

/**
 * 格式化美元大数（$1.24B / $54.2M / $12.3K / $820.50）
 */
export function formatUsd(val) {
  const num = toFiniteNumber(val);
  if (num === null) return '—';
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(2)}K`;
  return `${sign}$${abs.toFixed(2)}`;
}

/**
 * 格式化代币单价（兼容极小 Meme 币价格如 $0.00001423）
 */
export function formatPrice(val) {
  const num = toFiniteNumber(val);
  if (num === null) return '—';
  if (num === 0) return '$0.00';
  if (num >= 1000) return `$${num.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  if (num >= 1) return `$${num.toFixed(4)}`;
  if (num >= 0.01) return `$${num.toFixed(5)}`;
  if (num >= 0.0001) return `$${num.toFixed(6)}`;
  return `$${num.toPrecision(4)}`;
}

/**
 * 格式化紧凑数字（12.4K / 3.2M）
 */
export function formatCompactNumber(val) {
  const num = toFiniteNumber(val);
  if (num === null) return '—';
  if (num >= 1e9) return `${(num / 1e9).toFixed(2)}B`;
  if (num >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`;
  return Math.round(num).toLocaleString('en-US');
}

/**
 * 格式化池子年龄（天数 -> "1.8 years" / "42 days" / "6 hours"）
 */
export function formatAge(days) {
  const num = toFiniteNumber(days);
  if (num === null) return 'Unknown';
  if (num < 1) {
    const hours = Math.max(1, Math.round(num * 24));
    return `${hours}h`;
  }
  if (num < 60) return `${Math.round(num)} days`;
  if (num < 365) return `${(num / 30).toFixed(1)} mos`;
  return `${(num / 365).toFixed(1)} yrs`;
}

/**
 * 截断展示 Solana 地址（例如 JUPy...DvCN）
 */
export function shortenAddress(addr, chars = 4) {
  if (!addr || typeof addr !== 'string') return '—';
  if (addr.length <= chars * 2 + 3) return addr;
  return `${addr.slice(0, chars)}...${addr.slice(-chars)}`;
}
