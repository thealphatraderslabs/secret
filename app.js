// ATL Ticker Analyzer — App Controller
// Pure UI. Zero computation. All data from the Cloudflare Worker.

import { analyze as cfAnalyze } from './api-client.js';

let currentSymbol = '', currentTF = '1h', isLoading = false;
const $ = id => document.getElementById(id);

// ── Loading ──────────────────────────────────────────────────────
const MSGS = ['Fetching market data…','Pulling candles…','Scanning order book…','Computing structure…','Detecting order blocks…','Mapping FVGs…','Running signal engine…','Generating trade setup…','Almost done…'];
let _msgTimer = null, _msgIdx = 0;
function startLoading() {
  isLoading = true;
  const ov = $('loading-overlay'), sub = $('loading-sub-text');
  if (ov) ov.classList.add('active');
  if (sub) sub.textContent = MSGS[0];
  _msgIdx = 0;
  _msgTimer = setInterval(() => { _msgIdx = (_msgIdx+1)%MSGS.length; if (sub) sub.textContent = MSGS[_msgIdx]; }, 900);
  window.__atlSetStatus?.('loading');
}
function stopLoading() {
  isLoading = false; clearInterval(_msgTimer);
  $('loading-overlay')?.classList.remove('active');
  window.__atlSetStatus?.('live');
}
function showError(msg) {
  const b = $('error-banner'), t = $('error-text');
  if (t) t.textContent = msg;
  if (b) { b.classList.add('visible'); setTimeout(() => b.classList.remove('visible'), 5000); }
}

// ── Main flow ────────────────────────────────────────────────────
async function runAnalysis(symbol, tf = currentTF) {
  if (isLoading) return;
  symbol = (symbol||'').trim().toUpperCase().replace(/USDT$/i,'');
  if (!symbol) return showError('Enter a symbol (e.g. BTC)');
  currentSymbol = symbol; currentTF = tf;
  startLoading();
  try {
    const result = await cfAnalyze(symbol, tf);
    const { ticker, analysis, signal, mtfBias, oiHistory, fundingHist, takerFlow, premIndex } = result;
    renderHero(symbol, ticker, analysis, signal);
    renderStatsBar(ticker, analysis);
    renderDecisionBar(analysis, signal);
    renderStructurePanel(analysis, signal);
    renderTradePanel(analysis, signal);
    renderDerivativesPanel(ticker, analysis, oiHistory, fundingHist, takerFlow, premIndex);
    renderMTFBiasTable(mtfBias, tf);
    renderMiniCharts(analysis, oiHistory, fundingHist);
    renderChart(analysis);
    updateLastUpdated();
    window.__atlLastResult = result;
  } catch(e) {
    console.error(e);
    showError(e.message || 'Failed to fetch. Check the symbol and try again.');
    window.__atlSetStatus?.('ready');
  } finally { stopLoading(); }
}

// ── Hero ─────────────────────────────────────────────────────────
function renderHero(symbol, ticker, analysis, signal) {
  const price = ticker?.price || analysis.price, chg = ticker?.price24h || 0;
  setText('h-ticker', `${symbol} / USDT`);
  setText('h-price',  `$${fp(price)}`);
  setText('h-high',   ticker ? `$${fp(ticker.high24h)}` : '—');
  setText('h-low',    ticker ? `$${fp(ticker.low24h)}`  : '—');
  setText('h-vol',    ticker ? fl(ticker.turnover24h) + ' USDT' : '—');
  setText('h-oi',     ticker?.openInterest ? fl(ticker.openInterest) : '—');
  setText('h-mark',   ticker ? `$${fp(ticker.markPrice)}`  : '—');
  setText('h-atr',    analysis.lastATR ? `$${fp(analysis.lastATR)}` : '—');
  const fr = ticker?.fundingRate || 0;
  setTC('h-funding', `${fr.toFixed(4)}%`, fr<-0.01?'#00e676':fr>0.05?'#ff4444':'#ffd54f');
  setTC('h-rsi', analysis.lastRSI?.toFixed(1)||'—', analysis.lastRSI>70?'#ff4444':analysis.lastRSI<30?'#00e676':'#8892a0');
  const chgEl = $('h-change');
  if (chgEl) { chgEl.textContent = `${chg>=0?'+':''}${chg.toFixed(2)}%`; chgEl.className = `ph-change ${chg>=0?'pos':'neg'}`; }
  if (signal) {
    const sc = `${signal.normalizedScore>0?'+':''}${signal.normalizedScore}`;
    setTC('h-bias',      sc,                signal.biasColor);
    setTC('h-bias-conf', signal.biasLabel,  '#5a6470');
  }
}

