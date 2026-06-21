/* Float — credit card wallet prototype
   Real logic: persistence, billing-cycle math, camera capture + OCR (Tesseract.js).
   Privacy: only the last 4 digits of a card are ever stored. */

'use strict';

const STORE_KEY = 'float.cards.v1';
const DAY = 86400000;

/* ---------- state ---------- */
function loadCards(){
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; }
  catch { return []; }
}
function saveCards(cards){ localStorage.setItem(STORE_KEY, JSON.stringify(cards)); }
let CARDS = loadCards();

const BRANDS = {
  HDFC:'linear-gradient(135deg,#0b3d91,#c8102e)',
  ICICI:'linear-gradient(135deg,#ff7a00,#b34700)',
  Axis:'linear-gradient(135deg,#97144d,#5e0d30)',
  SBI:'linear-gradient(135deg,#1a4ea3,#0d2a5c)',
  Amex:'linear-gradient(135deg,#2e77bb,#1c4b78)',
  Kotak:'linear-gradient(135deg,#b3122a,#6e0a1a)',
  'Yes Bank':'linear-gradient(135deg,#1f47a3,#11295f)',
  IndusInd:'linear-gradient(135deg,#7a1f2b,#46111a)',
  Other:'linear-gradient(135deg,#3a4252,#222a36)'
};
function brandChip(bank){ return BRANDS[bank] || BRANDS.Other; }

/* ---------- date math (the real engine) ---------- */
function today(){ const d=new Date(); d.setHours(0,0,0,0); return d; }
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function fmtDate(d){ return d.getDate()+' '+MONTHS[d.getMonth()]; }
function fmtDateY(d){ return d.getDate()+' '+MONTHS[d.getMonth()]+' '+d.getFullYear(); }
function daysInMonth(y,m){ return new Date(y, m+1, 0).getDate(); }

// next date strictly after `from` whose day-of-month == `day` (clamped to month length)
function nextDateWithDay(from, day){
  let y=from.getFullYear(), m=from.getMonth();
  for(let i=0;i<13;i++){
    const dim=daysInMonth(y,m);
    const d=Math.min(day,dim);
    const cand=new Date(y,m,d);
    if(cand>from) return cand;
    m++; if(m>11){m=0;y++;}
  }
  return from;
}
// most recent date on/before `from` whose day-of-month == day
function prevDateWithDay(from, day){
  let y=from.getFullYear(), m=from.getMonth();
  for(let i=0;i<13;i++){
    const dim=daysInMonth(y,m);
    const d=Math.min(day,dim);
    const cand=new Date(y,m,d);
    if(cand<=from) return cand;
    m--; if(m<0){m=11;y--;}
  }
  return from;
}
function diffDays(a,b){ return Math.round((a-b)/DAY); }

/* For a purchase made today: which cycle catches it and when must it be paid. */
function computeCard(c){
  const t=today();
  // statement that will close the cycle holding a purchase made today
  const upcomingStmt = nextDateWithDay(t, c.statementDay);
  const purchaseDue  = nextDateWithDay(upcomingStmt, c.dueDay);
  const freeDays     = diffDays(purchaseDue, t);

  // current open bill (last statement already generated) and its due date
  const lastStmt   = prevDateWithDay(t, c.statementDay);
  const currentDue = nextDateWithDay(lastStmt, c.dueDay);
  const daysToDue  = diffDays(currentDue, t);

  return { ...c, upcomingStmt, purchaseDue, freeDays, lastStmt, currentDue, daysToDue };
}
function computedSorted(){
  return CARDS.map(computeCard).sort((a,b)=>{
    const au=a.outstanding>0, bu=b.outstanding>0;
    if(au!==bu) return au? -1:1;          // unpaid cards first
    if(au) return a.daysToDue-b.daysToDue; // both unpaid: most urgent first
    return b.freeDays-a.freeDays;          // both paid: most float first
  });
}
function bestForPurchase(){
  const arr=CARDS.map(computeCard).sort((a,b)=>b.freeDays-a.freeDays);
  return arr;
}

