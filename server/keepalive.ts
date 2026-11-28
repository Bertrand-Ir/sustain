/**
 * Keep-alive pinger.
 *
 * Free hosts (Render) put a web service to sleep after ~15 minutes without inbound traffic,
 * which would stop the bots. This pings the service's own PUBLIC url on a fixed interval, so
 * each ping goes out to the internet and back in through the host's load balancer like a real
 * visitor. Requests to localhost would not count.
 *
 * Configure with:
 *   KEEPALIVE_URL       public base url (defaults to RENDER_EXTERNAL_URL, set by Render)
 *   KEEPALIVE_MINUTES   interval, default 10 (must stay below the 15-minute idle limit)
 *   KEEPALIVE=off       disable
 */
export function startKeepAlive() {
  const base = (process.env.KEEPALIVE_URL ?? process.env.RENDER_EXTERNAL_URL ?? '').replace(/\/$/, '');
  if (!base || process.env.KEEPALIVE === 'off') {
    console.log('  keep-alive      off (no KEEPALIVE_URL / RENDER_EXTERNAL_URL)');
    return;
  }
  const minutes = Math.min(14, Math.max(1, Number(process.env.KEEPALIVE_MINUTES ?? 10)));
  const url = `${base}/api/health?src=keepalive`;
  let failures = 0;

  const ping = async () => {
    const started = Date.now();
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'sustain-keepalive/1.0', 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (failures) console.log(`[keepalive] recovered after ${failures} failed ping(s)`);
      failures = 0;
      if (process.env.KEEPALIVE_VERBOSE) console.log(`[keepalive] ok ${Date.now() - started}ms`);
    } catch (e) {
      failures++;
      console.warn(`[keepalive] ping failed (${failures}): ${(e as Error).message}`);
    }
  };

  // small jitter so pings don't look like a perfect metronome
  const schedule = () => setTimeout(async () => {
    await ping();
    schedule();
  }, minutes * 60_000 + Math.round((Math.random() - 0.5) * 30_000));

  setTimeout(ping, 60_000); // first ping once the service is reachable
  schedule();
  console.log(`  keep-alive      every ~${minutes} min → ${base}`);
}