// ── Stats bar ─────────────────────────────────────────────────────
function renderStatsBar(ticker, analysis) {
  const bar = $('stats-bar'); if (!bar) return;
  bar.innerHTML = [
    { label:'Mark Price',   value: ticker ? `$${fp(ticker.markPrice)}`  : '—' },
    { label:'Index Price',  value: ticker ? `$${fp(ticker.indexPrice)}` : '—' },
    { label:'Funding Rate', value: ticker ? `${ticker.fundingRate.toFixed(4)}%` : '—', color: ticker?.fundingRate<0?'#00e676':ticker?.fundingRate>0.05?'#ff4444':'#8892a0' },
    { label:'Open Interest',value: ticker?.openInterest ? fl(ticker.openInterest) : '—' },
    { label:'Volume 24H',   value: ticker ? fl(ticker.turnover24h)+' USDT' : '—' },
    { label:'ATR (14)',     value: analysis.lastATR ? `$${fp(analysis.lastATR)}` : '—' },
    { label:'RSI (14)',     value: analysis.lastRSI?.toFixed(1)||'—', color: analysis.lastRSI>70?'#ff4444':analysis.lastRSI<30?'#00e676':'#8892a0' },
    { label:'Structure',    value: (analysis.structure?.trend||'—').toUpperCase(), color: analysis.structure?.trend==='bull'?'#00e676':'#ff4444' },
    { label:'P/D Zone',     value: (analysis.premDisc?.zone||'—').toUpperCase(), color: analysis.premDisc?.zone==='discount'?'#00e676':analysis.premDisc?.zone==='premium'?'#ff4444':'#ffd54f' },
    { label:'HTF Bias',     value: (analysis.htfStructure?.trend||'—').toUpperCase(), color: analysis.htfStructure?.trend==='bull'?'#00e676':'#ff4444' },
  ].map(s => `<div class="stat-item"><span class="stat-label">${s.label}</span><span class="stat-value" style="color:${s.color||'#e8edf2'}">${s.value}</span></div>`).join('');
}

// ── Decision bar ──────────────────────────────────────────────────
function renderDecisionBar(analysis, signal) {
  const s = signal?.setup, pd = analysis.premDisc, trend = analysis.structure?.trend||'neutral';
  setTC('ds-bias', signal?.biasLabel||'—', signal?.biasColor||'#8892a0');
  const slotEl = $('ds-bias-slot'); if (slotEl) slotEl.style.borderBottomColor = signal?.biasColor||'transparent';
  if (s) {
    setTC('ds-entry', `$${fp(s.entry)}`, s.direction==='LONG'?'#00e676':'#ff4444');
    setText('ds-sl', `$${fp(s.sl)}`);
    setText('ds-tp', `$${fp(s.tp1)} / $${fp(s.tp2)} / $${fp(s.tp3)}`);
  } else { setText('ds-entry','—'); setText('ds-sl','—'); setText('ds-tp','— / — / —'); }
  const htf = analysis.htfStructure?.trend||'—';
  setTC('s-htf', `MTF: ${trend.toUpperCase()} · HTF: ${htf.toUpperCase()}`, trend==='bull'?'#00e676':trend==='bear'?'#ff4444':'#ffd54f');
  if (pd) setTC('s-zone', `${pd.zone.toUpperCase()} (${(pd.position*100).toFixed(0)}%)`, pd.zone==='discount'?'#00e676':pd.zone==='premium'?'#ff4444':'#ffd54f');
  setText('ds-invalid', s?.invalidationReason ? trunc(s.invalidationReason,60) : 'No active setup — wait for structure confirmation');
}

