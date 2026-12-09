import { createServerFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { normalizeSettings, DEFAULT_SETTINGS } from "@/lib/eventSettings";
import { newId, rows, sortAwards, sortResults } from "@/lib/awards";

const STATE_KEY = "live";
const SETTINGS_KEY = "main";

function assertAdmin(context) {
  if (context.user?.role !== "admin") {
    setResponseStatus(403);
    throw Object.assign(new Error("Only event admins can do that"), { status: 403 });
  }
}

async function listAll(base44, entity, query = {}, limit = 1000) {
  const result = await base44.entities[entity].filter(query, { limit });
  return rows(result);
}

async function readSettings(base44) {
  const list = await listAll(base44, "EventSettings", { config_key: SETTINGS_KEY }, 5);
  return list[0] ? normalizeSettings({ ...DEFAULT_SETTINGS, ...list[0] }) : DEFAULT_SETTINGS;
}

async function readState(base44) {
  const list = await listAll(base44, "ShowState", { key: STATE_KEY }, 5);
  return list[0] || null;
}

async function ensureState(base44) {
  const found = await readState(base44);
  if (found) return found;
  return base44.entities.ShowState.create({
    key: STATE_KEY,
    voting_status: "waiting",
    snapshot_id: "",
  });
}

async function readAwards(base44) {
  return sortAwards(await listAll(base44, "Award", {}, 200));
}

async function readResults(base44) {
  return sortResults(await listAll(base44, "AwardResult", {}, 200));
}

/* ------------------------------------------------------------ public bundle */

/** Everything the projector and the admin preview need, in one round trip. */
export const getCeremonyBundle = createServerFn({ method: "GET" }).handler(async ({ context }) => {
  const base44 = context.getBase44().asServiceRole;
  const [settings, awards, templates, assets, results, state] = await Promise.all([
    readSettings(base44),
    readAwards(base44),
    listAll(base44, "StageTemplate", {}, 20),
    listAll(base44, "Asset", {}, 200),
    readResults(base44),
    readState(base44),
  ]);
  return {
    settings,
    awards: awards.filter((award) => award.enabled !== false),
    templates,
    assets,
    results,
    votingStatus: state?.voting_status || "waiting",
    snapshotId: state?.snapshot_id || "",
  };
});

/* ---------------------------------------------------------------- guest side */

export const getGuestContext = createServerFn({ method: "GET" })
  .validator(z.object({ browser_key: z.string().max(80) }))
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44().asServiceRole;
    const state = await readState(base44);
    const votingStatus = state?.voting_status || "waiting";

    let submitted = false;
    if (data.browser_key) {
      const mine = await listAll(
        base44,
        "Ballot",
        { browser_key: data.browser_key, status: "submitted" },
        5,
      );
      submitted = mine.length > 0;
    }

    let awards = [];
    if (votingStatus === "open") {
      awards = (await readAwards(base44))
        .filter((award) => award.enabled !== false)
        .map((award) => ({
          uid: award.uid,
          question: award.question,
          nominees: (award.nominees || []).map((n) => ({ id: n.id, name: n.name })),
        }));
    }

    return { votingStatus, submitted, awards };
  });

export const submitBallot = createServerFn({ method: "POST" })
  .validator(
    z.object({
      browser_key: z.string().min(6).max(80),
      picks: z
        .array(z.object({ award_id: z.string().max(80), nominee_id: z.string().max(80) }))
        .max(80),
    }),
  )
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44().asServiceRole;
    const state = await readState(base44);
    if ((state?.voting_status || "waiting") !== "open") {
      return { ok: false, reason: "closed" };
    }

    const existing = await listAll(
      base44,
      "Ballot",
      { browser_key: data.browser_key, status: "submitted" },
      5,
    );
    if (existing.length) return { ok: true, duplicate: true };

    const awards = (await readAwards(base44)).filter((award) => award.enabled !== false);
    const allowed = new Map(
      awards.map((award) => [
        award.uid,
        new Set((award.nominees || []).map((nominee) => nominee.id)),
      ]),
    );

    const seen = new Set();
    const picks = [];
    for (const pick of data.picks) {
      if (seen.has(pick.award_id)) continue;
      const nominees = allowed.get(pick.award_id);
      if (!nominees || !nominees.has(pick.nominee_id)) continue;
      seen.add(pick.award_id);
      picks.push({ award_id: pick.award_id, nominee_id: pick.nominee_id });
    }

    if (!picks.length) return { ok: false, reason: "empty" };

    await base44.entities.Ballot.create({
      browser_key: data.browser_key,
      status: "submitted",
      submitted_at: new Date().toISOString(),
      picks,
    });

    return { ok: true, count: picks.length };
  });

/* ---------------------------------------------------------------- host side */

export const getHostSummary = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44().asServiceRole;
    const [state, ballots, awards] = await Promise.all([
      readState(base44),
      listAll(base44, "Ballot", { status: "submitted" }, 2000),
      readAwards(base44),
    ]);
    return {
      votingStatus: state?.voting_status || "waiting",
      snapshotId: state?.snapshot_id || "",
      ballots: ballots.length,
      awards: awards.filter((award) => award.enabled !== false).length,
    };
  });

export const openVoting = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const state = await ensureState(base44);
    await base44.entities.ShowState.update(state.id, {
      key: STATE_KEY,
      voting_status: "open",
      snapshot_id: "",
      closed_at: "",
    });
    return { votingStatus: "open" };
  });

