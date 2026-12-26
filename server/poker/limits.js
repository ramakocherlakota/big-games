/* Limits for each visitor, so that one misbehaving program can't use up everyone's
   share of the server (or run up the bill; guard.js is the backstop for that).

   Each is a bucket that holds "burst" and refills at "perSecond". They're generous, because
   a whole care home may share one internet address: a person playing sends a message every
   ten seconds or so, and an address is allowed five a second.

   Kept in the function's memory, which costs nothing. AWS may run several copies of the
   function at once, each counting for itself, so these are approximate. */
"use strict";

const LIMITS = {
  connect: { burst: 40, perSecond: 0.5 },          // new connections from an address
  address: { burst: 150, perSecond: 5 },           // messages from an address
  connection: { burst: 40, perSecond: 2 },         // messages on one connection
  create: { burst: 30, perSecond: 1 / 60 },        // tables started from an address
};
const MAX_BUCKETS = 5000;

// IPv6 visitors have a whole /64 to themselves, so count that as one address.
function addressKey(ip) {
  if (!ip || !ip.includes(":") || ip.includes(".")) return ip || "";
  const [head, tail] = ip.toLowerCase().split("::");
  const a = head ? head.split(":") : [], b = tail ? tail.split(":") : [];
  const all = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  return all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":");
}

function createLimits({ now = () => Date.now() } = {}) {
  const buckets = new Map();
  function level(b, t) {
    const { burst, perSecond } = LIMITS[b.kind];
    return Math.min(burst, b.left + ((t - b.at) / 1000) * perSecond);
  }
  // Forget buckets that have filled up again; if that isn't enough, the oldest.
  function prune(t) {
    for (const [k, b] of buckets) if (level(b, t) >= LIMITS[b.kind].burst) buckets.delete(k);
    for (const k of buckets.keys()) {
      if (buckets.size < MAX_BUCKETS) break;
      buckets.delete(k);
    }
  }
  return {
    // Is one more allowed? (kind: a name in LIMITS; who: an address or connection)
    take(kind, who) {
      if (!who) return true;
      const t = now(), key = kind + " " + who;
      let b = buckets.get(key);
      if (!b) {
        if (buckets.size >= MAX_BUCKETS) prune(t);
        b = { kind, left: LIMITS[kind].burst, at: t };
        buckets.set(key, b);
      }
      b.left = level(b, t);
      b.at = t;
      if (b.left < 1) return false;
      b.left -= 1;
      return true;
    },
    get size() { return buckets.size; },
  };
}

module.exports = { createLimits, addressKey, LIMITS, MAX_BUCKETS };
