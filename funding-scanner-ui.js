// ATL · Funding Scanner UI
// Pure UI. Zero computation. All data from the Cloudflare Worker.

import { scanFunding, scanFundingCommon } from './api-client.js';

let selectedExchange = 'bybit';
let activeFilter     = 'all';
let allResults       = [];
let isCommonScan     = false;
let isScanning       = false;
const $ = id => document.getElementById(id);

// ── Init ──────────────────────────────────────────────────────────
function init() {
  document.querySelectorAll('#fr-exchange-tabs .fr-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#fr-exchange-tabs .fr-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedExchange = btn.dataset.val;
      isCommonScan     = selectedExchange === 'common';
      const filterRow  = $('fr-filter-row');
      if (filterRow) filterRow.style.display = isCommonScan ? 'none' : '';
      allResults = [];
      renderEmpty();
    });
  });

  document.querySelectorAll('#fr-filter-row .fr-filter').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#fr-filter-row .fr-filter').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeFilter = btn.dataset.filter;
      renderResults();
    });
  });

  $('fr-scan-btn')?.addEventListener('click', () => {
    if (isCommonScan) startCommonScan();
    else startScan();
  });
  $('fr-abort-btn')?.addEventListener('click', abortScan);
  $('mbr-funding')?.addEventListener('click', () => window.__atlShowStage?.('funding'));
}

// ── Status ────────────────────────────────────────────────────────
function setStatus(msg, color) {
  const el = $('fr-status'); if (!el) return;
  el.textContent = msg; el.style.color = color || 'var(--muted)';
}
function setScanningUI(active) {
  const s = $('fr-scan-btn'), a = $('fr-abort-btn');
  if (s) s.style.display = active ? 'none' : '';
  if (a) a.style.display = active ? ''     : 'none';
  window.__atlSetStatus?.(active ? 'loading' : 'live');
}
function abortScan() {
  isScanning = false;
  setScanningUI(false);
  setStatus('Aborted.', '#ffd54f');
  stopSpin();
}

function renderEmpty(msg) {
  const grid = $('fr-grid'); if (!grid) return;
  grid.innerHTML = `
    <div class="fr-empty">
      <div class="fr-empty-glyph">◎</div>
      <div>${msg || 'SELECT EXCHANGE AND PRESS SCAN'}</div>
      <div style="font-size:9px;color:var(--muted);margin-top:6px">Pairs with funding ≥ +0.05% or ≤ −0.05% will appear here</div>
    </div>`;
}

function showProgress(msg) {
  const grid = $('fr-grid'); if (!grid) return;
  grid.innerHTML = `
    <div class="smc-scan-progress">
      <div class="smc-progress-ring" id="fr-spin-ring"></div>
      <div class="smc-progress-text">${msg}</div>
    </div>`;
  spinRing();
}

let _spinTimer = null;
function spinRing() {
  clearInterval(_spinTimer); let deg = 0;
  _spinTimer = setInterval(() => {
    const el = $('fr-spin-ring'); if (!el) { clearInterval(_spinTimer); return; }
    deg = (deg + 4) % 360;
    el.style.background = `conic-gradient(var(--green) ${deg}deg, var(--bg3) 0deg)`;
  }, 30);
}
function stopSpin() { clearInterval(_spinTimer); _spinTimer = null; }

// ── Single scan ───────────────────────────────────────────────────
async function startScan() {
  if (isScanning) return;
  isScanning = true;
  allResults = [];
  setScanningUI(true);
  setStatus(`Scanning ${selectedExchange === 'bybit' ? 'Bybit' : 'Binance'}…`, '#ffd54f');
  showProgress(`Scanning ${selectedExchange === 'bybit' ? 'Bybit' : 'Binance'} funding rates — this takes 30–60s…`);

  try {
    const data = await scanFunding(selectedExchange);
    stopSpin();
    allResults = data.results;
    renderResults();
    const pos = allResults.filter(r => r.rate >= 0.0005).length;
    const neg = allResults.filter(r => r.rate <= -0.0005).length;
    setStatus(`Done · ${data.total} scanned · ${allResults.length} qualified · ${pos} positive · ${neg} negative`, '#00e676');
  } catch (e) {
    stopSpin();
    setStatus(`Error: ${e.message}`, '#ff4444');
    renderEmpty(`Error: ${e.message}`);
  } finally {
    setScanningUI(false);
    isScanning = false;
  }
}

// ── Common scan ───────────────────────────────────────────────────
async function startCommonScan() {
  if (isScanning) return;
  isScanning = true;
  allResults = [];
  setScanningUI(true);
  setStatus('Common scan · Bybit + Binance…', '#ffd54f');
  showProgress('Fetching common pairs from Bybit + Binance — this takes 60–120s…');

  try {
    const data = await scanFundingCommon();
    stopSpin();
    allResults = data.results;
    renderCommonResults();
    const pos = allResults.filter(r => r.direction === 'positive').length;
    const neg = allResults.filter(r => r.direction === 'negative').length;
    setStatus(`Done · ${data.total} common pairs · ${allResults.length} qualified · ${pos} positive · ${neg} negative`, '#00e676');
  } catch (e) {
    stopSpin();
    setStatus(`Error: ${e.message}`, '#ff4444');
    renderEmpty(`Error: ${e.message}`);
  } finally {
    setScanningUI(false);
    isScanning = false;
  }
}

