// ATL · SMC Scanner UI
// Pure UI. Zero computation. All data from the Cloudflare Worker.

import { scanSMC, scanSMCCommon } from './api-client.js';

let selectedExchange = 'bybit';
let selectedTF       = '1h';
let isScanning       = false;
const $ = id => document.getElementById(id);

// ── Init ──────────────────────────────────────────────────────────
function init() {
  // Stage nav
  function showStage(stage) {
    ['analysis','smc','funding'].forEach(s => {
      const el = $(`stage-${s}`); if (el) el.style.display = s === stage ? '' : 'none';
      const top = $('top-strip'); if (top) top.style.display = stage === 'analysis' ? '' : 'none';
    });
    ['rail-analysis','rail-smc','rail-funding','mbr-analysis','mbr-smc','mbr-funding'].forEach(id => $(`${id}`)?.classList.remove('active'));
    $(`rail-${stage}`)?.classList.add('active');
    $(`mbr-${stage}`)?.classList.add('active');
    if (stage !== 'analysis' && window.innerWidth <= 1099) $(`stage-${stage}`)?.scrollIntoView({ behavior:'smooth', block:'start' });
  }
  window.__atlShowStage = showStage;
  ['analysis','smc','funding'].forEach(s => {
    $(`rail-${s}`)?.addEventListener('click', () => showStage(s));
    $(`mbr-${s}`)?.addEventListener('click',  () => showStage(s));
  });

  // Exchange toggle
  document.querySelectorAll('#smc-exchange-toggle .smc-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#smc-exchange-toggle .smc-toggle').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedExchange = btn.dataset.val;
    });
  });

  // TF toggle
  document.querySelectorAll('#smc-tf-toggle .smc-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#smc-tf-toggle .smc-toggle').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedTF = btn.dataset.val;
    });
  });

  $('smc-scan-btn')?.addEventListener('click',        startScan);
  $('smc-common-scan-btn')?.addEventListener('click', startCommonScan);
  $('smc-abort-btn')?.addEventListener('click',       abortScan);
}

// ── Status ────────────────────────────────────────────────────────
function setStatus(msg, color) {
  const el = $('smc-status'); if (!el) return;
  el.textContent = msg; el.style.color = color || 'var(--muted)';
}
function setScanningUI(active) {
  $('smc-scan-btn')?.style && ($('smc-scan-btn').style.display        = active ? 'none' : '');
  $('smc-abort-btn')?.style && ($('smc-abort-btn').style.display      = active ? ''     : 'none');
  $('smc-common-scan-btn')?.style && ($('smc-common-scan-btn').style.display = active ? 'none' : '');
  window.__atlSetStatus?.(active ? 'loading' : 'live');
}

let _abortController = null;
function abortScan() {
  _abortController?.abort();
  setStatus('Aborted.', '#ffd54f');
  setScanningUI(false);
  isScanning = false;
}

function showProgress(msg) {
  const heatmap = $('smc-heatmap');
  if (!heatmap) return;
  heatmap.innerHTML = `
    <div class="smc-scan-progress">
      <div class="smc-progress-ring" id="smc-spin-ring"></div>
      <div class="smc-progress-text">${msg}</div>
    </div>`;
  spinRing();
}

let _spinTimer = null;
function spinRing() {
  clearInterval(_spinTimer);
  let deg = 0;
  _spinTimer = setInterval(() => {
    const el = $('smc-spin-ring'); if (!el) { clearInterval(_spinTimer); return; }
    deg = (deg + 4) % 360;
    el.style.background = `conic-gradient(var(--green) ${deg}deg, var(--bg3) 0deg)`;
  }, 30);
}
function stopSpin() { clearInterval(_spinTimer); _spinTimer = null; }

// ── Single scan ───────────────────────────────────────────────────
async function startScan() {
  if (isScanning) return;
  isScanning = true;
  _abortController = new AbortController();
  setScanningUI(true);
  setStatus(`Scanning ${selectedExchange === 'bybit' ? 'Bybit' : 'Binance'} · ${selectedTF.toUpperCase()}…`, '#ffd54f');
  showProgress(`Scanning ${selectedExchange} · ${selectedTF.toUpperCase()} — this takes 30–90s…`);

  try {
    const data = await scanSMC(selectedExchange, selectedTF);
    stopSpin();
    const longs = data.results.filter(r => r.primaryDir === 'bull').length;
    const shorts = data.results.filter(r => r.primaryDir === 'bear').length;
    const prime  = data.results.filter(r => r.score === 7).length;
    setStatus(`Done · ${data.total} scanned · ${data.results.length} qualified · ${prime} prime · ${longs}↑ ${shorts}↓`, '#00e676');
    renderHeatmap($('smc-heatmap'), data.results, selectedTF);
  } catch (e) {
    stopSpin();
    if (e.name !== 'AbortError') {
      setStatus(`Error: ${e.message}`, '#ff4444');
      const hm = $('smc-heatmap');
      if (hm) hm.innerHTML = `<div class="smc-empty"><div class="smc-empty-glyph">✗</div><div style="color:#ff4444">${e.message}</div></div>`;
    }
  } finally {
    setScanningUI(false);
    isScanning = false;
  }
}