/* ---------- number / network helpers ---------- */
function luhn(num){
  let s=0, alt=false;
  for(let i=num.length-1;i>=0;i--){
    let n=parseInt(num[i],10);
    if(alt){ n*=2; if(n>9)n-=9; }
    s+=n; alt=!alt;
  }
  return s%10===0;
}
function detectNetwork(num){
  if(/^4/.test(num)) return 'Visa';
  if(/^3[47]/.test(num)) return 'Amex';
  if(/^(5[1-5]|2[2-7])/.test(num)) return 'Mastercard';
  if(/^(60|65|81|82|508|353|356)/.test(num)) return 'RuPay';
  if(/^(36|38|30|6011)/.test(num)) return 'Diners/Discover';
  return 'Card';
}
function inr(n){ return '₹'+Math.round(n).toLocaleString('en-IN'); }

/* ---------- navigation ---------- */
function go(id){
  document.querySelectorAll('.screen').forEach(s=>s.classList.remove('active'));
  const el=document.getElementById(id); el.classList.add('active'); el.scrollTop=0;
  document.querySelectorAll('.nav button').forEach(b=>b.classList.remove('active'));
  const map={home:'nav-home',purchase:'nav-purchase',add:'nav-add',detail:'nav-home'};
  const nb=document.getElementById(map[id]); if(nb) nb.classList.add('active');
  if(id!=='add') stopCamera();
  if(id==='home') renderHome();
  if(id==='purchase') renderPurchase();
}
function toast(msg){
  const t=document.getElementById('toast'); t.textContent=msg; t.classList.add('show');
  clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove('show'),2200);
}

/* ---------- render: HOME ---------- */
function renderHome(){
  const wrap=document.getElementById('home-body');
  if(CARDS.length===0){
    wrap.innerHTML=`
      <div class="empty">
        <div class="mk"></div>
        <h2>No cards yet</h2>
        <p>Add your credit cards and Float tells you which one to swipe for the longest interest-free runway.</p>
        <button class="btn" style="max-width:220px;margin:0 auto" onclick="go('add')">Add your first card</button>
      </div>`;
    return;
  }
  const cards=computedSorted();
  const best=bestForPurchase()[0];
  const urgent=cards.find(c=>c.outstanding>0 && c.daysToDue>=0 && c.daysToDue<=3);

  let html='';
  if(urgent){
    html+=`<div class="remind"><div class="ic">!</div><div class="txt">
      <b>${urgent.bank} ${urgent.network}</b> bill of ${inr(urgent.outstanding)} is due in
      <b>${urgent.daysToDue} day${urgent.daysToDue===1?'':'s'}</b> (${fmtDate(urgent.currentDue)}).
      Pay in full to stay interest-free.</div></div>`;
  }

  html+=`<div class="hero"><div class="glow"></div>
    <div class="tag">Recommended to swipe</div>
    <div class="bigrow"><div class="days">${best.freeDays}</div>
      <div class="dlabel">interest-free days on a purchase today</div></div>
    <div class="who"><div class="nm"><span class="brandchip" style="background:${brandChip(best.bank)}"></span>${best.bank} ${best.network} · ${best.last4}</div>
      <div class="free">₹0 if paid by ${fmtDate(best.purchaseDue)}</div></div></div>`;

  html+=`<div class="section-label"><div class="eyebrow">All cards</div><div class="count">by due date</div></div>`;

  cards.forEach(c=>{
    const pill = c.outstanding>0
      ? (c.daysToDue<=3 ? `<div class="pill soon">Due in ${Math.max(c.daysToDue,0)} day${c.daysToDue===1?'':'s'}</div>`
                        : `<div class="pill due">Due ${fmtDate(c.currentDue)}</div>`)
      : `<div class="pill clear">Nothing due</div>`;
    const pos=Math.min(Math.max(diffDays(today(),c.lastStmt)/diffDays(c.currentDue,c.lastStmt),0),1)*100;
    const fillW=Math.min(Math.max(diffDays(c.currentDue,today())/Math.max(diffDays(c.currentDue,c.lastStmt),1),0),1)*100;
    const isBest=c.id===best.id;
    html+=`<div class="ccard" onclick="openDetail('${c.id}')">
      <div class="top"><div>
        <div class="name"><span class="brandchip" style="background:${brandChip(c.bank)}"></span>${c.bank} ${c.network}</div>
        <div class="last4">•••• ${c.last4}</div></div>${pill}</div>
      <div class="runway">
        <div class="track"><div class="fill" style="width:${fillW}%"></div><div class="today" style="left:${pos}%"></div></div>
        <div class="ends"><span>${fmtDate(c.lastStmt)} stmt</span><span>${fmtDate(c.currentDue)} due</span></div>
        <div class="meta"><span class="amt">${c.outstanding>0?inr(c.outstanding)+' outstanding':'₹0 outstanding'}</span>
          <span class="freed" style="${isBest?'color:var(--accent-deep)':''}">${c.freeDays}<small> free days if you buy today</small></span></div>
      </div></div>`;
  });

  html+=`<div class="footnote"><span class="ic">↪</span><span>“Free days” = how long until you must pay for a purchase made today. Pay in full by then and you’re charged nothing — on any card.</span></div>`;
  wrap.innerHTML=html;
}

