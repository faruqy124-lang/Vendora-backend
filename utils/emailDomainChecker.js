const dns = require("dns").promises;
const { domainToASCII } = require("url");

const TIMEOUT_MS = 3000;
const CACHE_MS = 60 * 60 * 1000;
const cache = new Map();

const DISPOSABLE_DOMAINS = new Set([
  "10minutemail.com",
  "10minutemail.net",
  "20minutemail.com",
  "dispostable.com",
  "emailondeck.com",
  "fakeinbox.com",
  "getnada.com",
  "grr.la",
  "guerrillamail.com",
  "guerrillamail.net",
  "guerrillamail.org",
  "maildrop.cc",
  "mailinator.com",
  "mailinator.net",
  "mintemail.com",
  "sharklasers.com",
  "spam4.me",
  "temp-mail.io",
  "temp-mail.org",
  "tempmail.com",
  "tempmail.net",
  "throwawaymail.com",
  "trashmail.com",
  "trashmail.me",
  "yopmail.com",
  "yopmail.fr",
]);

const withTimeout = (promise) => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(Object.assign(new Error("DNS timeout"), { code: "ETIMEOUT" })),
        TIMEOUT_MS,
      );
    }),
  ]).finally(() => clearTimeout(timer));
};

const resolveMxWithRetry = async (domain) => {
  try {
    return await withTimeout(dns.resolveMx(domain));
  } catch (error) {
    if (error.code === "ENOTFOUND" || error.code === "ENODATA") throw error;
    return withTimeout(dns.resolveMx(domain));
  }
};

// Accepts normal dot-atom email addresses and converts international domains
// to ASCII before DNS lookup. Mailbox ownership is not verified here.
const parseEmail = (email) => {
  const value = String(email ?? "").trim().toLowerCase();
  if (!value || value.length > 254) return null;

  const at = value.indexOf("@");
  if (at <= 0 || at !== value.lastIndexOf("@")) return null;
  const local = value.slice(0, at);
  const rawDomain = value.slice(at + 1);

  if (
    local.length > 64 ||
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..") ||
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(local)
  ) return null;

  const domain = domainToASCII(rawDomain).toLowerCase();
  if (!domain || domain.length > 253 || !domain.includes(".")) return null;
  if (domain.split(".").some((label) =>
    label.length < 1 ||
    label.length > 63 ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label)
  )) return null;

  return { value, domain };
};

const isDisposableDomain = (domain) =>
  [...DISPOSABLE_DOMAINS].some(
    (blocked) => domain === blocked || domain.endsWith(`.${blocked}`),
  );

const isNoRecordError = (error) =>
  error?.code === "ENOTFOUND" || error?.code === "ENODATA";

const hasAddress = async (domain) => {
  let transientError = null;
  for (const lookup of [dns.resolve4, dns.resolve6]) {
    try {
      const addresses = await withTimeout(lookup(domain));
      if (addresses?.length) return true;
    } catch (error) {
      if (!isNoRecordError(error)) transientError = error;
    }
  }
  if (transientError) throw transientError;
  return false;
};

const checkEmailDomain = async (email) => {
  const parsed = parseEmail(email);
  if (!parsed) return { valid: false, reason: "invalid-format" };

  const { domain } = parsed;
  if (isDisposableDomain(domain)) return { valid: false, reason: "disposable" };

  const hit = cache.get(domain);
  if (hit && hit.expires > Date.now()) return { valid: hit.valid, reason: hit.reason };
  if (hit) cache.delete(domain);

  let valid;
  try {
    const mx = await resolveMxWithRetry(domain);
    // Null MX explicitly means that the domain does not accept email.
    valid = mx.some((record) => record.exchange && record.exchange !== ".");
    if (!mx.length) valid = await hasAddress(domain);
  } catch (error) {
    if (error.code === "ENODATA") {
      try {
        // SMTP permits an implicit-MX fallback to a domain's A/AAAA records.
        valid = await hasAddress(domain);
      } catch {
        return { valid: false, unknown: true };
      }
    } else if (error.code === "ENOTFOUND") {
      valid = false;
    } else {
      // A retryable DNS failure is not a positive verification; don't cache it.
      return { valid: false, unknown: true };
    }
  }

  const result = {
    valid: Boolean(valid),
    reason: valid ? "accepted" : "domain-cannot-receive-email",
  };
  cache.set(domain, { ...result, expires: Date.now() + CACHE_MS });
  return result;
};

const validateSignupEmail = async (email) => {
  const parsed = parseEmail(email);
  if (!parsed) {
    return { ok: false, message: "Please enter a valid email address." };
  }
  if (isDisposableDomain(parsed.domain)) {
    return {
      ok: false,
      message: "Disposable email addresses are not accepted. Please use a regular email address.",
    };
  }

  const domainResult = await checkEmailDomain(email);
  if (domainResult.unknown) {
    return {
      ok: false,
      status: 503,
      message: "We couldn't verify your email right now. Please try again in a moment.",
    };
  }
  if (!domainResult.valid) {
    return {
      ok: false,
      message: "This email address doesn't look real. Please use a valid email.",
    };
  }
  return { ok: true, email: parsed.value };
};

module.exports = { checkEmailDomain, validateSignupEmail };