// ── Common scan ───────────────────────────────────────────────────
async function startCommonScan() {
  if (isScanning) return;
  isScanning = true;
  setScanningUI(true);
  setStatus(`Common Scan · ${selectedExchange} · ALL TFs — this takes several minutes…`, '#ffd54f');
  showProgress('Common scan: checking 15M · 1H · 4H · 1D · 1W simultaneously…');

  try {
    const data = await scanSMCCommon(selectedExchange);
    stopSpin();
    setStatus(`Done · ${data.total} pairs · ${data.results.length} coin${data.results.length!==1?'s':''} on ALL 5 TFs`, '#00e676');
    renderCommonHeatmap($('smc-heatmap'), data.results);
  } catch (e) {
    stopSpin();
    setStatus(`Error: ${e.message}`, '#ff4444');
    const hm = $('smc-heatmap');
    if (hm) hm.innerHTML = `<div class="smc-empty"><div class="smc-empty-glyph">✗</div><div style="color:#ff4444">${e.message}</div></div>`;
  } finally {
    setScanningUI(false);
    isScanning = false;
  }
}

// ── Heatmap ───────────────────────────────────────────────────────
function fmtPrice(p) {
  if (!p) return '—';
  if (p >= 1000) return p.toLocaleString('en-US', { maximumFractionDigits:2 });
  if (p >= 1)    return p.toFixed(3);
  if (p >= 0.01) return p.toFixed(4);
  return p.toFixed(6);
}

function scoreColor(s) { return s===7?'#00e676':s===6?'#69f0ae':s===5?'#ffd54f':'#ff8f00'; }
function scoreBg(s)    { return s===7?'rgba(0,230,118,0.10)':s===6?'rgba(105,240,174,0.07)':s===5?'rgba(255,213,79,0.07)':'rgba(255,143,0,0.06)'; }

function renderHeatmap(container, results, tf) {
  if (!container) return;
  if (!results.length) {
    container.innerHTML = `<div class="smc-empty"><div class="smc-empty-glyph">◎</div><div>No coins scored 6+/7 on ${tf.toUpperCase()}</div><div style="font-size:9px;color:var(--muted);margin-top:6px">Try a different timeframe or exchange</div></div>`;
    return;
  }
  const sorted = [...results].sort((a,b) => b.score !== a.score ? b.score-a.score : (b.primaryDir==='bull'?1:0)-(a.primaryDir==='bull'?1:0));
  container.innerHTML = `<div class="smc-grid">${sorted.map(r => {
    const col = scoreColor(r.score), bg = scoreBg(r.score);
    const gateRows = r.gates.map(g => `
      <div class="smc-hover-gate ${g.pass?'gate-pass':'gate-fail'}">
        <span class="gate-icon">${g.pass?'✓':'✗'}</span>
        <span class="gate-label">${g.label}</span>
        <span class="gate-desc">${g.desc}</span>
      </div>`).join('');
    return `
      <div class="smc-cell" style="--cell-col:${col};--cell-bg:${bg}" data-score="${r.score}">
        <div class="smc-cell-inner">
          <div class="smc-cell-ticker">${r.symbol}</div>
          <div class="smc-cell-score" style="color:${col}">${r.score}/7</div>
          <div class="smc-cell-bias" style="color:${r.biasColor}">${r.biasLabel}</div>
          <div class="smc-cell-price">$${fmtPrice(r.price)}</div>
        </div>
        <div class="smc-hover-card">
          <div class="smc-hover-header">
            <span class="smc-hover-sym">${r.symbol}/USDT</span>
            <span class="smc-hover-tf">${tf.toUpperCase()} · ${r.exchange==='bybit'?'Bybit':'Binance'}</span>
          </div>
          <div class="smc-hover-price">$${fmtPrice(r.price)}</div>
          <div class="smc-hover-bias" style="color:${r.biasColor}">${r.biasLabel}</div>
          <div class="smc-hover-stats">
            <span>Score <b style="color:${col}">${r.score}/7</b></span>
            <span>Funding <b style="color:${r.fundingRate<0?'#00e676':r.fundingRate>0.05?'#ff4444':'#ffd54f'}">${r.fundingRate?.toFixed(4)}%</b></span>
            <span>RSI <b>${r.rsi?.toFixed(1)??'—'}</b></span>
          </div>
          <div class="smc-hover-gates">${gateRows}</div>
        </div>
      </div>`;
  }).join('')}</div>`;
}

