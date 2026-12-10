/**
 * One silent second try for a request that never landed. A cold start, a busy
 * minute or a dropped phone signal should never cost the room a vote or stop the
 * show.
 *
 * A busy server (429) and a dropped connection both get another go after a short
 * wait; a real refusal (401/403) does not, because trying again cannot fix it.
 */
export async function withRetry(call, attempts = 3, delay = 500) {
  let last;
  for (let index = 0; index < attempts; index += 1) {
    try {
      return await call();
    } catch (error) {
      last = error;
      const status = Number(error?.status);
      if (index === attempts - 1 || status === 401 || status === 403) break;
      const wait = status === 429 ? Math.max(1000, (error?.retryAt || Date.now() + 65000) - Date.now()) : delay * (index + 1);
      await new Promise((resolve) => {
        setTimeout(resolve, wait);
      });
    }
  }
  throw last;
}

/**
 * A join is the one call worth waiting out. When a room fills at once the app can
 * hit its own per-minute write allowance; the phone waits and lands a moment
 * later instead of showing an error to a guest who is standing at the door.
 */
export async function withJoinRetry(call, attempts = 5) {
  let last;
  for (let index = 0; index < attempts; index += 1) {
    try {
      return await call();
    } catch (error) {
      last = error;
      const status = Number(error?.status);
      if (index === attempts - 1 || status === 401 || status === 403) break;
      const wait = status === 429 ? Math.max(1000, (error?.retryAt || Date.now() + 65000) - Date.now()) : 900 * (index + 1);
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