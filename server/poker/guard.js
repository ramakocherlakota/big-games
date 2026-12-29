/* The spending shutoff: a second, tiny Lambda function that runs every 15 minutes.

   It works out what the game server has cost since the first of the month (UTC), from
   AWS's usage counts, and at MONTHLY_LIMIT_USD turns the server off: it sets the server
   function's "reserved concurrency" to 0, so that nothing runs and nobody can connect. When
   the estimate is under the limit again (a new month, or a higher limit) it turns it back on.
   Playing against the computer never needs the server, so that goes on working.

   Why not AWS Budgets? Its figures are up to a day old. These are minutes old.

   The estimate leans high: list prices, no free allowances, every connection counted as the
   two hours API Gateway allows at most, and a margin for what isn't counted here (data sent,
   logs). A limit of 0 keeps the server off. */
"use strict";
const { CloudWatchClient, GetMetricStatisticsCommand } = require("@aws-sdk/client-cloudwatch");
const { LambdaClient, GetFunctionConcurrencyCommand, PutFunctionConcurrencyCommand, DeleteFunctionConcurrencyCommand } = require("@aws-sdk/client-lambda");
const { SNSClient, PublishCommand } = require("@aws-sdk/client-sns");

// US dollars, us-east-1, December 2026.
const PRICE = {
  message: 1.0e-6,            // API Gateway WebSocket message, in or out
  connectionMinute: 0.25e-6,
  invocation: 0.2e-6,         // Lambda, arm64
  gbSecond: 1.33334e-5,
  write: 0.625e-6,            // DynamoDB on-demand
  read: 0.125e-6,
};
const MINUTES_PER_CONNECTION = 120;
const MARGIN = 1.25;

function estimate(u, memoryGB) {
  // Every message in brings at least two out, so this holds even if API Gateway's count is missing.
  const messages = Math.max(u.messages, u.invocations * 3);
  return MARGIN * (
    messages * PRICE.message
    + u.connections * MINUTES_PER_CONNECTION * PRICE.connectionMinute
    + u.invocations * PRICE.invocation
    + (u.durationMs / 1000) * memoryGB * PRICE.gbSecond
    + u.writes * PRICE.write
    + u.reads * PRICE.read);
}

const cloudwatch = new CloudWatchClient({});
const lambda = new LambdaClient({});
const sns = new SNSClient({});

async function monthToDate(env, now) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const total = async (Namespace, MetricName, dimensions) => {
    const r = await cloudwatch.send(new GetMetricStatisticsCommand({
      Namespace, MetricName, StartTime: start, EndTime: now, Period: 86400, Statistics: ["Sum"],
      Dimensions: Object.entries(dimensions).map(([Name, Value]) => ({ Name, Value })),
    }));
    return (r.Datapoints || []).reduce((s, d) => s + (d.Sum || 0), 0);
  };
  const fn = { FunctionName: env.SERVER_FUNCTION }, api = { ApiId: env.API_ID }, table = { TableName: env.TABLE_NAME };
  const [messages, connections, invocations, durationMs, writes, reads] = await Promise.all([
    total("AWS/ApiGateway", "MessageCount", api),
    total("AWS/ApiGateway", "ConnectCount", api),
    total("AWS/Lambda", "Invocations", fn),
    total("AWS/Lambda", "Duration", fn),
    total("AWS/DynamoDB", "ConsumedWriteCapacityUnits", table),
    total("AWS/DynamoDB", "ConsumedReadCapacityUnits", table),
  ]);
  return { messages, connections, invocations, durationMs, writes, reads };
}

async function tell(env, Subject, Message) {
  if (!env.ALERT_TOPIC) return;
  try {
    await sns.send(new PublishCommand({ TopicArn: env.ALERT_TOPIC, Subject, Message }));
  } catch (e) { console.log("couldn't send the email", e && e.message); }    // the switch matters more
}

async function check(env, now) {
  const limit = Number(env.MONTHLY_LIMIT_USD);
  if (!env.MONTHLY_LIMIT_USD || !(limit >= 0)) throw new Error("MONTHLY_LIMIT_USD isn't a number: " + env.MONTHLY_LIMIT_USD);
  const FunctionName = env.SERVER_FUNCTION;
  const usage = await monthToDate(env, now);
  const cost = estimate(usage, Number(env.SERVER_MEMORY_MB) / 1024);
  const reserved = (await lambda.send(new GetFunctionConcurrencyCommand({ FunctionName }))).ReservedConcurrentExecutions;
  const isOff = reserved === 0, shouldBeOff = cost >= limit;
  console.log(JSON.stringify({ cost: Number(cost.toFixed(4)), limit, isOff, shouldBeOff, ...usage }));
  const about = `about $${cost.toFixed(2)} so far this month; the limit is $${limit}`;
  if (shouldBeOff && !isOff) {
    await lambda.send(new PutFunctionConcurrencyCommand({ FunctionName, ReservedConcurrentExecutions: 0 }));
    await tell(env, "EZ Eyes Games: playing with friends is switched off",
      `The game server has reached its monthly spending limit (${about}), so it has been switched off.\n\n`
      + "Games against the computer still work. Playing with friends comes back by itself on the first of next month. "
      + "To bring it back sooner, raise the limit: set the repository variable MONTHLY_LIMIT_USD on GitHub, then run the \"Deploy poker server\" workflow.");
  } else if (!shouldBeOff && isOff) {
    await lambda.send(new DeleteFunctionConcurrencyCommand({ FunctionName }));
    await tell(env, "EZ Eyes Games: playing with friends is back on", `The game server is switched on again (${about}).`);
  }
  return { cost, off: shouldBeOff };
}

exports.handler = async () => {
  const now = new Date();
  try {
    return await check(process.env, now);
  } catch (e) {
    // A shutoff that has quietly stopped working is worse than none: say so, once a day.
    if (now.getUTCHours() === 15 && now.getUTCMinutes() < 15) {
      await tell(process.env, "EZ Eyes Games: the spending shutoff isn't working", `It couldn't check the game server's costs: ${e && e.message}`);
    }
    throw e;
  }
};
exports.estimate = estimate;
exports.check = check;
