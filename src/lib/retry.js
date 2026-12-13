/**
 * One silent second try for a request that never landed. A cold start, a busy
 * minute or a dropped phone signal should never cost the room a vote or stop the
 * show.
 *
 * A busy server (429) and a dropped connection both get another go after a short
 * wait; a real refusal (401/403) does not, because trying again cannot fix it.
 */

/**
 * A wait no two phones share. Without it a room that was refused together retries
 * together, and the retry is itself another burst.
 */
function jitter(ms, spread = 0.35) {
  const safe = Math.max(0, Number(ms) || 0);
  return Math.round(safe * (1 - spread + Math.random() * spread * 2));
}

/**
 * How long to wait before the next try. A server that says when its window resets
 * is believed; otherwise the wait backs off a step at a time, so a room that was
 * refused all at once does not come back all at once.
 */
function waitFor(error, attempt, base) {
  const status = Number(error?.status);
  const until = Number(error?.retryAt) || 0;
  if (status === 429 && until > Date.now()) return jitter(Math.min(until - Date.now(), 30000));
  const step = Math.min(attempt + 1, 6);
  return jitter((status === 429 ? Math.max(base, 2000) : base) * step);
}

export async function withRetry(call, attempts = 3, delay = 500) {
  let last;
  for (let index = 0; index < attempts; index += 1) {
    try {
      return await call();
    } catch (error) {
      last = error;
      const status = Number(error?.status);
      if (index === attempts - 1 || status === 401 || status === 403) break;
      const wait = waitFor(error, index, delay);
      await new Promise((resolve) => {
        setTimeout(resolve, wait);
      });
    }
  }
  throw last;
}

/**
 * A retry bounded by the clock rather than by a count.
 *
 * A busy platform window can outlast three quick tries, and a host tap or a vote
 * must not be lost because of it — but neither may the caller wait forever. The
 * loop keeps the exact same request (same command id, same expected stage, same
 * picks) on every attempt, always waits the time the server itself asked for, and
 * stops early when the caller says the moment has passed. A refusal about who the
 * caller is (401/403) is never retried, because trying again cannot fix it.
 */
export async function retryWithin(call, { budgetMs = 20000, base = 700, shouldStop } = {}) {
  const deadline = Date.now() + Math.max(2000, Number(budgetMs) || 20000);
  let last;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await call();
    } catch (error) {
      last = error;
      const status = Number(error?.status);
      if (status === 401 || status === 403) throw error;
      if (shouldStop?.()) throw error;
      const wait = waitFor(error, attempt, base);
      // Never sleep past the budget: the failure is more useful now than later.
      if (Date.now() + wait > deadline) throw error;
      await new Promise((resolve) => {
        setTimeout(resolve, wait);
      });
      if (shouldStop?.()) throw error;
    }
  }
  // Unreachable, but keeps the intent obvious to a reader.
  throw last;
}

/**
 * A join is retried until the room itself confirms it.
 *
 * The guest never presses Join twice: a busy write window, a coordinator deferral
 * or a dropped signal only lengthens the wait. The caller carries the browser key
 * and the name, so every attempt is the same guest, and the server's own retry
 * time is honoured whenever it sends one.
 */
export async function joinUntilConfirmed(call, { isCancelled } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await call();
    } catch (error) {
      const status = Number(error?.status);
      // Trying again cannot fix a refusal about who this browser is.
      if (status === 401 || status === 403) throw error;
      if (isCancelled?.()) throw Object.assign(new Error("join cancelled"), { status: 499 });
      const wait = waitFor(error, attempt, 900);
      await new Promise((resolve) => {
        setTimeout(resolve, wait);
      });
      if (isCancelled?.()) throw Object.assign(new Error("join cancelled"), { status: 499 });
    }
  }
}

/** Kept for callers that want a bounded join attempt. */
export async function withJoinRetry(call, attempts = 5) {
  let last;
  for (let index = 0; index < attempts; index += 1) {
    try {
      return await call();
    } catch (error) {
      last = error;
      const status = Number(error?.status);
      if (index === attempts - 1 || status === 401 || status === 403) break;
      const wait = waitFor(error, index, 900);
      await new Promise((resolve) => {
        setTimeout(resolve, wait);
      });
    }
  }
  throw last;
}

/** A readable reason for a tap that failed, without jargon. */
export function failureText(error, what = "That tap") {
  const status = Number(error?.status);
  if (status === 429) return "The server is busy for a second. Tap again.";
  if (status === 401 || status === 403) return "This browser is not signed in as an event admin.";
  if (status >= 500) return "The server had a hiccup. Tap again.";
  return `${what} did not reach the server. Tap again.`;
}