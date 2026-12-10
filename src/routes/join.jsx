import { createFileRoute } from "@tanstack/react-router";
import GuestApp from "@/components/guest/GuestApp";
import { DEFAULT_SETTINGS } from "@/lib/eventSettings";
import { getEventSettings } from "@/lib/server-fns";

export const Route = createFileRoute("/join")({
  // A busy server must never leave a guest on an error page that needs a manual
  // reload: the party still opens with the default look and re-reads the real
  // settings as soon as its own live connection comes up.
  loader: async () => {
    try {
      return await getEventSettings();
    } catch {
      return { settings: DEFAULT_SETTINGS, hasSaved: false };
    }
  },
  // ?event=test opens the isolated test event: the same guest page and the same
  // join, vote and presence code, on its own rows.
  validateSearch: (search) => (search?.event === "test" ? { event: "test" } : {}),
  head: () => ({
    meta: [
      { title: "Vote now | Next Gen Xmas Party" },
      { name: "description", content: "Pick your winners for the Next Gen Christmas awards." },
    ],
  }),
  component: JoinPage,
});

function JoinPage() {
  const { settings } = Route.useLoaderData();
  const { event } = Route.useSearch();
  return <GuestApp settings={settings} event={event || "live"} />;
}