// ── Render results ────────────────────────────────────────────────
function renderResults() {
  const grid = $('fr-grid'); if (!grid) return;
  let filtered = allResults;
  if (activeFilter === 'positive') filtered = allResults.filter(r => r.rate >= 0.0005);
  if (activeFilter === 'negative') filtered = allResults.filter(r => r.rate <= -0.0005);

  // Update pill counts
  const pos = allResults.filter(r => r.rate >= 0.0005).length;
  const neg = allResults.filter(r => r.rate <= -0.0005).length;
  const pAll = document.querySelector('.fr-filter[data-filter="all"] .fr-pill-count');
  const pPos = document.querySelector('.fr-filter[data-filter="positive"] .fr-pill-count');
  const pNeg = document.querySelector('.fr-filter[data-filter="negative"] .fr-pill-count');
  if (pAll) pAll.textContent = allResults.length;
  if (pPos) pPos.textContent = pos;
  if (pNeg) pNeg.textContent = neg;

  if (!filtered.length) {
    grid.innerHTML = `<div class="fr-empty"><div class="fr-empty-glyph">◎</div><div>No pairs match the current filter</div></div>`;
    return;
  }
  grid.innerHTML = `<div class="fr-card-grid">${filtered.map(renderCard).join('')}</div>`;
}

function renderCard(r) {
  const dir = frDir(r.rate), pct = (r.rate * 100).toFixed(4);
  const timeStr = ttf(r.nextFundingTime);
  const priceStr = r.price >= 1 ? '$' + r.price.toLocaleString('en-US', { maximumFractionDigits:2 }) : '$' + r.price.toFixed(6);
  const arrow = r.rate >= 0.0005 ? '▲' : '▼';
  return `
    <div class="fr-card" style="--fr-col:${dir.color};--fr-bg:${dir.bg}">
      <div class="fr-card-ticker">${r.symbol}</div>
      <div class="fr-card-rate" style="color:${dir.color}">${arrow} ${pct}%</div>
      <div class="fr-card-label" style="color:${dir.color}">${dir.label}</div>
      <div class="fr-card-desc">${dir.desc}</div>
      <div class="fr-card-meta">
        <span class="fr-card-price">${priceStr}</span>
        <span class="fr-card-timer">⏱ ${timeStr}</span>
      </div>
    </div>`;
}

function renderCommonResults() {
  const grid = $('fr-grid'); if (!grid || !allResults.length) { renderEmpty('No common pairs qualified on both exchanges'); return; }
  const pos = allResults.filter(r => r.direction === 'positive');
  const neg = allResults.filter(r => r.direction === 'negative');
  grid.innerHTML = `
    <div class="fr-common-header">
      <span class="fr-common-title">◈ COMMON FUNDING IMBALANCE</span>
      <span class="fr-common-sub">${allResults.length} pair${allResults.length !== 1 ? 's' : ''} qualified on BOTH exchanges</span>
    </div>
    ${neg.length ? `
      <div class="fr-section-label" style="color:var(--green)">▼ NEGATIVE FUNDING <span class="fr-section-count">${neg.length}</span><span class="fr-section-note">Shorts paying longs · Bullish pressure</span></div>
      <div class="fr-card-grid">${neg.map(renderCommonCard).join('')}</div>` : ''}
    ${pos.length ? `
      <div class="fr-section-label" style="color:var(--red)">▲ POSITIVE FUNDING <span class="fr-section-count">${pos.length}</span><span class="fr-section-note">Longs paying shorts · Bearish pressure</span></div>
      <div class="fr-card-grid">${pos.map(renderCommonCard).join('')}</div>` : ''}`;
}

function renderCommonCard(r) {
  const col   = r.direction === 'positive' ? '#ff4444' : '#00e676';
  const bg    = r.direction === 'positive' ? 'rgba(255,68,68,0.08)' : 'rgba(0,230,118,0.08)';
  const arrow = r.direction === 'positive' ? '▲' : '▼';
  const price = r.bybitPrice >= 1 ? '$' + r.bybitPrice.toLocaleString('en-US',{maximumFractionDigits:2}) : '$' + r.bybitPrice.toFixed(6);
  return `
    <div class="fr-card fr-card--common" style="--fr-col:${col};--fr-bg:${bg}">
      <div class="fr-card-ticker">${r.symbol}</div>
      <div class="fr-card-rate" style="color:${col}">${arrow} avg ${(r.avgRate*100).toFixed(4)}%</div>
      <div class="fr-common-row">
        <div class="fr-common-exch">
          <span class="fr-common-exch-label">BYBIT</span>
          <span class="fr-common-exch-rate" style="color:${col}">${(r.bybitRate*100).toFixed(4)}%</span>
          <span class="fr-common-exch-time">⏱ ${ttf(r.bybitNextTime)}</span>
        </div>
        <div class="fr-common-divider"></div>
        <div class="fr-common-exch">
          <span class="fr-common-exch-label">BINANCE</span>
          <span class="fr-common-exch-rate" style="color:${col}">${(r.binanceRate*100).toFixed(4)}%</span>
          <span class="fr-common-exch-time">⏱ ${ttf(r.binanceNextTime)}</span>
        </div>
      </div>
      <div class="fr-card-meta" style="margin-top:4px">
        <span class="fr-card-price">${price}</span>
      </div>
    </div>`;
}

// ── Helpers ───────────────────────────────────────────────────────
function frDir(rate) {
  if (rate >= 0.0005)  return { label:'POSITIVE', color:'#ff4444', bg:'rgba(255,68,68,0.08)',  desc:'Longs paying shorts' };
  if (rate <= -0.0005) return { label:'NEGATIVE', color:'#00e676', bg:'rgba(0,230,118,0.08)', desc:'Shorts paying longs' };
  return                      { label:'NEUTRAL',  color:'#5a6470', bg:'transparent',           desc:'Balanced' };
}
function ttf(t) {
  if (!t) return '—';
  const diff = t - Date.now(); if (diff <= 0) return 'Imminent';
  const h = Math.floor(diff/3600000), m = Math.floor((diff%3600000)/60000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

// ── Boot ──────────────────────────────────────────────────────────
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