// ── Structure panel ───────────────────────────────────────────────
function renderStructurePanel(analysis, signal) {
  const st = analysis.structure, pd = analysis.premDisc, price = analysis.price;
  const trend = st?.trend||'neutral', tCol = trend==='bull'?'#00e676':trend==='bear'?'#ff4444':'#ffd54f';
  setTC('s-trend', trend.toUpperCase(), tCol);
  setTC('s-trend-sub', `EMA20: $${fp(analysis.lastEMAs?.ema20)} · EMA200: $${fp(analysis.lastEMAs?.ema200)}`, '#8892a0');
  const lastEv = st?.events?.slice(-1)[0];
  const structEl = $('s-struct');
  if (structEl) structEl.innerHTML = lastEv ? `<span class="tag ${lastEv.type==='CHoCH'?'tag-warn':lastEv.dir==='bull'?'tag-bull':'tag-bear'}">${lastEv.type}</span>` : `<span class="tag neutral">NONE</span>`;
  setText('s-struct-sub', lastEv ? `$${fp(lastEv.price)} — ${lastEv.dir==='bull'?'Bullish':'Bearish'}` : 'No events');
  if (pd) { setTC('s-zone', pd.zone.toUpperCase(), pd.zone==='discount'?'#00e676':pd.zone==='premium'?'#ff4444':'#ffd54f'); setText('s-zone-sub', `${(pd.position*100).toFixed(1)}% of range`); }
  const pivH = analysis.pivotHighs?.slice(-1)[0], pivL = analysis.pivotLows?.slice(-1)[0];
  if (pivH) { setTC('s-sh', `$${fp(pivH.price)}`, '#ff4444'); setText('s-sh-sub', new Date(pivH.time*1000).toLocaleDateString()); }
  if (pivL) { setTC('s-sl2', `$${fp(pivL.price)}`, '#00e676'); setText('s-sl-sub', new Date(pivL.time*1000).toLocaleDateString()); }

  // OBs
  const obEl = $('ob-container'), fresh = (analysis.orderBlocks||[]).filter(o=>o.state==='fresh');
  if (obEl) obEl.innerHTML = fresh.length ? fresh.slice(0,5).map(ob => {
    const d = ((((ob.low+ob.high)/2)-price)/price*100), col = d>=0?'#00e676':'#ff4444';
    return `<div class="ob-card ${ob.type==='demand'?'ob-card-bull':'ob-card-bear'}">
      <span class="tag ${ob.type==='demand'?'tag-bull':'tag-bear'}">${ob.type==='demand'?'BULL OB':'BEAR OB'}</span>
      <span class="ob-range">$${fp(ob.low)} – $${fp(ob.high)}</span>
      <span class="ob-struct">${ob.structureType}</span>
      <span style="font-size:9px;color:${col};font-family:var(--font-mono);margin-left:auto">${d>=0?'+':''}${d.toFixed(2)}%</span>
    </div>`;
  }).join('') : `<div class="empty-state" style="height:40px;font-size:8px">NO FRESH OBs</div>`;

  // FVGs
  const fvgEl = $('fvg-list'), fvgCnt = $('fvg-count'), fvgs = analysis.fvgs||[];
  if (fvgCnt) fvgCnt.textContent = `${fvgs.length} ACTIVE`;
  if (fvgEl) fvgEl.innerHTML = fvgs.length ? fvgs.slice(-6).reverse().map(f => {
    const filled = (f.dir==='bull'&&price>f.top)||(f.dir==='bear'&&price<f.bottom);
    return `<div class="fvg-row ${f.dir==='bull'?'fvg-bull':'fvg-bear'}">
      <span class="tag ${f.dir==='bull'?'tag-bull':'tag-bear'}">${f.dir==='bull'?'BFVG':'SFVG'}</span>
      <span class="fvg-range">$${fp(f.bottom)} – $${fp(f.top)}</span>
      <span class="fvg-size">${f.size.toFixed(2)}%</span>
      <span style="font-size:8px;color:${filled?'#5a6470':'#00e676'};margin-left:auto">${filled?'FILLED':'OPEN'}</span>
    </div>`;
  }).join('') : `<div class="empty-state" style="height:30px;font-size:8px">NO ACTIVE FVGs</div>`;

  // S/R
  const srEl = $('sr-levels'), sr = analysis.srLevels||[];
  if (srEl && sr.length) {
    srEl.innerHTML = [...sr].sort((a,b)=>Math.abs(a.price-price)-Math.abs(b.price-price)).slice(0,8).map(l => {
      const pct = ((l.price-price)/price*100).toFixed(2), col = l.type==='support'?'#00e676':'#ff4444';
      return `<div class="sr-chip" style="border-color:${col}20"><span style="color:${col};font-size:8px">${l.type==='support'?'S':'R'}</span><span>$${fp(l.price)}</span><span style="color:#5a6470">${pct>0?'+':''}${pct}%</span></div>`;
    }).join('');
  }
}

