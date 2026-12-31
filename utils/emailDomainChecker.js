const dns = require("dns").promises;

const TIMEOUT_MS = 3000;
const CACHE_MS = 60 * 60 * 1000; // remember each domain for 1 hour
const cache = new Map(); // domain -> { valid, expires }

const withTimeout = (promise) =>
  Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(
        () => reject(Object.assign(new Error("DNS timeout"), { code: "ETIMEOUT" })),
        TIMEOUT_MS,
      ),
    ),
  ]);

// Does this domain have an address record? (Mail can still be delivered to a bare A/AAAA record.)
const hasAddress = async (domain) => {
  for (const lookup of [dns.resolve4, dns.resolve6]) {
    try {
      const addrs = await withTimeout(lookup(domain));
      if (addrs && addrs.length > 0) return true;
    } catch {
      // try the next record type
    }
  }
  return false;
};

// Returns { valid: boolean }
// valid:false -> the domain definitely can't receive email
// valid:true  -> it can, OR we couldn't tell (we never block a real user over a DNS hiccup)
const checkEmailDomain = async (email) => {
  const domain = String(email).split("@")[1]?.toLowerCase();
  if (!domain) return { valid: false };

  const hit = cache.get(domain);
  if (hit && hit.expires > Date.now()) return { valid: hit.valid };

  let valid;
  try {
    const mx = await withTimeout(dns.resolveMx(domain));
    // "Null MX" (a lone "." record) means the domain says it accepts NO mail
    const acceptsMail = mx.some((r) => r.exchange && r.exchange !== ".");
    valid = acceptsMail;
  } catch (err) {
    if (err.code === "ENOTFOUND" || err.code === "ENODATA") {
      // Domain doesn't exist, or has no MX records: fall back to an A/AAAA record
      valid = await hasAddress(domain);
    } else {
      // Timeout, SERVFAIL, no network: don't block, and don't cache
      return { valid: true };
    }
  }

  cache.set(domain, { valid, expires: Date.now() + CACHE_MS });
  return { valid };
};

module.exports = { checkEmailDomain };