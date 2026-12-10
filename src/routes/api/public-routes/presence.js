import { createFileRoute } from "@tanstack/react-router";
import { roomCall } from "@/lib/ceremony-room.server";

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

        const result = await roomCall(context.getBase44(), body?.event === "test" ? "test" : "live", "leave", { browser_key: key });
        return Response.json(result, { status: result?.ok === false ? 503 : 200 });
      },
    },
  },
});