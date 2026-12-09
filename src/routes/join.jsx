import { createFileRoute } from "@tanstack/react-router";
import GuestApp from "@/components/guest/GuestApp";
import { getEventSettings } from "@/lib/server-fns";

export const Route = createFileRoute("/join")({
  loader: () => getEventSettings(),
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
  return <GuestApp settings={settings} />;
}