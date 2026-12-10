export default function DatabaseReads({ report }) {
  if (!report) return <p className="text-xs text-muted-foreground">Read accounting appears after the coordinator answers.</p>;
  const groups = new Map((report.zeroReadEndpoints || []).map(endpoint => [endpoint, { endpoint, list: 0, get: 0, other: 0, failed: 0, unknown: 0 }]));
  for (const entry of report.entries || []) {
    const group = groups.get(entry.endpoint) || { endpoint: entry.endpoint, list: 0, get: 0, other: 0, failed: 0, unknown: 0 };
    if (entry.read) {
      group[["filter", "list", "count"].includes(entry.operation) ? "list" : entry.operation === "get" ? "get" : "other"] += entry.attempted;
      group.failed += entry.failed;
      group.unknown += entry.attempted - entry.succeeded - entry.failed;
    }
    groups.set(entry.endpoint, group);
  }
  const entries = [...groups.values()].sort((a,b) => a.endpoint.localeCompare(b.endpoint));
  const initial = (report.initializationReads || []).reduce((n,e) => n + e.attempted, 0);
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4 text-card-foreground" data-testid="database-reads">
      <h3 className="text-sm font-semibold">Database read attempts by endpoint</h3>
      <p className="text-xs text-muted-foreground">Grouped by logical operation: guest calls, host actions and test actions. Voting remains open until the simulated guests finish; live-event timing is unchanged.</p>
      <p className="text-xs text-muted-foreground">This run: {report.totalReads} reads. One-time coordinator initialization: {initial} reads, shown separately and never repeated on server-instance changes.</p>
      <div className="overflow-x-auto"><table className="w-full text-left text-xs">
        <thead><tr className="border-b border-border"><th className="py-2 pr-4">Endpoint</th><th className="pr-3">List / filter / count</th><th className="pr-3">Point reads</th><th className="pr-3">Other reads</th><th>Failed / unresolved</th></tr></thead>
        <tbody>{entries.map(e => <tr key={e.endpoint} className="border-b border-border"><td className="py-2 pr-4 font-mono">{e.endpoint}</td><td>{e.list}</td><td>{e.get}</td><td>{e.other}</td><td>{e.failed} / {e.unknown}</td></tr>)}</tbody>
      </table></div>
      <details className="text-xs"><summary className="cursor-pointer">Exact collection and operation breakdown</summary><ul className="mt-2 space-y-1 font-mono">{(report.entries || []).map(e => <li key={`${e.endpoint}:${e.entity}:${e.operation}`}>{e.endpoint}: {e.entity}.{e.operation}, {e.attempted} attempts, {e.succeeded} succeeded, {e.failed} failed, {e.limited} rate-limited</li>)}</ul></details>
      <p className="text-xs text-muted-foreground">{report.scope} Unresolved means an interrupted request has no confirmed outcome; it is never silently removed from the totals.</p>
      <p className="break-all font-mono text-xs text-muted-foreground">Run {report.runId} · captured {report.capturedAt}</p>
    </section>
  );
}