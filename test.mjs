/**
 * SolShield 自动化测试套件（零第三方依赖，使用 Node.js 内置 node:assert）
 * 验证：API 解析、安全评分引擎、Solana RPC 解析、滑点估算、真实接口连通性与 HTTP 服务健康度
 */

import assert from 'node:assert/strict';
import {
  PRESET_TOKENS,
  estimateSwapImpact,
  evaluateSafetyReport,
  fetchOnChainMintInfo,
  fetchSolMarketPrice,
  fetchTokenAndPools,
  formatAge,
  formatPrice,
  formatUsd,
  isValidSolanaAddress,
  parseGeckoPoolsResponse,
  parseGeckoTokenResponse,
  parseOnChainMintResponse,
  shortenAddress,
} from './api.js';
import { createAppServer } from './server.mjs';

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

// 1. 地址校验与格式化工具测试
test('validates Solana Base58 addresses and formats numbers cleanly', () => {
  assert.equal(isValidSolanaAddress('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'), true);
  assert.equal(isValidSolanaAddress('So11111111111111111111111111111111111111112'), true);
  assert.equal(isValidSolanaAddress('0x1234567890abcdef'), false);
  assert.equal(isValidSolanaAddress('short'), false);
  assert.equal(isValidSolanaAddress(''), false);

  assert.equal(formatUsd(1_250_000_000), '$1.25B');
  assert.equal(formatUsd(42_500_000), '$42.50M');
  assert.equal(formatUsd(8_400), '$8.40K');
  assert.equal(formatUsd(12.345), '$12.35');
  assert.equal(formatPrice(0.00001423), '$0.00001423');
  assert.equal(formatAge(0.5), '12h');
  assert.equal(formatAge(45), '45 days');
  assert.equal(formatAge(400), '1.1 yrs');
  assert.equal(shortenAddress('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', 4), 'JUPy...DvCN');
  assert.equal(PRESET_TOKENS.length, 7);
});

// 2. GeckoTerminal 代币与池子解析测试
test('parses GeckoTerminal token and pools responses accurately', () => {
  const sampleTokenPayload = {
    data: {
      attributes: {
        address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
        name: 'Jupiter',
        symbol: 'jup',
        decimals: 6,
        image_url: 'https://example.com/jup.png',
        coingecko_coin_id: 'jupiter-exchange-solana',
        normalized_total_supply: '6861485401.34',
        price_usd: '0.24',
        fdv_usd: '1646000000',
        market_cap_usd: '800000000',
        total_reserve_in_usd: '45000000',
        volume_usd: { h24: '28000000' },
      },
    },
    included: [
      {
        id: 'solana_pool1',
        type: 'pool',
        attributes: {
          address: 'PoolAddress1111111111111111111111111111111',
          name: 'JUP / SOL',
          pool_created_at: '2024-03-19T03:11:43Z',
          reserve_in_usd: '18500000',
          volume_usd: { h24: '9200000' },
          price_change_percentage: { h24: '3.45' },
          transactions: { h24: { buys: 4200, sells: 3800, buyers: 1200, sellers: 1100 } },
        },
        relationships: { dex: { data: { id: 'raydium-clmm' } } },
      },
    ],
  };

  const parsed = parseGeckoTokenResponse(sampleTokenPayload);
  assert.equal(parsed.token.symbol, 'JUP');
  assert.equal(parsed.token.priceUsd, 0.24);
  assert.equal(parsed.token.totalReserveUsd, 45_000_000);
  assert.equal(parsed.includedPools.length, 1);
  assert.equal(parsed.includedPools[0].dex, 'Raydium Clmm');
  assert.equal(parsed.includedPools[0].buys24h, 4200);

  const pools = parseGeckoPoolsResponse({ data: sampleTokenPayload.included });
  assert.equal(pools.length, 1);
  assert.equal(pools[0].reserveUsd, 18_500_000);
});

