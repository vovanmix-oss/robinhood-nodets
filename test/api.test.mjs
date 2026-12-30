import { describe, it, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

const calls = [];
let nextResponses = [];

function queueResponse(body, { ok = true, status = 200, statusText = "OK" } = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  nextResponses.push({
    ok,
    status,
    statusText,
    text: async () => text,
    json: async () => JSON.parse(text),
  });
}

mock.module("node-fetch", {
  defaultExport: async (url, init) => {
    calls.push({ url: String(url), init });
    const res = nextResponses.shift();
    if (!res) {
      throw new Error(`Unexpected fetch: ${url}`);
    }
    return res;
  },
});

const { RobinhoodApi, submitChallenge } = await import("../dist/index.js");
const { authenticate } = await import("../dist/auth.js");
const { robinhoodApiBaseUrl } = await import("../dist/constants.js");

beforeEach(() => {
  calls.length = 0;
  nextResponses = [];
});

describe("RobinhoodApi", () => {
  it("orders() works without options and honors fetchMaxPages exactly", async () => {
    const api = new RobinhoodApi("tok");

    queueResponse({ results: [{ id: "1" }], next: `${robinhoodApiBaseUrl}orders/?cursor=2` });
    const single = await api.orders();
    assert.deepEqual(single, [{ id: "1" }]);
    assert.equal(calls.length, 1);

    calls.length = 0;
    queueResponse({ results: [{ id: "1" }], next: `${robinhoodApiBaseUrl}orders/?cursor=2` });
    queueResponse({ results: [{ id: "2" }], next: `${robinhoodApiBaseUrl}orders/?cursor=3` });
    const onePage = await api.orders({ fetchMaxPages: 1 });
    assert.deepEqual(onePage, [{ id: "1" }]);
    assert.equal(calls.length, 1);

    calls.length = 0;
    nextResponses = [];
    queueResponse({ results: [{ id: "1" }], next: `${robinhoodApiBaseUrl}orders/?cursor=2` });
    queueResponse({ results: [{ id: "2" }], next: `${robinhoodApiBaseUrl}orders/?cursor=3` });
    queueResponse({ results: [{ id: "3" }], next: null });
    const twoPages = await api.orders({ fetchMaxPages: 2 });
    assert.deepEqual(twoPages, [{ id: "1" }, { id: "2" }]);
    assert.equal(calls.length, 2);

    calls.length = 0;
    nextResponses = [];
    const zeroPages = await api.orders({ fetchMaxPages: 0 });
    assert.deepEqual(zeroPages, []);
    assert.equal(calls.length, 0);
  });

  it("places orders with stop_price without mutating caller options", async () => {
    const api = new RobinhoodApi("tok");
    queueResponse({ id: "ord-1" });

    const opts = {
      instrument: { url: `${robinhoodApiBaseUrl}instruments/123/`, symbol: "aapl" },
      bid_price: 150,
      stop_price: 148.5,
      quantity: 2,
      side: "sell",
      type: "limit",
      trigger: "stop",
      market_hours: "regular_hours",
    };

    await api.place_buy_order(opts);
    assert.equal(opts.side, "sell");

    const sent = JSON.parse(calls[0].init.body);
    assert.equal(sent.side, "buy");
    assert.equal(sent.symbol, "AAPL");
    assert.equal(sent.stop_price, 148.5);
  });

  it("includes response body when _place_order fails", async () => {
    const api = new RobinhoodApi("tok");
    queueResponse(
      { detail: "Not enough buying power." },
      { ok: false, status: 400, statusText: "Bad Request" }
    );

    await assert.rejects(
      () =>
        api.place_buy_order({
          instrument: { url: `${robinhoodApiBaseUrl}instruments/123/`, symbol: "AAPL" },
          bid_price: 100,
          quantity: 1,
          side: "buy",
          type: "limit",
          market_hours: "regular_hours",
        }),
      /400 Bad Request.*Not enough buying power\./
    );
  });

  it("builds single-slash URLs for splits, news, and options_dates", async () => {
    const api = new RobinhoodApi("tok");

    queueResponse({ results: [] });
    await api.splits("inst-1");
    assert.equal(calls[0].url, `${robinhoodApiBaseUrl}instruments/inst-1/splits/`);

    queueResponse({ results: [] });
    await api.news("AAPL");
    assert.equal(calls[1].url, `${robinhoodApiBaseUrl}midlands/news/AAPL/`);

    queueResponse({ results: [{ tradable_chain_id: "chain-9" }] });
    queueResponse({ expiration_dates: [] });
    await api.options_dates("AAPL");
    assert.equal(calls[3].url, `${robinhoodApiBaseUrl}options/chains/chain-9/`);
  });
});

describe("auth workflow", () => {
  it("uses single-slash endpoints and clears workflow state after completion", async () => {
    queueResponse({ verification_workflow: { id: "server-wf-1" } });
    queueResponse({ id: "machine-1" });
    queueResponse({
      context: { sheriff_challenge: { id: "chal-1", type: "sms" } },
    });

    const step1 = await authenticate({
      username: "u@example.com",
      password: "secret",
      deviceToken: "dev-1",
    });
    assert.equal(step1.status, "awaiting_input");
    assert.ok(step1.workflow_id);
    assert.equal(calls[1].url, `${robinhoodApiBaseUrl}pathfinder/user_machine/`);
    assert.equal(
      calls[2].url,
      `${robinhoodApiBaseUrl}pathfinder/inquiries/machine-1/user_view/`
    );

    queueResponse({ status: "validated" });
    queueResponse({ ok: true });
    queueResponse({ access_token: "final-tok" });

    const step2 = await submitChallenge(step1.workflow_id, "123456");
    assert.equal(step2.status, "success");
    assert.equal(step2.tokenData.access_token, "final-tok");
    assert.equal(calls[3].url, `${robinhoodApiBaseUrl}challenge/chal-1/respond/`);
    assert.equal(
      calls[4].url,
      `${robinhoodApiBaseUrl}pathfinder/inquiries/machine-1/user_view/`
    );

    await assert.rejects(() => submitChallenge(step1.workflow_id, "123456"), /Invalid workflow ID/);
  });

  it("does not log secrets, device tokens, or access tokens during auth", async () => {
    const logged = [];
    const origLog = console.log;
    const origErr = console.error;
    console.log = (...args) => logged.push(args.map(String).join(" "));
    console.error = (...args) => logged.push(args.map(String).join(" "));
    try {
      queueResponse({ verification_workflow: { id: "server-wf-2" } });
      queueResponse({ id: "machine-2" });
      queueResponse({
        context: { sheriff_challenge: { id: "chal-2", type: "sms" } },
      });

      const step1 = await authenticate({
        username: "u@example.com",
        password: "secret",
        deviceToken: "dev-1",
      });
      assert.equal(step1.status, "awaiting_input");

      queueResponse({ status: "validated" });
      queueResponse({ ok: true });
      queueResponse({ access_token: "final-tok", refresh_token: "refresh-tok" });

      const step2 = await submitChallenge(step1.workflow_id, "654321");
      assert.equal(step2.status, "success");
    } finally {
      console.log = origLog;
      console.error = origErr;
    }
    const combined = logged.join("\n");
    assert.ok(!combined.includes("secret"), "stdout/stderr leaked password");
    assert.ok(!combined.includes("final-tok"), "stdout/stderr leaked access token");
    assert.ok(!combined.includes("refresh-tok"), "stdout/stderr leaked refresh token");
    assert.ok(!combined.includes("dev-1"), "stdout/stderr leaked device token");
  });
});

describe("URL and path segment validation", () => {
  it("blocks disallowed hosts and schemes without invoking fetch", async () => {
    const api = new RobinhoodApi("tok");
    await assert.rejects(() => api.url("https://evil.example/steal"), /Disallowed Robinhood API host/);
    await assert.rejects(() => api.url("http://api.robinhood.com/user/"), /must use https/);
    await assert.rejects(() => api.cancel_order({ cancel: "https://evil.example/cancel" }), /Disallowed Robinhood API host/);
    assert.equal(calls.length, 0);

    queueResponse({ results: [{ id: "1" }], next: "https://evil.example/orders" });
    await assert.rejects(() => api.orders({ fetchMaxPages: 2 }), /Disallowed Robinhood API host/);
    assert.equal(calls.length, 1);
  });

  it("rejects path traversal segments", async () => {
    const api = new RobinhoodApi("tok");
    await assert.rejects(() => api.splits("../orders"), /Invalid instrument path segment/);
    await assert.rejects(() => api.fundamentals("AAPL/../../user"), /Invalid ticker path segment/);
    assert.equal(calls.length, 0);
  });
});
