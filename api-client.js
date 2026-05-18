// ATL · API Client
// All calls go to the Cloudflare Worker.
// Zero logic here — just fetch wrappers.

const CF = 'https://weathered-rice-d3d0.sunnysfulltoss.workers.dev';

async function cfGet(path) {
  const r = await fetch(`${CF}${path}`);
  const d = await r.json();
  if (!r.ok || !d.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
}

export const analyze           = (symbol, tf = '1h')       => cfGet(`/api/analyze?symbol=${encodeURIComponent(symbol)}&tf=${tf}`);
export const scanMarket        = ()                         => cfGet('/api/scan/market');
export const scanSMC           = (exchange='bybit',tf='1h') => cfGet(`/api/scan/smc?exchange=${exchange}&tf=${tf}`);
export const scanSMCCommon     = (exchange='bybit')         => cfGet(`/api/scan/smc/common?exchange=${exchange}`);
export const scanFunding       = (exchange='bybit')         => cfGet(`/api/scan/funding?exchange=${exchange}`);
export const scanFundingCommon = ()                         => cfGet('/api/scan/funding/common');
export const health            = ()                         => cfGet('/health');