/* ---------- render: PURCHASE ---------- */
let purchaseAmt=10000;
function renderPurchase(){
  const wrap=document.getElementById('purchase-body');
  if(CARDS.length<1){
    wrap.innerHTML=`<div class="empty"><div class="mk"></div><h2>Add a card first</h2>
      <p>Once you’ve added cards, enter an amount and Float picks the one that buys you the most time.</p>
      <button class="btn" style="max-width:220px;margin:0 auto" onclick="go('add')">Add a card</button></div>`;
    return;
  }
  const ranked=bestForPurchase();
  const best=ranked[0];
  const worst=ranked[ranked.length-1];
  const extra=best.freeDays-worst.freeDays;
  const monthlyRate=(best.apr||42)/12/100;
  const condInterest=purchaseAmt*monthlyRate;
  const floatVal=purchaseAmt*0.07*extra/365;

  let rows='';
  ranked.forEach((c,i)=>{
    rows+=`<div class="row ${i===0?'best':''}">
      <div class="nm"><span class="brandchip" style="background:${brandChip(c.bank)}"></span>${c.bank} ${c.network}</div>
      <div class="free">${c.freeDays}<small>free days · due ${fmtDate(c.purchaseDue)}</small></div></div>`;
  });

  const chips=[2500,10000,35000,80000].map(v=>
    `<div class="chip ${v===purchaseAmt?'on':''}" onclick="setAmt(${v})">${inr(v)}</div>`).join('');

  wrap.innerHTML=`
    <div class="field"><label>Purchase amount</label>
      <div class="amount-in"><span class="rs">₹</span>
        <input id="amt" inputmode="numeric" value="${purchaseAmt.toLocaleString('en-IN')}" oninput="onAmt(this.value)"></div>
      <div class="chips">${chips}</div></div>

    <div class="rec"><div class="glow"></div>
      <div class="tag">Use this card</div>
      <div class="nm"><span class="brandchip" style="background:${brandChip(best.bank)}"></span>${best.bank} ${best.network} · ${best.last4}</div>
      <div class="big"><div class="n">${best.freeDays}</div><small>interest-free days — the longest of your cards today</small></div>
      <div class="zero">✓ ₹0 interest if you pay by ${fmtDateY(best.purchaseDue)}</div>
      <div class="cond">If you can’t pay in full: about <b id="cond-amt">${inr(condInterest)}</b>/month at this card’s rate (${(best.apr||42)}% p.a.). Choosing a card never lowers that rate — only paying in full avoids it.</div></div>

    <div class="section-label"><div class="eyebrow">All your cards, ranked</div></div>
    <div class="cmp">${rows}</div>

    <div class="footnote"><span class="ic">≈</span><span id="floatnote">${extra>0
      ? `Holding ${inr(purchaseAmt)} for the extra ${extra} day${extra===1?'':'s'} this card buys is worth about ${inr(floatVal)} in a liquid fund — small, but free. The real win is never paying interest.`
      : `All your cards give the same runway for a purchase today.`}</span></div>`;
}
function setAmt(v){ purchaseAmt=v; renderPurchase(); }
function onAmt(val){
  const v=parseInt((val||'').replace(/[^0-9]/g,''))||0;
  purchaseAmt=v;
  const inp=document.getElementById('amt');
  inp.value=v?v.toLocaleString('en-IN'):'';
  // update only amount-dependent figures (keeps input focus)
  const ranked=bestForPurchase();
  const best=ranked[0], worst=ranked[ranked.length-1];
  const extra=best.freeDays-worst.freeDays;
  const cond=v*((best.apr||42)/12/100);
  const fv=v*0.07*extra/365;
  const cEl=document.getElementById('cond-amt'); if(cEl) cEl.textContent=inr(cond);
  const fEl=document.getElementById('floatnote');
  if(fEl) fEl.textContent = extra>0
    ? `Holding ${inr(v)} for the extra ${extra} day${extra===1?'':'s'} this card buys is worth about ${inr(fv)} in a liquid fund — small, but free. The real win is never paying interest.`
    : `All your cards give the same runway for a purchase today.`;
  document.querySelectorAll('#purchase .chip').forEach(c=>
    c.classList.toggle('on', parseInt(c.textContent.replace(/[^0-9]/g,''))===v));
}