// ── Trade panel ───────────────────────────────────────────────────
function renderTradePanel(analysis, signal) {
  const wrap = $('scenarios-wrap'); if (!wrap) return;
  const s = signal?.setup;
  if (!s) { wrap.innerHTML = `<div class="empty-state" style="padding:24px 16px;text-align:center"><div class="empty-glyph">⏳</div><div style="color:#ffd54f;font-size:10px;margin:8px 0 4px">NO SETUP — CONFLUENCE INSUFFICIENT</div><div style="color:#5a6470;font-size:8px">Score: ${signal?.normalizedScore||0} · ${signal?.biasLabel||'NEUTRAL'}</div></div>${confTable(signal)}`; return; }
  const isLong = s.direction==='LONG', dc = isLong?'#00e676':'#ff4444', sc = `${signal.normalizedScore>0?'+':''}${signal.normalizedScore}`;
  wrap.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:${isLong?'rgba(0,230,118,0.05)':'rgba(255,68,68,0.05)'};border-bottom:1px solid var(--border)">
      <span style="color:${dc};font-family:var(--font-head);font-weight:700;font-size:14px">${isLong?'⬆ LONG':'⬇ SHORT'}</span>
      <span style="color:${signal.biasColor};font-size:11px;font-family:var(--font-mono)">Score: ${sc}</span>
    </div>
    <div class="trade-level-card" style="border-left:3px solid ${dc}"><div class="tlc-label">ENTRY</div><div class="tlc-price" style="color:${dc}">$${fp(s.entry)}</div><div class="tlc-reason">${s.entryReason}</div></div>
    <div class="trade-level-card" style="border-left:3px solid #ff4444"><div class="tlc-label">STOP LOSS</div><div class="tlc-price" style="color:#ff4444">$${fp(s.sl)}</div><div class="tlc-reason">${s.slReason}</div></div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:1px;background:var(--border)">
      ${[['TP1',s.rr1,s.tp1,s.tp1Reason],['TP2',s.rr2,s.tp2,s.tp2Reason],['TP3',s.rr3,s.tp3,s.tp3Reason]].map(([l,r,p,rs])=>`<div style="background:var(--bg2);padding:8px 6px"><div style="font-size:7px;color:#5a6470;letter-spacing:.1em;text-transform:uppercase;margin-bottom:3px">${l} — ${r}R</div><div style="font-size:11px;color:#00e676;font-family:var(--font-mono);font-weight:600">$${fp(p)}</div><div style="font-size:8px;color:#8892a0;margin-top:2px;line-height:1.5">${rs}</div></div>`).join('')}
    </div>
    <div style="padding:6px 14px;border-bottom:1px solid var(--border);display:flex;gap:16px">
      <span style="font-size:9px;color:#5a6470">ATR: <b style="color:#ffd54f">${analysis.lastATR?'$'+fp(analysis.lastATR):'—'}</b></span>
      <span style="font-size:9px;color:#5a6470">Risk: <b style="color:#ffd54f">${s.riskPct}%</b></span>
    </div>
    <div style="padding:10px 14px;background:rgba(255,68,68,0.04);border-bottom:1px solid rgba(255,68,68,0.12)">
      <div style="font-size:8px;color:#ff9090;letter-spacing:.12em;text-transform:uppercase;margin-bottom:5px">⚠ INVALIDATION</div>
      <div style="font-size:9px;color:#8892a0;line-height:1.6">${s.invalidationReason}</div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:1px;background:var(--border)">
      <div style="background:var(--bg2);padding:10px 12px"><div style="font-size:8px;color:#00e676;letter-spacing:.12em;text-transform:uppercase;margin-bottom:5px">BULL SCENARIO</div><div style="font-size:9px;color:#8892a0;line-height:1.6">${s.bullScenario}</div></div>
      <div style="background:var(--bg2);padding:10px 12px"><div style="font-size:8px;color:#ff4444;letter-spacing:.12em;text-transform:uppercase;margin-bottom:5px">BEAR SCENARIO</div><div style="font-size:9px;color:#8892a0;line-height:1.6">${s.bearScenario}</div></div>
    </div>
    <div style="padding:4px 0">${confTable(signal)}</div>`;
}

function confTable(signal) {
  if (!signal?.scores) return '';
  return `<div><div style="padding:4px 14px;font-size:8px;color:#5a6470;letter-spacing:.12em;text-transform:uppercase;background:var(--bg3);border-bottom:1px solid var(--border)">SMC CONFLUENCE</div>
    ${Object.entries(signal.scores).map(([k,s])=>{const c=s.score>0?'#00e676':s.score<0?'#ff4444':'#5a6470',l=s.score>0?'ALIGNED':s.score<0?'AGAINST':'NEUTRAL';return`<div style="display:flex;align-items:center;justify-content:space-between;padding:4px 14px;border-bottom:1px solid rgba(255,255,255,0.04)"><span style="font-size:9px;color:#8892a0;text-transform:capitalize">${k}</span><span style="font-size:8px;color:${c};letter-spacing:.08em">${l}</span></div>`;}).join('')}
  </div>`;
}

// ── Derivatives panel ─────────────────────────────────────────────
function renderDerivativesPanel(ticker, analysis, oiHistory, fundingHist, takerFlow, premIndex) {
  const fr = ticker?.fundingRate||0, fCol = fr<-0.01?'#00e676':fr>0.05?'#ff4444':'#ffd54f';
  setTC('d-funding', `${fr.toFixed(4)}%`, fCol);
  setText('d-funding-interp', fr<-0.05?'Extreme negative — short squeeze risk HIGH':fr<-0.01?'Negative — shorts paying longs':fr>0.1?'Very high — long liquidation risk':fr>0.03?'Elevated — caution':'Neutral');
  if (premIndex?.nextFundingTime) {
    const ms = premIndex.nextFundingTime-Date.now(), h=Math.floor(ms/3600000), m=Math.floor((ms%3600000)/60000);
    setTC('d-next-funding', ms>0?(h>0?`${h}h ${m}m`:`${m}m`):'Imminent', '#ffd54f');
  }
  if (ticker?.openInterest) { setText('d-oi', fl(ticker.openInterest)); setText('d-oi-usd', `≈ $${fl(ticker.openInterest*ticker.price)}`); }
  if (ticker?.markPrice&&ticker?.indexPrice) {
    const sp = ((ticker.markPrice-ticker.indexPrice)/ticker.indexPrice*100).toFixed(4);
    setTC('d-spread', `${sp}%`, Math.abs(+sp)>0.1?'#ffd54f':'#8892a0');
  }
  if (takerFlow) {
    const {buyRatio,takerBias} = takerFlow, col = takerBias>10?'#00e676':takerBias<-10?'#ff4444':'#8892a0';
    setTC('d-taker-bias', `${takerBias>=0?'+':''}${takerBias.toFixed(1)}%`, col);
    setText('d-taker-buy',  `${(buyRatio*100).toFixed(1)}%`);
    setText('d-taker-sell', `${((1-buyRatio)*100).toFixed(1)}%`);
  }
  // Liq bar
  const liqEl = $('liq-mini');
  if (liqEl && analysis.liqLevels) {
    const { shortLiqs, longLiqs } = analysis.liqLevels, price = analysis.price;
    const items = [...shortLiqs.slice(0,3).map(l=>({...l,side:'short'})), ...longLiqs.slice(0,3).map(l=>({...l,side:'long'}))].sort((a,b)=>b.price-a.price);
    liqEl.innerHTML = `<div style="padding:4px 8px;display:flex;flex-direction:column;gap:2px;height:100%">${items.map(l=>{const pct=((l.price-price)/price*100).toFixed(1),col=l.side==='short'?'#ff4444':'#00e676';return`<div style="display:flex;align-items:center;gap:4px;flex:1"><span style="font-size:7px;color:${col};width:28px;flex-shrink:0">${l.label}</span><div style="flex:1;height:2px;background:rgba(255,255,255,0.06);border-radius:1px"><div style="width:${Math.min(Math.abs(+pct)*8,100)}%;height:100%;background:${col};border-radius:1px"></div></div><span style="font-size:7px;color:#5a6470;width:36px;text-align:right">${pct}%</span></div>`;}).join('')}</div>`;
  }
}

// ── MTF bias table ────────────────────────────────────────────────
function renderMTFBiasTable(rows, activeTF) {
  const el = $('mtf-bias-table'); if (!el||!rows) return;
  const tag = (trend, tf) => {
    if (!trend||trend==='—') return `<span style="color:#5a6470">—</span>`;
    const bull=trend==='bull', bg=bull?'rgba(0,230,118,0.12)':'rgba(255,68,68,0.12)', col=bull?'#00e676':'#ff4444', mark=tf?.toLowerCase()===activeTF?.toLowerCase()?' ◀':'';
    return `<span style="display:inline-block;padding:1px 6px;background:${bg};color:${col};font-size:8px;font-weight:600;letter-spacing:.06em">${trend.toUpperCase()}${mark}</span>`;
  };
  el.innerHTML = `<div class="panel-hd panel-hd-inner"><span class="panel-hd-label">MULTI-TIMEFRAME BIAS</span></div>
    <div class="mtf-table">
      <div class="mtf-header-row"><span class="mtf-col-tf">TF</span><span class="mtf-col-trend">TREND</span><span class="mtf-col-struct">STRUCTURE</span><span class="mtf-col-level">KEY LEVEL</span><span class="mtf-col-dist">DIST%</span></div>
      ${rows.map(r=>{const ls=r.keyLevel?`$${fp(r.keyLevel.price)}`:'—',ds=r.distPct!=null?`${r.distPct>=0?'+':''}${r.distPct.toFixed(2)}%`:'—',dc=r.distPct==null?'#5a6470':r.distPct>=0?'#00e676':'#ff4444';return`<div class="mtf-row"><span class="mtf-col-tf">${r.tf}</span><span class="mtf-col-trend">${tag(r.trend,r.tf)}</span><span class="mtf-col-struct">${r.structure!=='—'?`<span class="tag tag-bos" style="font-size:7px">${r.structure}</span>`:'<span style="color:#5a6470">—</span>'}</span><span class="mtf-col-level">${ls}</span><span class="mtf-col-dist" style="color:${dc}">${ds}</span></div>`;}).join('')}
    </div>`;
}

// ── Mini charts ───────────────────────────────────────────────────
function renderMiniCharts(analysis, oiHistory, fundingHist) {
  const rsiEl = $('rsi-container'), macdEl = $('macd-container');
  if (rsiEl && analysis.rsi)   drawRSI(rsiEl,  analysis.rsi);
  if (macdEl && analysis.macd) drawMACD(macdEl, analysis.macd);
  const fundEl = $('funding-mini');
  if (fundEl && fundingHist?.length) sparkline(fundEl, fundingHist.map(h=>h.rate), '#ffd54f');
  const oiEl = $('oi-mini');
  if (oiEl && oiHistory?.length) sparkline(oiEl, oiHistory.map(o=>o.oi), oiHistory[oiHistory.length-1].oi>oiHistory[0].oi?'#00e676':'#ff4444');
}

function drawRSI(el, rsi) {
  const vals = rsi.filter(v=>v!=null), last = vals[vals.length-1];
  const col = last>70?'#ff4444':last<30?'#00e676':'#a78bfa', W=el.offsetWidth||200, H=90;
  const toY = v => H-((v/100)*(H-6))-3, recent=vals.slice(-100);
  const pts = recent.map((v,i)=>`${((i/(recent.length-1))*W).toFixed(1)},${toY(v).toFixed(1)}`).join(' ');
  el.innerHTML = `<svg width="100%" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><line x1="0" y1="${toY(70)}" x2="${W}" y2="${toY(70)}" stroke="rgba(255,68,68,0.25)" stroke-width="1" stroke-dasharray="3,3"/><line x1="0" y1="${toY(30)}" x2="${W}" y2="${toY(30)}" stroke="rgba(0,230,118,0.25)" stroke-width="1" stroke-dasharray="3,3"/><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.5"/><text x="4" y="10" fill="${col}" font-size="9" font-family="monospace">${last?.toFixed(1)}</text></svg>`;
}

