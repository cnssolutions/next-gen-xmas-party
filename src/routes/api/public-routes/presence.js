import { createFileRoute } from "@tanstack/react-router";

/**
 * The only thing a closing tab sends: "this device is leaving". It lives under
 * public-routes because the browser beacon carries no session, and it does
 * nothing but drop that one device from the live count.
 */
export const Route = createFileRoute("/api/public-routes/presence")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        let body = null;
        try {
          body = await request.json();
        } catch {
          body = null;
        }
        const key =
          typeof body?.browser_key === "string" ? body.browser_key.trim().slice(0, 80) : "";
        if (key.length < 6 || body?.action !== "leave") {
          return Response.json({ ok: false }, { status: 400 });
        }

        const base44 = context.getBase44().asServiceRole;
        // Only this one device, and only in the event it came from: a test guest
        // leaving can never drop a real one.
        const namespace = body?.event === "test" ? "sim" : "live";
        await base44.entities.Participant.deleteMany({ namespace, browser_key: key });
        return Response.json({ ok: true });
      },
    },
  },
});