/* The Lambda function behind the API Gateway WebSocket API: $connect, $disconnect
   and $default (every message). The game itself is in server.js and game.js. */
"use strict";
const { ApiGatewayManagementApiClient, PostToConnectionCommand, DeleteConnectionCommand } = require("@aws-sdk/client-apigatewaymanagementapi");
const { createServer } = require("./server.js");
const { dynamoStore } = require("./dynamo-store.js");
const { createLimits, addressKey } = require("./limits.js");

const store = dynamoStore({ table: process.env.TABLE_NAME });
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
const clients = new Map();
const limits = createLimits();

function managementClient(ctx) {
  const endpoint = `https://${ctx.domainName}/${ctx.stage}`;
  if (!clients.has(endpoint)) clients.set(endpoint, new ApiGatewayManagementApiClient({ endpoint }));
  return clients.get(endpoint);
}

exports.handler = async (event) => {
  const ctx = event.requestContext;
  const api = managementClient(ctx);
  const address = addressKey(ctx.identity && ctx.identity.sourceIp);
  const server = createServer({
    store,
    mayCreate: () => limits.take("create", address),
    log: (...a) => console.log(...a),
    send: async (connId, msg) => {
      try {
        await api.send(new PostToConnectionCommand({ ConnectionId: connId, Data: Buffer.from(JSON.stringify(msg)) }));
      } catch (e) {
        if (e.name === "GoneException" || (e.$metadata && e.$metadata.httpStatusCode === 410)) e.gone = true;
        throw e;
      }
    },
  });

  switch (ctx.routeKey) {
    case "$connect": {
      // Browsers say which page opened the connection; only the game's own pages may.
      const headers = event.headers || {};
      const origin = headers.Origin || headers.origin || "";
      if (ALLOWED_ORIGINS.length && !ALLOWED_ORIGINS.includes(origin)) {
        console.log("refused origin", origin);
        return { statusCode: 403 };
      }
      if (!limits.take("connect", address)) {
        console.log("too many connections from one address");
        return { statusCode: 429 };
      }
      return { statusCode: 200 };
    }
    case "$disconnect":
      await server.disconnect(ctx.connectionId);
      return { statusCode: 200 };
    default:
      // Far more messages than a person playing could send: hang up. (A game's own page
      // waits half a minute, connects again by itself and picks up its seat.)
      if (!limits.take("connection", ctx.connectionId) || !limits.take("address", address)) {
        console.log("too many messages", ctx.connectionId);
        await server.slowDown(ctx.connectionId);
        await api.send(new DeleteConnectionCommand({ ConnectionId: ctx.connectionId })).catch(() => {});
        return { statusCode: 429 };
      }
      await server.message(ctx.connectionId, event.body || "");
      return { statusCode: 200 };
  }
};