function drawMACD(el, macdData) {
  const hist = macdData.histogram.slice(-80), W=el.offsetWidth||200, H=90;
  const maxV=Math.max(...hist.map(Math.abs))||1, midY=H/2, bW=W/hist.length-0.5;
  const bars = hist.map((v,i)=>{const h=Math.abs(v)/maxV*(midY-4),y=v>=0?midY-h:midY;return`<rect x="${(i*W/hist.length).toFixed(1)}" y="${y.toFixed(1)}" width="${bW.toFixed(1)}" height="${h.toFixed(1)}" fill="${v>=0?'rgba(0,230,118,0.7)':'rgba(255,68,68,0.7)'}"/>`;}).join('');
  el.innerHTML = `<svg width="100%" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${bars}<line x1="0" y1="${midY}" x2="${W}" y2="${midY}" stroke="rgba(255,255,255,0.08)" stroke-width="1"/></svg>`;
}

function sparkline(el, values, color) {
  const v = values.filter(x=>x!=null&&isFinite(x)); if (v.length<2) return;
  const W=el.offsetWidth||120, H=el.offsetHeight||68, min=Math.min(...v), max=Math.max(...v), r=max-min||1;
  const pts = v.map((val,i)=>{const x=(i/(v.length-1))*W,y=H-((val-min)/r*(H-4))-2;return`${x.toFixed(1)},${y.toFixed(1)}`;});
  el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="M${pts[0]} L${pts.join(' L')} L${W},${H} L0,${H} Z" fill="${color}" opacity="0.12"/><polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="1.5"/></svg>`;
}

// ── Chart ─────────────────────────────────────────────────────────
function renderChart(analysis) {
  const el = $('chart-container'); if (!el||!analysis.candles?.length) return;
  try {
    if (!window._atlChart) {
      window._atlChart = LightweightCharts.createChart(el, { layout:{background:{color:'#080b0f'},textColor:'#5a6470',fontSize:11,fontFamily:"'Share Tech Mono', monospace"}, grid:{vertLines:{color:'rgba(255,255,255,0.04)'},horzLines:{color:'rgba(255,255,255,0.04)'}}, crosshair:{mode:LightweightCharts.CrosshairMode.Normal,vertLine:{color:'rgba(0,230,118,0.3)',labelBackgroundColor:'#0d1117'},horzLine:{color:'rgba(0,230,118,0.3)',labelBackgroundColor:'#0d1117'}}, rightPriceScale:{borderColor:'rgba(255,255,255,0.07)',scaleMargins:{top:0.06,bottom:0.06}}, timeScale:{borderColor:'rgba(255,255,255,0.07)',timeVisible:true,secondsVisible:false}, width:el.offsetWidth, height:el.offsetHeight||420 });
      window._atlCS = window._atlChart.addCandlestickSeries({ upColor:'#00e676',downColor:'#ff4444',borderUpColor:'#00e676',borderDownColor:'#ff4444',wickUpColor:'#00e676',wickDownColor:'#ff4444' });
      new ResizeObserver(()=>window._atlChart?.applyOptions({width:el.offsetWidth,height:el.offsetHeight||420})).observe(el);
    }
    window._atlCS.setData(analysis.candles);
    if (window._atlEMAs) window._atlEMAs.forEach(s=>{try{window._atlChart.removeSeries(s);}catch{}});
    if (analysis.emas) {
      const e20=window._atlChart.addLineSeries({color:'rgba(0,230,118,0.7)',lineWidth:1,priceLineVisible:false,lastValueVisible:false});
      const e50=window._atlChart.addLineSeries({color:'rgba(255,213,79,0.6)',lineWidth:1,priceLineVisible:false,lastValueVisible:false});
      const e200=window._atlChart.addLineSeries({color:'rgba(255,68,68,0.6)',lineWidth:1.5,priceLineVisible:false,lastValueVisible:false});
      const toS = arr => analysis.candles.map((c,i)=>arr[i]!=null?{time:c.time,value:arr[i]}:null).filter(Boolean);
      e20.setData(toS(analysis.emas.ema20)); e50.setData(toS(analysis.emas.ema50)); e200.setData(toS(analysis.emas.ema200));
      window._atlEMAs = [e20,e50,e200];
    }
    window._atlChart.timeScale().fitContent();
  } catch(e) { console.warn('Chart error:', e); }
}

// ── Utils ─────────────────────────────────────────────────────────
const fp = p => !p?'0':p>=1000?p.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):p>=1?p.toFixed(4):p.toFixed(6);
const fl = n => n>=1e9?(n/1e9).toFixed(2)+'B':n>=1e6?(n/1e6).toFixed(2)+'M':n>=1e3?(n/1e3).toFixed(2)+'K':(n?.toFixed(2)||'0');
const trunc = (s,n) => s?.length>n?s.slice(0,n)+'…':s||'';
const setText = (id,v) => { const e=$(id); if(e) e.textContent=v; };
const setTC   = (id,v,c) => { const e=$(id); if(!e) return; e.textContent=v; if(c) e.style.color=c; };
function updateLastUpdated() { const e=$('last-updated'); if(e) e.textContent=`Updated ${new Date().toLocaleTimeString()}`; }

// ── Boot ──────────────────────────────────────────────────────────
function boot() {
  document.querySelectorAll('.intel-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.intel-tab').forEach(t=>t.classList.remove('active'));
      document.querySelectorAll('.intel-pane').forEach(p=>p.classList.remove('active'));
      tab.classList.add('active');
      $(`tab-${tab.dataset.tab}`)?.classList.add('active');
    });
  });
  const input=$('tickerInput'), btn=$('analysisBtn'), tfSel=$('tfSelect');
  btn?.addEventListener('click', ()=>runAnalysis(input?.value||''));
  input?.addEventListener('keydown', e=>{if(e.key==='Enter') runAnalysis(input.value);});
  tfSel?.addEventListener('change', ()=>{currentTF=tfSel.value; if(currentSymbol) runAnalysis(currentSymbol);});
  document.querySelectorAll('.tf-pill[data-ticker]').forEach(b=>{
    b.addEventListener('click', ()=>{
      document.querySelectorAll('.tf-pill').forEach(x=>x.classList.remove('active'));
      b.classList.add('active');
      if(input) input.value=b.dataset.ticker;
      runAnalysis(b.dataset.ticker);
    });
  });
  let autoTimer=null;
  const autoBtn=$('autoRefreshBtn'), intSel=$('refreshIntervalSel');
  autoBtn?.addEventListener('click', ()=>{
    if(autoTimer){clearInterval(autoTimer);autoTimer=null;autoBtn.textContent='OFF';autoBtn.className=autoBtn.className.replace('auto-on','auto-off');}
    else{const ms=parseInt(intSel?.value||'60',10)*1000;autoBtn.textContent='ON';autoBtn.className=autoBtn.className.replace('auto-off','auto-on');autoTimer=setInterval(()=>{if(currentSymbol)runAnalysis(currentSymbol);},ms);}
  });
  $('rail-refresh')?.addEventListener('click', ()=>{if(currentSymbol)runAnalysis(currentSymbol);else showError('Enter a symbol first');});
  const tick=()=>{const e=$('atl-clock');if(!e)return;const d=new Date(),h=String(d.getUTCHours()).padStart(2,'0'),m=String(d.getUTCMinutes()).padStart(2,'0'),s=String(d.getUTCSeconds()).padStart(2,'0');e.textContent=`${h}:${m}:${s} UTC`;};
  tick(); setInterval(tick,1000);
  window.__atlSetStatus = state=>{const dot=$('global-status-dot'),text=$('global-status-text');if(dot)dot.className=`status-dot ${state==='live'?'online':state==='loading'?'scanning':''}`;if(text)text.textContent=state==='live'?'LIVE':state==='loading'?'SCANNING':'READY';};
  const swPanel=target=>{document.querySelectorAll('.mpt-btn').forEach(b=>b.classList.toggle('active',b.dataset.panel===target));['panel-deriv','panel-trade'].forEach(id=>{const e=$(id);if(!e)return;e.classList.toggle('mobile-active',id===`panel-${target}`);});if(target==='struct')$('stage-analysis')?.scrollIntoView({behavior:'smooth',block:'start'});};
  document.querySelectorAll('.mpt-btn').forEach(b=>{b.addEventListener('click',()=>swPanel(b.dataset.panel));b.addEventListener('touchend',e=>{e.preventDefault();swPanel(b.dataset.panel);},{passive:false});});
  swPanel('struct');
  window.__atlShowStage=stage=>{['analysis','smc','funding'].forEach(s=>{const e=$(`stage-${s}`);if(e)e.style.display=s===stage?'':'none';const top=$('top-strip');if(top)top.style.display=stage==='analysis'?'':'none';});};
  window.__atl = { analyze: runAnalysis };
  const autoSym=window.__atlAutoSymbol, autoTF=window.__atlAutoTF||'1h';
  if(autoSym){if(input)input.value=autoSym;if(tfSel){tfSel.value=autoTF;currentTF=autoTF;}setTimeout(()=>runAnalysis(autoSym,autoTF),200);}
}
window.addEventListener('DOMContentLoaded', boot);
export { runAnalysis };
