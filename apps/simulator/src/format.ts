import type { SimulationReport } from './runner';

function counts(record: Record<string, number>): string {
  const entries = Object.entries(record).sort(([a], [b]) => a.localeCompare(b));
  return entries.length === 0
    ? 'none'
    : entries.map(([key, value]) => `${key}=${String(value)}`).join(', ');
}

/** Plain-text report printed by the CLI. */
export function formatReport(report: SimulationReport): string {
  const { summary, reconciliation } = report;
  const seconds = (summary.durationMs / 1000).toFixed(1);
  const rate =
    summary.durationMs > 0 ? (summary.requests / (summary.durationMs / 1000)).toFixed(1) : '0';
  const server = reconciliation.server
    ? `server ${reconciliation.server.status} (${String(reconciliation.server.mismatches)} mismatches, ${String(reconciliation.server.negativeBalances)} negative balances)`
    : `server not checked${reconciliation.serverError ? ` (${reconciliation.serverError})` : ''}`;
  return [
    `Simulation report (seed ${String(report.seed)})`,
    `Duration: ${seconds} s, ${rate} requests/s`,
    `requests: ${String(summary.requests)}  accepted: ${String(summary.accepted)}  rejected: ${String(summary.rejected)}  replays: ${String(summary.replays)}`,
    `rejected by reason: ${counts(summary.rejectedByReason)}`,
    `errors: ${counts(summary.errors)}`,
    `latency ms: p50 ${String(summary.latencyMs.p50)}  p95 ${String(summary.latencyMs.p95)}  p99 ${String(summary.latencyMs.p99)}  max ${String(summary.latencyMs.max)}`,
    `Reconciliation: ${reconciliation.ok ? 'OK' : 'MISMATCH'}`,
    `  ${server}`,
    `  wallets checked ${String(reconciliation.clientChecked)}, mismatched ${String(reconciliation.clientMismatches)}, skipped ${String(reconciliation.clientSkipped)}`,
  ].join('\n');
}
