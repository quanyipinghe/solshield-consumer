# SolShield — Pre-Swap Solana Token Safety & Liquidity Checker

> **CoinGecko × Superteam Hackathon Track:** *Long Tail: Consumer Apps with CoinGecko Data*  
> **Design Lens:** *"Could someone new to crypto use it without help?"*

**SolShield** is a zero-dependency, beginner-friendly Solana consumer web app that translates complex on-chain token authorities and DEX liquidity metrics into an instant **Green / Amber / Red** plain-English pre-swap safety verdict.

Instead of forcing newcomers to decipher raw block explorers, Mint/Freeze authority pubkeys, FDV ratios, and AMM slippage math, users simply paste any Solana token mint address (or tap a one-click preset like **SOL, JUP, BONK, WIF, FARTCOIN, PNUT, USDC**) and immediately see:

- **Plain-English Safety Verdict (0–100 score)**: Clear Green / Amber / Red badge with 6 jargon-free questions (*"Can creators print unlimited coins?"*, *"Can your wallet be frozen?"*, *"Is there enough cash in the pool to sell?"*, etc.).
- **Live Solana DEX Liquidity & Pressure**: Real-time price, 24h change, FDV, volume, pool age, Liquidity-to-FDV ratio, top Solana DEX pools, and a visual **24h Buy vs. Sell Pressure** bar.
- **Interactive Quick Swap Impact Estimator**: Enter any USD trade size (`$100`, `$1,000`, `$10,000`, or custom) to see constant-product price impact and estimated slippage cost in plain English.
- **Real Solana Wallet Connect & Shareable Pre-Swap Links**: Connect **Phantom** or **Solflare** to inspect live SOL balance + USD value, or copy a `?mint=<address>` link to share a live safety check with friends before they swap.

---

## Quick Start & Setup

SolShield has **zero third-party dependencies** and **no build step**. You can run it with Node.js, Python, or deploy directly to GitHub Pages / static hosting.

### Option 1: Run with Node.js (Recommended — includes optional API key proxy)

```bash
cd solshield-consumer
cp .env.example .env   # Optional: add COINGECKO_API_KEY or custom SOLANA_RPC_URL
npm start              # Starts http://127.0.0.1:3001
```

### Option 2: Run as Pure Static Files (GitHub Pages / Python / npx serve)

```bash
python3 -m http.server 8080
# or
npx serve .
```

### Run Automated Tests

```bash
npm test
# or
node test.mjs
```

### Environment Variables (`.env.example`)

Copy `.env.example` to `.env` if you want to configure optional settings for the local Node.js server (never commit `.env` with real keys):

```env
COINGECKO_API_KEY=
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
PORT=3001
```

You can also enter a CoinGecko Demo/Pro API key or custom Solana RPC URL directly inside the in-app **Settings** modal (stored only in your browser's `localStorage`).

---

## How CoinGecko API is used

SolShield relies on live **CoinGecko** and **GeckoTerminal (CoinGecko Onchain DEX)** APIs with zero mocked or hardcoded market data:

1. **Live SOL Reference Price (`CoinGecko /api/v3/simple/price`)**:
   - Endpoint: `https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true`
   - Powers the live SOL/USD header ticker and converts connected Solana wallet balances into real-time USD value.
   - Supports optional Demo (`x-cg-demo-api-key`) and Pro (`x-cg-pro-api-key`) API keys via `.env` proxy (`/api/proxy/coingecko/...`) or browser Settings.
2. **Token Metadata & Top Solana Pools (`GeckoTerminal /api/v2/networks/solana/tokens/{mint}?include=top_pools`)**:
   - Fetches live token USD price, FDV, market cap, total DEX reserve liquidity, 24h volume, and top liquidity pools.
3. **Full Solana DEX Pool Breakdown (`GeckoTerminal /api/v2/networks/solana/tokens/{mint}/pools`)**:
   - Fetches pool creation timestamps (for Pool Age scoring), individual DEX reserves (for Quick Swap Impact estimation), 24h volume, 24h price change, and 24h buy/sell transaction counts (for the Buy vs. Sell Pressure bar).

---

## How Solana is used

SolShield integrates directly with **Solana Mainnet** in three real, verifiable ways:

1. **Live On-Chain Authority Verification (`getAccountInfo` with `jsonParsed`)**:
   - Sends a JSON-RPC request directly to `https://api.mainnet-beta.solana.com` (or user-configured RPC) to read the SPL Mint account's live `mintAuthority`, `freezeAuthority`, `decimals`, and `supply`.
   - Surfaces the raw on-chain proof directly in the UI alongside a Solscan link and translates active vs. revoked authorities into plain-English risk warnings (while properly recognizing regulated fiat-backed stablecoins like USDC).
2. **Real Phantom & Solflare Wallet Connection (`window.solana` / `window.solflare`)**:
   - Connects directly to injected Solana wallets, displays the connected wallet address, and calls Solana Mainnet RPC `getBalance` to show live SOL holdings and USD value.
3. **Shareable Pre-Swap Check Links (`?mint=<SolanaMintAddress>`)**:
   - Every token check generates a shareable URL that automatically loads live Solana on-chain and DEX liquidity data for that mint.

---

## Screenshots

| Overview & Live Search | Plain-English Safety Report | Wallet & Quick Swap Impact Estimator |
| --- | --- | --- |
| ![SolShield Overview](screenshots/01-overview.png) | ![SolShield Safety Report](screenshots/02-safety-report.png) | ![SolShield Wallet & Swap Impact](screenshots/03-wallet-swap.png) |

---

## CoinGecko Attribution

Market prices and Solana DEX liquidity data are **Powered by [CoinGecko API](https://www.coingecko.com/en/api)**.