/* ---------- render: DETAIL ---------- */
let detailId=null;
function openDetail(id){
  detailId=id;
  const c=computeCard(CARDS.find(x=>x.id===id));
  const t=today();
  const total=Math.max(diffDays(c.purchaseDue,c.upcomingStmt)+diffDays(c.upcomingStmt,prevDateWithDay(t,c.statementDay)),1);
  const winStart=prevDateWithDay(t,c.statementDay);
  const span=Math.max(diffDays(c.currentDue,winStart),1);
  const todayPct=Math.min(Math.max(diffDays(t,winStart)/span,0),1)*100;
  const windowPct=Math.min(Math.max(diffDays(c.currentDue,t)/span,0),1)*100;

  document.getElementById('detail-body').innerHTML=`
    <button class="backbtn" onclick="go('home')">← All cards</button>
    <div class="detail-card"><div class="glow"></div>
      <div class="nm"><span class="brandchip" style="background:${brandChip(c.bank)}"></span>${c.bank} ${c.network}</div>
      <div class="l4">•••• •••• •••• ${c.last4}</div>
      <div class="ofree"><div class="lab">If you buy today</div>
        <div class="n">${c.freeDays} <small>interest-free days · due ${fmtDate(c.purchaseDue)}</small></div></div></div>

    <div class="timeline"><div class="lab">This card’s current cycle</div>
      <div class="tl-track">
        <div class="tl-window" id="d-window"></div>
        <div class="tl-node soft" style="left:0%"><div class="tl-cap" style="left:0%"><div class="d">${fmtDate(winStart)}</div><div class="t">Statement</div></div></div>
        <div class="tl-node" style="left:100%"><div class="tl-cap" style="left:0%"><div class="d">${fmtDate(c.currentDue)}</div><div class="t">Bill due</div></div></div>
        <div class="tl-today" style="left:${todayPct}%"><div class="dot"></div><div class="lbl">Today</div></div>
      </div></div>

    <div class="detail-rows">
      <div class="r"><span class="k">Statement day</span><span class="v">${ordinal(c.statementDay)} of month</span></div>
      <div class="r"><span class="k">Payment due day</span><span class="v">${ordinal(c.dueDay)} of month</span></div>
      <div class="r"><span class="k">Current outstanding</span><span class="v">${c.outstanding>0?inr(c.outstanding):'₹0'}</span></div>
      <div class="r"><span class="k">This bill due</span><span class="v ${c.daysToDue<=3&&c.outstanding>0?'alert':''}">${c.outstanding>0?fmtDateY(c.currentDue):'Nothing due'}</span></div>
      <div class="r"><span class="k">Interest rate if unpaid</span><span class="v">${(c.apr||42)}% p.a.</span></div>
    </div>

    <button class="btn danger" onclick="deleteCard('${c.id}')">Remove card</button>`;
  go('detail');
  const w=document.getElementById('d-window'); if(w){ w.style.width='0'; setTimeout(()=>w.style.width=windowPct+'%',60); }
}
function ordinal(n){ const s=['th','st','nd','rd'], v=n%100; return n+(s[(v-20)%10]||s[v]||s[0]); }
function deleteCard(id){
  CARDS=CARDS.filter(c=>c.id!==id); saveCards(CARDS); toast('Card removed'); go('home');
}

