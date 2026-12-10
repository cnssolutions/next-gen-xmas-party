import { Actor, ActorError } from "base44:runtime/actors";
import { blankMetrics, checkpoint, readReport, restore, retryTime } from "./db.js";
import { configure, initialize, loadMedia } from "./bootstrap.js";
import { acceptVote, deferVotes, flushBallots, joinGuest, voteReply } from "./ledger.js";
import { guestView, hostView, showView, diagnostics } from "./views.js";
import { hostCommand, projectState, removeGuest, resumeClose } from "./close.js";
import { gateControl, testControl } from "./test-control.js";
import { toPublicState } from "./state.js";

// One durable room per EVENT, not one per server instance. RPC-only, service callers.
export default class CeremonyRoom extends Actor {
  static callable = ["dispatch"];
  static locationHint() { return "enam"; }
  meta = null;
  people = {};
  ballots = {};
  metrics = blankMetrics();
  chain = Promise.resolve();
  flushTask = null;
  async handleStart() {
    await restore(this);
    // Only actor storage is read on wake. Never re-query entities to warm a cache.
    if (this.meta?.closing) await this.schedule("close", Math.max(Date.now()+100, this.meta.closing.retryAt || 0));
    if (this.meta?.initialized && this.meta.ballotKeys.some(key => this.ballots[key]?.version > this.ballots[key]?.savedVersion)) await this.schedule("votes", Math.max(Date.now()+100, this.meta.voteRetryAt || 0));
    if (this.meta?.projectionPending && !this.meta?.closing) await this.schedule("projection", Date.now()+1000);
  }
  handleConnect(conn) { conn.reject(4003, "Use the ceremony's validated operations"); }
  handleMessage() {}
  handleClose() {}
  handleTick() {}
  exclusive(work) {
    const task = this.chain.then(work, work);
    this.chain = task.catch(() => {});
    return task;
  }
  async flush() {
    if (this.flushTask) return this.flushTask;
    this.flushTask = (async () => {
      // Awaited batching window, never a fire-and-forget timer. Pending input is
      // already durable, with a scheduled wake as the independent recovery path.
      await new Promise(resolve => setTimeout(resolve, 350));
      return this.exclusive(() => flushBallots(this));
    })();
    try { return await this.flushTask; }
    finally { this.flushTask = null; }
  }
  async submit(data) {
    const started = Date.now();
    const accepted = await this.exclusive(() => acceptVote(this, data));
    if (!accepted.ok) return accepted;
    try {
      for (let i = 0; i < 3; i++) {
        const saved = await this.exclusive(() => this.meta.runId === accepted.runId && this.ballots[accepted.key]?.savedVersion >= accepted.version);
        if (saved) break;
        await this.flush();
      }
      return await this.exclusive(() => voteReply(this, accepted, started));
    } catch (error) { return this.exclusive(() => deferVotes(this, error)); }
  }
  async dispatch(args, { identity }) {
    // An actor id is not an authorization boundary. Public guest methods are
    // exposed ONLY through bounded server functions; admin methods check roles there.
    if (identity?.type !== "service") throw new ActorError(403, "Server-only event coordinator");
    if (!args || !["live", "sim"].includes(args.namespace) || typeof args.op !== "string") throw new ActorError(400, "Invalid event operation");
    const key = args.data?.browser_key;
    if (key !== undefined && (typeof key !== "string" || key.length > 80 || ["__proto__", "prototype", "constructor"].includes(key))) throw new ActorError(400, "Invalid guest key");
    try {
      await this.exclusive(() => initialize(this, args.namespace));
      if (args.op === "submitBallot") return await this.submit(args.data || {});
      return await this.exclusive(() => this.operate(args.op, args.data || {}));
    } catch (error) {
      return { ok: false, recoverable: true, reason: "coordinator", status: Number(error?.status) || 500, retryAt: retryTime(error), message: String(error?.message || "Event operation interrupted").slice(0,240) };
    }
  }
  async operate(op, data) {
    switch (op) {
      case "getGuestContext": {
        this.metrics.polls += 1;
        const person = this.people[data.browser_key];
        if (person) person.last_seen = new Date().toISOString();
        await checkpoint(this);
        return guestView(this, data.browser_key);
      }
      case "presenceBeat": {
        const person = this.people[data.browser_key];
        if (person) { person.last_seen = new Date().toISOString(); await checkpoint(this); }
        return { ok: true };
      }
      case "joinEvent": return joinGuest(this, data);
      case "renameGuest": return joinGuest(this, data, true);
      case "leave": return removeGuest(this, data.browser_key);
      case "reportGuestIssue": this.metrics.connFail += 1; await checkpoint(this); return { ok: true };
      case "getShowState": return showView(this);
      case "getHostSummary": return hostView(this);
      case "getDiagnostics": return diagnostics(this);
      case "getEventSettings": return { settings: this.meta.config.settings, hasSaved: !!this.meta.config.settings.id };
      case "getCeremonyBundle":
        await loadMedia(this);
        return { settings: this.meta.config.settings, awards: this.meta.config.awards, templates: this.meta.config.templates, assets: this.meta.config.assets, videos: this.meta.config.videos, results: Object.values(this.meta.results).sort((a,b) => a.order-b.order), state: toPublicState(this.meta.state) };
      case "hostAction": return hostCommand(this, data);
      case "testControl": return testControl(this, data);
      case "configuration": return configure(this, data);
      case "getTestLink": case "checkTestLink": case "createTestLink": case "setSimEnabled": case "startTestEvent": case "resetTestEvent": return gateControl(this, op, data);
      case "readReport": return readReport(this);
      default: throw new Error("Unknown event operation");
    }
  }
  async handleWake(key) {
    if (!this.meta?.initialized) return;
    await this.exclusive(async () => {
      try {
        if (key === "votes") await flushBallots(this);
        if (key === "close") await resumeClose(this);
        if (key === "projection") await projectState(this, "projectionRecovery");
      } catch (error) {
        if (key === "votes") await deferVotes(this, error);
        else await this.schedule(key, retryTime(error));
      }
    });
  }
}