// 3. Solana Mainnet RPC `getAccountInfo` 解析测试
test('parses Solana RPC jsonParsed mint account info', () => {
  const revokedPayload = {
    jsonrpc: '2.0',
    id: 1,
    result: {
      value: {
        owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
        data: {
          parsed: {
            info: {
              decimals: 6,
              freezeAuthority: null,
              isInitialized: true,
              mintAuthority: null,
              supply: '6861485401343714',
            },
          },
        },
      },
    },
  };

  const info = parseOnChainMintResponse(revokedPayload, 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN');
  assert.equal(info.found, true);
  assert.equal(info.mintAuthority, null);
  assert.equal(info.freezeAuthority, null);
  assert.equal(info.decimals, 6);
  assert.ok(Math.abs(info.supplyUi - 6861485401.343714) < 0.01);
});

// 4. 安全评分逻辑测试（Green / Amber / Red 三种典型场景）
test('scores safe token GREEN, regulated stablecoin AMBER, and risky token RED', () => {
  const now = Date.parse('2026-06-01T00:00:00Z');

  // 场景 A：成熟安全代币（权限全撤销 + 深度充足 + 老池子 + 活跃双边交易）
  const safeReport = evaluateSafetyReport({
    token: {
      address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
      symbol: 'JUP',
      fdvUsd: 1_500_000_000,
      totalReserveUsd: 45_000_000,
    },
    pools: [
      {
        createdAt: '2024-03-19T00:00:00Z',
        reserveUsd: 18_000_000,
        buys24h: 3200,
        sells24h: 2900,
        priceChange24h: 2.1,
      },
    ],
    onChain: { found: true, mintAuthority: null, freezeAuthority: null },
    now,
  });
  assert.equal(safeReport.verdict, 'GREEN');
  assert.ok(safeReport.score >= 90, `Expected >= 90, got ${safeReport.score}`);

  // 场景 B：受监管稳定币 USDC（发行方保留铸造与冻结权限，不应误报为 RED 跑路盘）
  const usdcReport = evaluateSafetyReport({
    token: {
      address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      symbol: 'USDC',
      fdvUsd: 10_000_000_000,
      totalReserveUsd: 250_000_000,
    },
    pools: [
      {
        createdAt: '2022-01-01T00:00:00Z',
        reserveUsd: 100_000_000,
        buys24h: 25000,
        sells24h: 24000,
        priceChange24h: 0.01,
      },
    ],
    onChain: {
      found: true,
      mintAuthority: 'BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG',
      freezeAuthority: '7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar',
    },
    now,
  });
  assert.notEqual(usdcReport.verdict, 'RED');

  // 场景 C：高危土狗新币（权限未撤销 + 流动性极薄 + 刚上线 1 天 + 抛压巨大）
  const riskyReport = evaluateSafetyReport({
    token: {
      address: 'RiskyMint1111111111111111111111111111111111',
      symbol: 'RUGX',
      fdvUsd: 50_000_000,
      totalReserveUsd: 12_000,
    },
    pools: [
      {
        createdAt: '2026-05-31T00:00:00Z',
        reserveUsd: 12_000,
        buys24h: 10,
        sells24h: 180,
        priceChange24h: -68,
      },
    ],
    onChain: {
      found: true,
      mintAuthority: 'CreatorWallet11111111111111111111111111111',
      freezeAuthority: 'CreatorWallet11111111111111111111111111111',
    },
    now,
  });
  assert.equal(riskyReport.verdict, 'RED');
  assert.ok(riskyReport.score < 30, `Expected < 30, got ${riskyReport.score}`);
});

// 5. 恒定乘积滑点估算器测试
test('estimates constant-product swap price impact accurately', () => {
  // $1,000 交易进入 $10,000,000 流动性的池子（单边 $5,000,000）-> ~0.02% 低滑点
  const smooth = estimateSwapImpact(1_000, 10_000_000);
  assert.equal(smooth.severity, 'low');
  assert.ok(smooth.impactPct < 0.05);

  // $1,000 交易进入 $20,000 流动性的池子（单边 $10,000）-> ~9.09% 高滑点
  const heavy = estimateSwapImpact(1_000, 20_000);
  assert.equal(heavy.severity, 'high');
  assert.ok(heavy.impactPct > 8 && heavy.impactPct < 10);

  // 零流动性池子
  const dead = estimateSwapImpact(100, 0);
  assert.equal(dead.severity, 'high');
  assert.equal(dead.impactPct, 100);
});

// 6. 真实 CoinGecko + GeckoTerminal + Solana Mainnet RPC 联调冒烟测试
test('fetches real live data from CoinGecko, GeckoTerminal, and Solana Mainnet RPC', async () => {
  const jupMint = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';

  const [solPrice, market, onChain] = await Promise.all([
    fetchSolMarketPrice(),
    fetchTokenAndPools(jupMint),
    fetchOnChainMintInfo(jupMint),
  ]);

  assert.ok(solPrice.usd > 0, `Expected positive live SOL price, got ${solPrice.usd}`);
  assert.equal(market.token.symbol, 'JUP');
  assert.ok(market.token.priceUsd > 0, 'Expected positive live JUP price');
  assert.ok(market.pools.length > 0, 'Expected at least 1 live Solana DEX pool for JUP');

  assert.equal(onChain.found, true);
  assert.equal(onChain.decimals, 6);
  assert.equal(onChain.mintAuthority, null);
  assert.equal(onChain.freezeAuthority, null);

  const report = evaluateSafetyReport({
    token: market.token,
    pools: market.pools,
    onChain,
  });
  assert.equal(report.verdict, 'GREEN');
  assert.equal(report.checks.length, 6);
});

// 7. 本地 HTTP 服务器健康检查与安全防护测试
test('serves static assets, /api/health, and blocks .env access', async () => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.service, 'solshield-consumer');

    const indexRes = await fetch(`${baseUrl}/`);
    assert.equal(indexRes.status, 200);
    assert.match(indexRes.headers.get('content-type') || '', /text\/html/);
    const html = await indexRes.text();
    assert.match(html, /Powered by <strong>CoinGecko API<\/strong>/);

    const apiJsRes = await fetch(`${baseUrl}/api.js`);
    assert.equal(apiJsRes.status, 200);
    assert.match(apiJsRes.headers.get('content-type') || '', /javascript/);

    const envRes = await fetch(`${baseUrl}/.env`);
    assert.equal(envRes.status, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

// 执行全部测试
async function runAll() {
  let passed = 0;
  let failed = 0;

  for (const t of tests) {
    try {
      await t.fn();
      passed += 1;
      console.log(`PASS  ${t.name}`);
    } catch (err) {
      failed += 1;
      console.error(`FAIL  ${t.name}`);
      console.error(`      ${err?.stack || err}`);
    }
  }

  console.log(`\nTest summary: ${passed} passed, ${failed} failed (${tests.length} total)`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

runAll();