/* ---------- CAMERA + OCR ---------- */
let stream=null;
async function startCamera(){
  const vp=document.getElementById('viewport');
  setScanStatus('Starting camera…');
  try{
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}});
    const v=document.getElementById('cam'); v.srcObject=stream; await v.play();
    v.style.display='block';
    document.getElementById('ph').style.display='none';
    document.getElementById('still').style.display='none';
    setScanStatus('Line the card up inside the frame, then Capture.');
    document.getElementById('btn-capture').style.display='block';
    document.getElementById('btn-start').textContent='Restart camera';
  }catch(e){
    setScanStatus('Camera unavailable here — use “Upload a photo” below. (Camera needs https or localhost.)');
  }
}
function stopCamera(){ if(stream){ stream.getTracks().forEach(t=>t.stop()); stream=null; } }

function captureFrame(){
  const v=document.getElementById('cam');
  if(!v.videoWidth){ setScanStatus('Camera not ready yet.'); return; }
  const cv=document.getElementById('frame');
  cv.width=v.videoWidth; cv.height=v.videoHeight;
  cv.getContext('2d').drawImage(v,0,0);
  showStill(cv.toDataURL('image/png'));
  runOCR(cv);
}
function showStill(dataUrl){
  const img=document.getElementById('still');
  img.src=dataUrl; img.style.display='block';
  document.getElementById('cam').style.display='none';
  document.getElementById('ph').style.display='none';
}
function onFile(input){
  const f=input.files&&input.files[0]; if(!f) return;
  const img=new Image();
  img.onload=()=>{
    const cv=document.getElementById('frame');
    cv.width=img.naturalWidth; cv.height=img.naturalHeight;
    cv.getContext('2d').drawImage(img,0,0);
    showStill(cv.toDataURL('image/png'));
    runOCR(cv);
  };
  img.src=URL.createObjectURL(f);
}

async function runOCR(canvas){
  setScanStatus('Reading card…', true);
  if(typeof Tesseract==='undefined'){
    setScanStatus('OCR engine not loaded (no internet?). Enter details manually below.');
    showConfirm({}); return;
  }
  try{
    const { data:{ text } } = await Tesseract.recognize(canvas,'eng');
    const parsed=parseCardText(text);
    setScanStatus(parsed.number?'Card read — check the details below.':'Couldn’t read the number clearly — fill it in below.');
    showConfirm(parsed);
  }catch(e){
    setScanStatus('OCR failed — enter details manually below.');
    showConfirm({});
  }
}
function parseCardText(text){
  const out={};
  const digits=text.replace(/[^0-9\s]/g,' ');
  // 13–19 digit run, possibly spaced in groups
  const m=digits.match(/(?:\d[ ]?){13,19}/g);
  if(m){
    const cands=m.map(s=>s.replace(/\s/g,'')).filter(s=>s.length>=13&&s.length<=19);
    const valid=cands.find(luhn)||cands[0];
    if(valid){ out.number=valid; out.last4=valid.slice(-4); out.network=detectNetwork(valid); }
  }
  const exp=text.match(/(0[1-9]|1[0-2])\s*[\/\-]\s*(\d{2})/);
  if(exp) out.expiry=exp[1]+'/'+exp[2];
  const nameLine=text.split('\n').map(l=>l.trim())
    .find(l=>/^[A-Z][A-Z .]{4,30}$/.test(l) && /\s/.test(l) && !/\d/.test(l));
  if(nameLine) out.name=nameLine;
  return out;
}

