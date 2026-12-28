// Run with: node server/poker/test/guard.test.js (after npm install in server/poker)
// The limits for each visitor, and the spending shutoff, against fake AWS services.
const assert = require("assert");
const { mockClient } = require("aws-sdk-client-mock");
const { CloudWatchClient, GetMetricStatisticsCommand } = require("@aws-sdk/client-cloudwatch");
const { LambdaClient, GetFunctionConcurrencyCommand, PutFunctionConcurrencyCommand, DeleteFunctionConcurrencyCommand } = require("@aws-sdk/client-lambda");
const { SNSClient, PublishCommand } = require("@aws-sdk/client-sns");
const { ApiGatewayManagementApiClient, PostToConnectionCommand, DeleteConnectionCommand } = require("@aws-sdk/client-apigatewaymanagementapi");
const { DynamoDBDocumentClient, GetCommand, PutCommand } = require("@aws-sdk/lib-dynamodb");
process.env.AWS_REGION = "us-east-1";
process.env.TABLE_NAME = "t";
process.env.ALLOWED_ORIGINS = "";

const tests = [];
const t = (name, fn) => tests.push([name, fn]);

/* ----- Limits ----- */
const { createLimits, addressKey, LIMITS, MAX_BUCKETS } = require("../limits.js");
t("limits: a burst, then a steady rate, each visitor apart", () => {
  let now = 0;
  const l = createLimits({ now: () => now });
  for (let k = 0; k < LIMITS.connection.burst; k++) assert.ok(l.take("connection", "a"));
  assert.ok(!l.take("connection", "a"));
  assert.ok(l.take("connection", "b"));
  now += 1000;
  assert.ok(l.take("connection", "a") && l.take("connection", "a") && !l.take("connection", "a"));
  assert.ok(l.take("address", ""), "an unknown address isn't limited");
});
t("limits: twenty people in one building playing quickly are never refused", () => {
  let now = 0;
  const l = createLimits({ now: () => now });
  for (let p = 0; p < 20; p++) assert.ok(l.take("connect", "home") && l.take("create", "home"));
  for (let s = 0; s < 3600; s += 5) {           // everyone moves every five seconds, all at once
    now = s * 1000;
    for (let p = 0; p < 20; p++) assert.ok(l.take("connection", "p" + p) && l.take("address", "home"));
  }
});
t("limits: memory stays bounded", () => {
  const l = createLimits({ now: () => 0 });
  for (let k = 0; k < MAX_BUCKETS * 2; k++) l.take("connect", "x" + k);
  assert.ok(l.size <= MAX_BUCKETS);
});
t("limits: an IPv6 household is one address", () => {
  assert.equal(addressKey("203.0.113.9"), "203.0.113.9");
  assert.equal(addressKey("2001:db8:0:1:aaaa::1"), addressKey("2001:0db8:0000:0001:bbbb:1:2:3"));
  assert.notEqual(addressKey("2001:db8:0:1::1"), addressKey("2001:db8:0:2::1"));
  assert.equal(addressKey("2001:db8::1"), "2001:db8:0:0");
});

/* ----- The server using them ----- */
t("handler: a flood is hung up on without touching the database; others play on", async () => {
  const db = mockClient(DynamoDBDocumentClient), gw = mockClient(ApiGatewayManagementApiClient);
  db.on(GetCommand).resolves({});
  db.on(PutCommand).resolves({});
  gw.on(PostToConnectionCommand).resolves({});
  gw.on(DeleteConnectionCommand).resolves({});
  const { handler } = require("../handler.js");
  const ev = (routeKey, connectionId, ip, body) => ({ requestContext: { routeKey, connectionId, domainName: "x.example", stage: "prod", identity: { sourceIp: ip } }, body: body && JSON.stringify({ protocol: 1, ...body }) });
  const codes = [];
  for (let k = 0; k < 60; k++) codes.push((await handler(ev("$default", "flood", "192.0.2.1", { op: "ping" }))).statusCode);
  assert.equal(codes[0], 200);
  assert.equal(codes.at(-1), 429);
  assert.equal(gw.commandCalls(DeleteConnectionCommand)[0].args[0].input.ConnectionId, "flood");
  assert.equal(db.calls().length, 0);
  // Told why, in words fit to be read aloud, before the line is cut.
  const order = gw.calls().map((c) => c.args[0]).filter((c) => c.input.ConnectionId === "flood");
  const cut = order.findIndex((c) => c instanceof DeleteConnectionCommand);
  const why = JSON.parse(Buffer.from(order[cut - 1].input.Data).toString());
  assert.equal(why.code, "slow");
  assert.match(why.message, /Please wait half a minute/);
  assert.equal((await handler(ev("$default", "calm", "192.0.2.2", { op: "ping" }))).statusCode, 200);

  const connects = [];
  for (let k = 0; k < 60; k++) connects.push((await handler(ev("$connect", "c" + k, "192.0.2.3"))).statusCode);
  assert.equal(connects[0], 200);
  assert.equal(connects.at(-1), 429);

  // Starting table after table: a polite refusal.
  const said = () => JSON.parse(Buffer.from(gw.commandCalls(PostToConnectionCommand).at(-1).args[0].input.Data).toString());
  for (let k = 0; k < LIMITS.create.burst; k++) {
    await handler(ev("$default", "m" + k, "192.0.2.4", { op: "create", name: "A", game: "mancala" }));
    assert.equal(said().op, "joined");
  }
  await handler(ev("$default", "m", "192.0.2.4", { op: "create", name: "A", game: "mancala" }));
  assert.equal(said().op, "error");
  assert.match(said().message, /Too many tables/);
});

