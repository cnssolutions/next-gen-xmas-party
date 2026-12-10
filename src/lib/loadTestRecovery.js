const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
// The same idempotent operation resumes after its server-provided retry window.
// No tight 429 retry loop, and no new run is started to hide an interrupted close.
export async function completeTestAction(call, data, { stopped = () => false, onWait = () => {} } = {}) {
  const deadline = Date.now() + 10 * 60 * 1000;
  while (!stopped() && Date.now() < deadline) {
    let value;
    try { value = await call({ data }); }
    catch (error) {
      const status = Number(error?.status || error?.response?.status);
      if (status === 401 || status === 403) throw error;
      const retryAt = error?.retryAt || Date.now() + (status === 429 ? 65000 : 3000);
      onWait(retryAt);
      while (!stopped() && Date.now() < retryAt) await sleep(Math.min(1000, retryAt - Date.now()));
      continue;
    }
    if (!value?.pending && !value?.recoverable) return value;
    const retryAt = Math.max(Date.now() + 1000, Number(value.retryAt) || 0);
    onWait(retryAt);
    while (!stopped() && Date.now() < retryAt) await sleep(Math.min(1000, retryAt - Date.now()));
  }
  if (stopped()) return { ok: false, reason: "cancelled" };
  throw new Error("The operation remains recoverable, but did not finish within ten minutes. Its durable state has been retained.");
}