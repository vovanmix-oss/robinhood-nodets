# robinhood-nodets

Typed Node.js & TypeScript client SDK for Robinhood equities, options, crypto, quotes, fundamentals, historicals, watchlists, and portfolio workflows.

## Features

- **TypeScript-First API**: Typed responses and request options across authentication, quotes, fundamentals, portfolio positions, equities orders, options chains, and crypto holdings.
- **Token, MFA & Device-Challenge Auth**: Supports direct bearer-token initialization as well as username/password authentication with SMS/app challenge submission (`submitChallenge`) and token refresh (`refresh_token`).
- **SSRF & Endpoint Guardrails**: Enforces HTTPS host allowlisting on pagination and order-cancellation URLs.

## Installation

```bash
npm install robinhood-nodets
```

## Quick Start

### 1. Authenticate (Bearer Token or Credentials + MFA Challenge)

```ts
import Robinhood, { submitChallenge } from "robinhood-nodets";

// Option A: Initialize with an existing access token
const session = await Robinhood({ token: process.env.ROBINHOOD_ACCESS_TOKEN! });

if (session.status === "authenticated") {
  const api = session.rh;
  const quotes = await api.quote_data("AAPL");
  console.log(quotes[0]?.last_trade_price);
}
```

For interactive MFA or SMS/app device verification challenges:

```ts
const login = await Robinhood({
  username: process.env.RH_USERNAME!,
  password: process.env.RH_PASSWORD!,
});

if (login.status === "awaiting_input" && login.challengeId) {
  await submitChallenge(login.challengeId, "123456");
}
```

### 2. Market Data, Fundamentals & Historicals

```ts
const quotes = await api.quote_data("NVDA");
const fundamentals = await api.fundamentals("NVDA");
const candles = await api.historicals("NVDA", "day", "year");
const latestNews = await api.news("NVDA");
```

### 3. Portfolio Positions, Accounts & Orders

```ts
const accounts = await api.accounts();
const openPositions = await api.nonzero_positions();
const recentOrders = await api.orders({ fetchMaxPages: 2 });
const cryptoHoldings = await api.crypto_holdings();

// Equities limit buy / sell order
const instrumentList = await api.instruments("AAPL");
const order = await api.place_buy_order({
  type: "limit",
  time: "gfd",
  bid_price: 195.0,
  quantity: 1,
  instrument: {
    url: instrumentList[0].url,
    symbol: "AAPL",
  },
});

await api.cancel_order(order);
```

### 4. Options Chains & Positions

```ts
const expirations = await api.options_dates("AAPL");
const chainContracts = await api.options_available("AAPL", expirations.expiration_dates[0], "call");
const optionPositions = await api.options_positions();
```

## API Surface Overview

| Category | Methods |
| :--- | :--- |
| **Auth & Session** | `Robinhood(credentials)`, `submitChallenge(challengeId, code)`, `api.refresh_token({ refresh_token, device_token })`, `api.expire_token()` |
| **Equities & Quotes** | `quote_data(symbol)`, `fundamentals(ticker)`, `historicals(symbol, interval, span)`, `instruments(symbol)`, `instruments_by_id(id)`, `popularity(symbol)`, `splits(instrument)`, `news(symbol)`, `earnings(options)`, `tag(tag)`, `sp500_up()`, `sp500_down()` |
| **Portfolio & Account** | `user()`, `accounts()`, `investment_profile()`, `positions()`, `nonzero_positions()`, `dividends()`, `transfers()`, `watchlists()`, `create_watch_list(name)` |
| **Orders** | `orders(options)`, `place_buy_order(options)`, `place_sell_order(options)`, `cancel_order(orderOrId)` |
| **Options & Crypto** | `options_dates(symbol)`, `options_available(symbol, expirationDate, type)`, `options_positions()`, `options_orders()`, `get_currency_pairs()`, `get_crypto(symbol)`, `crypto_holdings()` |

## Development & Verification

```bash
npm run typecheck
npm test
```

## Acknowledgments

Modernized TypeScript continuation of [aurbano/robinhood-node](https://github.com/aurbano/robinhood-node).

## License

MIT — [https://github.com/vovanmix-oss/robinhood-nodets](https://github.com/vovanmix-oss/robinhood-nodets)