/* ----- The shutoff ----- */
const { check, estimate, handler: guard } = require("../guard.js");
const cw = mockClient(CloudWatchClient), lam = mockClient(LambdaClient), sns = mockClient(SNSClient);
const env = { MONTHLY_LIMIT_USD: "20", SERVER_FUNCTION: "server", SERVER_MEMORY_MB: "1024", API_ID: "api", TABLE_NAME: "t", ALERT_TOPIC: "topic" };
const NOW = new Date("2026-12-20T10:00:00Z");
let reserved;
function aws(usage) {
  cw.reset(); lam.reset(); sns.reset();
  cw.on(GetMetricStatisticsCommand).callsFake((i) => ({ Datapoints: [{ Sum: (usage[i.MetricName] || 0) / 2 }, { Sum: (usage[i.MetricName] || 0) / 2 }] }));
  lam.on(GetFunctionConcurrencyCommand).callsFake(() => (reserved === undefined ? {} : { ReservedConcurrentExecutions: reserved }));
  lam.on(PutFunctionConcurrencyCommand).callsFake((i) => { reserved = i.ReservedConcurrentExecutions; return {}; });
  lam.on(DeleteFunctionConcurrencyCommand).callsFake(() => { reserved = undefined; return {}; });
  sns.on(PublishCommand).resolves({});
}
const mails = () => sns.commandCalls(PublishCommand).map((c) => c.args[0].input.Subject);
const QUIET = { MessageCount: 4e5, ConnectCount: 500, Invocations: 8e4, Duration: 1.2e7, ConsumedWriteCapacityUnits: 4.5e5, ConsumedReadCapacityUnits: 2e5 };
const FLOOD = Object.fromEntries(Object.entries(QUIET).map(([k, v]) => [k, v * 40]));

t("guard: about 100 poker evenings are left alone, and cost about a dollar", async () => {
  reserved = undefined;
  aws(QUIET);
  const r = await check(env, NOW);
  assert.ok(r.cost > 0.9 && r.cost < 1.5, String(r.cost));
  assert.equal(reserved, undefined);
  assert.equal(lam.commandCalls(PutFunctionConcurrencyCommand).length + lam.commandCalls(DeleteFunctionConcurrencyCommand).length + mails().length, 0);
  const asked = cw.commandCalls(GetMetricStatisticsCommand).map((c) => c.args[0].input);
  assert.equal(asked.length, 6);
  for (const a of asked) assert.equal(a.StartTime.toISOString(), "2026-12-01T00:00:00.000Z");
});
t("guard: off at the limit, with one email; on again in the new month", async () => {
  reserved = undefined;
  aws(FLOOD);
  assert.ok((await check(env, NOW)).off);
  assert.equal(reserved, 0);
  assert.equal(mails().length, 1);
  assert.match(mails()[0], /switched off/);
  await check(env, NOW);
  assert.equal(mails().length, 1, "said once");
  aws({});
  await check(env, new Date("2027-01-01T00:10:00Z"));
  assert.equal(reserved, undefined);
  assert.match(mails()[0], /back on/);
});
t("guard: a higher limit turns it on, and 0 keeps it off", async () => {
  reserved = 0;
  aws(FLOOD);
  await check({ ...env, MONTHLY_LIMIT_USD: "500" }, NOW);
  assert.equal(reserved, undefined);
  aws({});
  await check({ ...env, MONTHLY_LIMIT_USD: "0" }, NOW);
  assert.equal(reserved, 0);
});
t("guard: works without API Gateway's counts, or when the email fails", async () => {
  reserved = undefined;
  aws({ ...FLOOD, MessageCount: 0, ConnectCount: 0 });
  sns.on(PublishCommand).rejects(new Error("no"));
  await check(env, NOW);
  assert.equal(reserved, 0);
});
t("guard: a missing limit or missing figures is an error, never a silent pass", async () => {
  aws(QUIET);
  for (const bad of [undefined, "", "x", "-1"]) await assert.rejects(() => check({ ...env, MONTHLY_LIMIT_USD: bad }, NOW));
  cw.on(GetMetricStatisticsCommand).rejects(new Error("denied"));
  Object.assign(process.env, env);
  await assert.rejects(() => guard(), /denied/);
});