function setScanStatus(msg, work){
  const s=document.getElementById('scan-status');
  s.textContent=msg; s.classList.toggle('work',!!work);
}

/* ---------- confirm + save ---------- */
function showConfirm(parsed){
  const form=document.getElementById('confirm');
  form.style.display='block';
  document.getElementById('f-network').value=parsed.network||'Card';
  document.getElementById('f-last4').value=parsed.last4||'';
  form.scrollIntoView({behavior:'smooth',block:'start'});
}
function manualEntry(){ stopCamera(); showConfirm({}); setScanStatus('Enter the card details below.'); }

function saveCard(){
  const last4=document.getElementById('f-last4').value.replace(/[^0-9]/g,'').slice(-4);
  const bank=document.getElementById('f-bank').value;
  const network=document.getElementById('f-network').value||'Card';
  const statementDay=parseInt(document.getElementById('f-stmt').value)||1;
  const dueDay=parseInt(document.getElementById('f-due').value)||1;
  const apr=parseInt(document.getElementById('f-apr').value)||42;
  const outstanding=parseInt((document.getElementById('f-out').value||'').replace(/[^0-9]/g,''))||0;

  if(last4.length<4){ toast('Enter the last 4 digits'); return; }
  if(statementDay<1||statementDay>31||dueDay<1||dueDay>31){ toast('Check the dates'); return; }

  CARDS.push({
    id:'c'+Date.now().toString(36),
    bank, network, last4, statementDay, dueDay, apr, outstanding,
    createdAt:Date.now()
  });
  saveCards(CARDS);
  // reset add screen
  document.getElementById('confirm').style.display='none';
  document.getElementById('still').style.display='none';
  document.getElementById('ph').style.display='flex';
  document.getElementById('btn-capture').style.display='none';
  setScanStatus('');
  toast('Card added · only last 4 stored');
  go('home');
}

/* ---------- seed demo (optional, first run only) ---------- */
function seedDemo(){
  CARDS=[
    {id:'cdemo1',bank:'HDFC',network:'Visa',last4:'4821',statementDay:18,dueDay:8,apr:43,outstanding:24500,createdAt:Date.now()},
    {id:'cdemo2',bank:'ICICI',network:'Visa',last4:'7702',statementDay:2,dueDay:22,apr:42,outstanding:8200,createdAt:Date.now()},
    {id:'cdemo3',bank:'Axis',network:'Mastercard',last4:'5390',statementDay:28,dueDay:17,apr:41,outstanding:0,createdAt:Date.now()}
  ];
  saveCards(CARDS); toast('Loaded 3 demo cards'); go('home');
}

/* ---------- boot ---------- */
document.addEventListener('DOMContentLoaded',()=>{
  const now=new Date();
  document.getElementById('sb-date').textContent=
    ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][now.getDay()]+' '+now.getDate()+' '+MONTHS[now.getMonth()];
  renderHome();
});
window.go=go; window.openDetail=openDetail; window.setAmt=setAmt; window.onAmt=onAmt;
window.startCamera=startCamera; window.captureFrame=captureFrame; window.onFile=onFile;
window.manualEntry=manualEntry; window.saveCard=saveCard; window.deleteCard=deleteCard; window.seedDemo=seedDemo;
