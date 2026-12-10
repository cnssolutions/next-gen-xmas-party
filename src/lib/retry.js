/**
 * One silent second try for a request that never landed. A cold start or a
 * dropped phone signal should never cost the room a vote or stop the show.
 *
 * A refusal is never retried: when the server says the caller is over its
 * per-minute allowance (429) or not allowed (401/403), trying again immediately
 * only makes the wait longer, so the caller gets the error and backs off.
 */
export async function withRetry(call, attempts = 2, delay = 450) {
  let last;
  for (let index = 0; index < attempts; index += 1) {
    try {
      return await call();
    } catch (error) {
      last = error;
      const refused = [401, 403, 429].includes(Number(error?.status));
      if (refused || index === attempts - 1) break;
      await new Promise((resolve) => {
        window.setTimeout(resolve, delay);
      });
    }
  }
  throw last;
}