export const closeVoting = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;

    const [awards, ballots] = await Promise.all([
      readAwards(base44),
      listAll(base44, "Ballot", { status: "submitted" }, 2000),
    ]);

    const tally = new Map();
    for (const ballot of ballots) {
      for (const pick of ballot.picks || []) {
        if (!pick?.award_id || !pick?.nominee_id) continue;
        const key = `${pick.award_id}::${pick.nominee_id}`;
        tally.set(key, (tally.get(key) || 0) + 1);
      }
    }

    const snapshotId = newId();
    const enabled = awards.filter((award) => award.enabled !== false);
    const results = enabled.map((award, index) => {
      const nominees = (award.nominees || []).map((nominee) => ({
        id: nominee.id,
        name: nominee.name,
        votes: tally.get(`${award.uid}::${nominee.id}`) || 0,
      }));
      const total = nominees.reduce((sum, nominee) => sum + nominee.votes, 0);
      const max = nominees.reduce((best, nominee) => Math.max(best, nominee.votes), 0);
      const tie = total > 0 && nominees.filter((nominee) => nominee.votes === max).length > 1;
      return {
        snapshot_id: snapshotId,
        award_id: award.uid,
        order: index,
        question: award.question,
        results_title: award.results_title || award.question,
        is_bonus: !!award.is_bonus,
        total_votes: total,
        tie,
        nominees: nominees.map((nominee) => ({
          ...nominee,
          percent: total ? Math.round((nominee.votes / total) * 100) : 0,
        })),
      };
    });

    await base44.entities.AwardResult.deleteMany({ snapshot_id: { $exists: true } });
    if (results.length) await base44.entities.AwardResult.bulkCreate(results);

    const state = await ensureState(base44);
    await base44.entities.ShowState.update(state.id, {
      key: STATE_KEY,
      voting_status: "closed",
      snapshot_id: snapshotId,
      closed_at: new Date().toISOString(),
    });

    return { votingStatus: "closed", snapshotId, results: results.length, ballots: ballots.length };
  });

/* ------------------------------------------------------------------ lineup */

const nomineeSchema = z.object({ id: z.string().max(80), name: z.string().max(120) });

const awardSchema = z.object({
  uid: z.string().max(80),
  question: z.string().max(300),
  results_title: z.string().max(120),
  enabled: z.boolean(),
  is_bonus: z.boolean(),
  reveal_asset_id: z.string().max(80),
  nominees: z.array(nomineeSchema).max(40),
});

export const getLineup = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44().asServiceRole;
    return { awards: await readAwards(base44) };
  });

export const saveAwards = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ awards: z.array(awardSchema).max(80) }))
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const existing = await listAll(base44, "Award", {}, 200);
    const byUid = new Map(existing.map((record) => [record.uid, record]));

    const keep = new Set();
    const jobs = data.awards.map((award, index) => {
      keep.add(award.uid);
      const payload = {
        uid: award.uid,
        order: index,
        question: award.question,
        results_title: award.results_title,
        enabled: award.enabled,
        is_bonus: award.is_bonus,
        reveal_asset_id: award.reveal_asset_id,
        nominees: award.nominees,
      };
      const found = byUid.get(award.uid);
      return found
        ? base44.entities.Award.update(found.id, payload)
        : base44.entities.Award.create(payload);
    });

    const saved = await Promise.all(jobs);
    const removed = existing.filter((record) => !keep.has(record.uid));
    await Promise.all(removed.map((record) => base44.entities.Award.delete(record.id)));

    return { awards: sortAwards(saved) };
  });

/* ------------------------------------------------------- studio: templates */

const templateSchema = z.object({
  key: z.enum(["question", "reveal", "results"]),
  font_family: z.string().max(60),
  art_asset_id: z.string().max(80),
  art_x: z.number(),
  art_y: z.number(),
  art_w: z.number(),
  text_x: z.number(),
  text_y: z.number(),
  text_w: z.number(),
  text_size: z.number(),
  sub_size: z.number(),
  support_size: z.number(),
  line_gap: z.number(),
  panel_opacity: z.number(),
  panel_pad: z.number(),
  text_align: z.enum(["left", "center", "right"]),
  text_color: z.string().max(24),
  stocking_empty_id: z.string().max(80),
  stocking_full_id: z.string().max(80),
  stocking_x: z.number(),
  stocking_y: z.number(),
  stocking_w: z.number(),
  stocking_h: z.number(),
});

export const getStudio = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44().asServiceRole;
    const [templates, assets] = await Promise.all([
      listAll(base44, "StageTemplate", {}, 20),
      listAll(base44, "Asset", {}, 200),
    ]);
    return { templates, assets };
  });

export const saveTemplate = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ template: templateSchema }))
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const existing = await listAll(base44, "StageTemplate", { key: data.template.key }, 5);
    const saved = existing[0]
      ? await base44.entities.StageTemplate.update(existing[0].id, data.template)
      : await base44.entities.StageTemplate.create(data.template);
    return { template: saved };
  });

export const createAsset = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      name: z.string().max(120),
      kind: z.enum(["image", "video", "audio"]),
      url: z.string().max(1200),
    }),
  )
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    const asset = await base44.entities.Asset.create(data);
    return { asset };
  });

export const deleteAsset = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().max(80) }))
  .handler(async ({ data, context }) => {
    assertAdmin(context);
    const base44 = context.getBase44().asServiceRole;
    await base44.entities.Asset.delete(data.id);
    return { ok: true };
  });