function renderCommonHeatmap(container, results) {
  if (!container) return;
  if (!results.length) {
    container.innerHTML = `<div class="smc-empty"><div class="smc-empty-glyph">◎</div><div>No coins qualified on all 5 timeframes</div><div style="font-size:9px;color:var(--muted);margin-top:6px">Common scan requires 6+/7 on 15M · 1H · 4H · 1D · 1W simultaneously</div></div>`;
    return;
  }
  const TFS = ['15m','1h','4h','1d','1w'];
  const totalColor = t => t>=33?'#00e676':t>=30?'#69f0ae':t>=27?'#ffd54f':'#ff8f00';
  const totalBg    = t => t>=33?'rgba(0,230,118,0.10)':t>=30?'rgba(105,240,174,0.07)':t>=27?'rgba(255,213,79,0.07)':'rgba(255,143,0,0.06)';
  container.innerHTML = `
    <div class="smc-common-header">
      <span class="smc-common-header-label">◈ MULTI-TF CONFLUENCE</span>
      <span class="smc-common-header-sub">${results.length} coin${results.length!==1?'s':''} scored 6+/7 on ALL 5 TIMEFRAMES</span>
      <span class="smc-common-header-tfs">15M · 1H · 4H · 1D · 1W</span>
    </div>
    <div class="smc-grid">${results.map(r => {
      const col = totalColor(r.totalScore), bg = totalBg(r.totalScore);
      const badges = TFS.map(tf => { const d=r.tfData[tf],s=d?.score??'—',c=d?scoreColor(d.score):'#5a6470'; return `<div class="smc-common-tf-badge"><span class="smc-common-tf-name">${tf.toUpperCase()}</span><span class="smc-common-tf-score" style="color:${c}">${s}/7</span></div>`; }).join('');
      const ref = r.tfData['1h']||r.tfData['4h']||Object.values(r.tfData)[0];
      const gateRows = ref?.gates?.map(g=>`<div class="smc-hover-gate ${g.pass?'gate-pass':'gate-fail'}"><span class="gate-icon">${g.pass?'✓':'✗'}</span><span class="gate-label">${g.label}</span><span class="gate-desc">${g.desc}</span></div>`).join('')||'';
      return `
        <div class="smc-cell smc-common-cell" style="--cell-col:${col};--cell-bg:${bg}">
          <div class="smc-cell-inner">
            <div class="smc-cell-ticker">${r.symbol}</div>
            <div class="smc-common-badge-row">${badges}</div>
            <div class="smc-cell-score" style="color:${col}">${r.totalScore}/35</div>
            <div class="smc-cell-bias" style="color:${r.biasColor}">${r.biasLabel}</div>
            <div class="smc-cell-price">$${fmtPrice(r.price)}</div>
          </div>
          <div class="smc-hover-card">
            <div class="smc-hover-header"><span class="smc-hover-sym">${r.symbol}/USDT</span><span class="smc-hover-tf">ALL TFs</span></div>
            <div class="smc-hover-price">$${fmtPrice(r.price)}</div>
            <div class="smc-hover-bias" style="color:${r.biasColor}">${r.biasLabel}</div>
            <div class="smc-common-badge-row smc-common-badge-row--hover">${badges}</div>
            <div class="smc-hover-stats">
              <span>Total <b style="color:${col}">${r.totalScore}/35</b></span>
              <span>Funding <b style="color:${(r.fundingRate||0)<0?'#00e676':(r.fundingRate||0)>0.05?'#ff4444':'#ffd54f'}">${r.fundingRate?.toFixed(4)??'—'}%</b></span>
              <span>RSI <b>${r.rsi?.toFixed(1)??'—'}</b></span>
            </div>
            <div style="font-size:9px;color:var(--muted);margin-bottom:6px;padding:0 12px">1H Gate Breakdown</div>
            <div class="smc-hover-gates">${gateRows}</div>
          </div>
        </div>`;
    }).join('')}</div>`;
}

// ── Boot ──────────────────────────────────────────────────────────
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
