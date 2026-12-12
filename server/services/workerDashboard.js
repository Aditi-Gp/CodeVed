export const workerDashboard = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CodeVed worker metrics</title>
<style>
  body { font: 1rem/1.5 system-ui, sans-serif; max-width: 44rem; margin: 2rem auto; padding: 0 1rem }
  dl { display: grid; grid-template-columns: 1fr auto; gap: .5rem 2rem }
  dd { margin: 0; font-variant-numeric: tabular-nums; text-align: right }
</style>
<main>
  <h1>CodeVed worker metrics</h1>
  <p id="status" role="status">Loading worker metrics…</p>
  <dl id="metrics"></dl>
</main>
<script>
  const status = document.querySelector('#status');
  const metrics = document.querySelector('#metrics');
  const mean = (sum, count) => count ? Math.round(sum / count) + ' ms' : '—';
  async function refresh() {
    try {
      const response = await fetch('/metrics', { signal: AbortSignal.timeout(2500), cache: 'no-store' });
      if (!response.ok) throw new Error('Worker unavailable');
      const { queued, active, slots, rssBytes, totals } = await response.json();
      const rows = {
        'Queued across workers': queued,
        'Active slots on this worker': active + ' / ' + slots,
        'Worker memory': Math.round(rssBytes / 1048576) + ' MiB',
        'Expired leases reclaimed': totals.recoveries,
        'Completed results': totals.completed,
        'Unsuccessful program results': totals.completed ? (100 * totals.failed / totals.completed).toFixed(1) + '%' : '—',
        'Infrastructure failures per attempt': totals.processedAttempts ? (100 * totals.infrastructureAttempts / totals.processedAttempts).toFixed(1) + '%' : '—',
        'Mean queue wait per claim': mean(totals.queueMs, totals.claims),
        'Mean processing time per finished attempt': mean(totals.processingMs, totals.processedAttempts),
        'Mean enqueue-to-result latency': mean(totals.terminalLatencyMs, totals.completed),
      };
      metrics.replaceChildren(...Object.entries(rows).flatMap(([label, value]) => {
        const name = document.createElement('dt');
        const reading = document.createElement('dd');
        name.textContent = label;
        reading.textContent = value;
        return [name, reading];
      }));
      status.textContent = 'Updated at ' + new Date().toLocaleTimeString();
    } catch {
      status.textContent = 'Worker metrics are temporarily unavailable.';
      metrics.replaceChildren();
    } finally {
      setTimeout(refresh, 3000);
    }
  }
  refresh();
</script>
</html>`;