/* ----- The page, when the server is off ----- */
t("page: starting a table says the server can't be reached, once; with a seat it keeps trying quietly", async () => {
  const RemoteTable = require("../../../shared/table-remote.js");
  class Dead { constructor() { setImmediate(() => this.onclose()); } }
  const real = global.setTimeout;
  global.setTimeout = (f, ms, ...a) => real(f, Math.min(ms, 5), ...a);
  try {
    const run = async (seat) => {
      const errors = [];
      const table = RemoteTable.create({ url: "ws://x", game: "mancala", WebSocket: Dead, load: () => seat, onError: (e) => errors.push(e.code) });
      if (!seat) table.create({ name: "A" });
      await new Promise((r) => real(r, 150));
      table.close();
      return errors;
    };
    assert.deepEqual(await run(null), ["unreachable"]);
    assert.deepEqual(await run({ code: "ABCDEF", token: "x", seat: 0 }), []);
  } finally { global.setTimeout = real; }
});

// A connection that stays open and answers as the test says.
function openTable(seat) {
  const sockets = [], errors = [];
  class Line {
    constructor() { this.readyState = 1; this.sent = []; sockets.push(this); setImmediate(() => this.onopen()); }
    send(x) { this.sent.push(JSON.parse(x).op); }
    close() {}
  }
  const RemoteTable = require("../../../shared/table-remote.js");
  const table = RemoteTable.create({ url: "ws://x", game: "mancala", WebSocket: Line, load: () => seat, onError: (e) => errors.push(e) });
  return { table, sockets, errors, say: (m) => sockets.at(-1).onmessage({ data: JSON.stringify(m) }) };
}
const SEAT = () => ({ code: "ABCDEF", token: "x", seat: 0, name: "A" });
const GATEWAY = { message: "Internal server error", connectionId: "c", requestId: "r" };
const soon = () => new Promise((r) => setImmediate(() => setImmediate(r)));

t("page: a move the switched-off server never got is reported once, and the seat is kept", async () => {
  const { table, errors, say } = openTable(SEAT());
  await soon();
  say({ op: "pong" });
  say(GATEWAY);                              // about the page's own ping or tick: nothing to say
  assert.equal(errors.length, 0);
  table.act({ type: "play", at: 1 });
  say(GATEWAY);
  say(GATEWAY);
  assert.deepEqual(errors.map((e) => e.code), ["unavailable"]);
  assert.ok(table.hasSeat());
  table.act({ type: "play", at: 1 });        // trying again is reported again
  say(GATEWAY);
  assert.equal(errors.length, 2);
  table.close();
});
t("page: starting a table says so if the server is switched off", async () => {
  const { table, errors, say } = openTable(null);
  table.create({ name: "A" });
  await soon();
  say(GATEWAY);
  assert.deepEqual(errors.map((e) => e.code), ["unavailable"]);
  table.close();
});
t("page: told to slow down, it waits half a minute, then picks up its seat", async () => {
  const real = global.setTimeout, waits = [];
  global.setTimeout = (f, ms) => { waits.push({ f, ms }); return 0; };
  try {
    const { table, sockets, errors, say } = openTable(SEAT());
    await soon();
    say({ op: "error", code: "slow", message: "Too many messages" });
    sockets[0].onclose();
    assert.equal(errors[0].code, "slow");
    const wait = waits.at(-1);
    assert.ok(wait.ms > 25000 && wait.ms <= 30000, String(wait.ms));
    wait.f();
    await soon();
    assert.equal(sockets.length, 2);
    assert.deepEqual(sockets[1].sent, ["resume"]);
    table.close();
  } finally { global.setTimeout = real; }
});

(async () => {
  const log = console.log;
  for (const [name, fn] of tests) {
    console.log = () => {};
    try { await fn(); } catch (e) { console.log = log; console.log("  FAILED " + name); throw e; }
    console.log = log;
    console.log("  ok  " + name);
  }
  console.log(`${tests.length} limit and shutoff tests passed`);
})().catch((e) => { console.error(e); process.exit(1); });
