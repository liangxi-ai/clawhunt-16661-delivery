import { DURATION, CAPACITY, LANES, FLIGHT } from './rules.mjs';
import { track } from './flight.mjs';
import { unlock, toggle, soundOn, play, setRacing } from './audio.mjs';

const $ = id => document.getElementById(id);
const canvas = $('flight');
const renderer = track(canvas, redraw);
const modal = $('modal');
const cards = [...document.querySelectorAll('.score')];
const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('');
const stream = new EventSource('/events?id=' + id);
const pilotSrc = ['/assets/ship_crimson.png','/assets/ship_aurora.png'];
let state = { type: 'home' }, online = false, received, toastTimer, waitingAt, lastCount, view, lastMove = 0;
let pendingDirection = 0, hold = 0, heldKey = '', retry;
const STALE_FRAME_MS = 150;
let lastPaint = -Infinity;

function toast(text) {
  clearTimeout(toastTimer);
  $('toast').hidden = false;
  $('toast').textContent = text;
  toastTimer = setTimeout(() => $('toast').hidden = true, 2800);
}

async function send(op, args = {}) {
  if (!online) { toast('正在连接服务器，请稍候'); return; }
  try {
    const response = await fetch('/action', { method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({id, op, round:state.round, ...args}) });
    if (!response.ok) throw Error();
  } catch { toast('操作未送达，请检查连接'); }
}

function badge(connected) {
  online = connected;
  $('network').classList.toggle('on',connected);
  if (!connected) $('online').textContent = '正在重连';
}
stream.onopen = () => badge(true);
stream.onerror = () => {
  badge(false);
  if (view==='waiting') $('elapsed').textContent='连接中断，正在重连';
};
stream.onmessage = event => {
  const msg = JSON.parse(event.data);
  if (msg.type==='presence') { $('online').textContent=`${msg.count} 人在线`; return; }
  if (msg.type==='error') {
    if (view==='enter') $('error').textContent = msg.message;
    else toast(msg.message);
    return;
  }
  const previous = state;
  state = msg;
  received = performance.now();
  if (msg.type==='home') {
    if (previous.type !== 'home') {
      hide(); setRace(false);
      if (previous.type==='race' && !previous.result && !msg.reason && previous.paused) toast('连接超时，对局已结束');
    }
    if (msg.reason) toast(msg.reason);
    return;
  }
  if (msg.type==='waiting') {
    const quick = msg.mode==='quick';
    waitingAt=received-msg.elapsed;
    $('invite').hidden=quick;
    $('copyCode').querySelector('span').textContent=msg.code;
    $('searching').textContent=quick?'正在寻找对手…':'等待好友加入…';
    $('cancel').textContent=quick?'取消匹配':'解散房间';
    show('waiting',quick?'快速匹配':'好友房间');
    return;
  }
  if (previous.type!=='race' || previous.round!==msg.round) {
    hide();setRace(true);renderer.reset();lastCount=null;lastMove=0;
    lastPaint = -Infinity;
    cards.forEach((card, i) => {
      const p = msg.players[i];
      card.hidden=!p;
      if (!p) return;
      card.classList.toggle('me',msg.seat===i);
      card.querySelector('img').src=pilotSrc[i];
      card.querySelector('b').textContent=p.name+(msg.seat===i?' · 我':'');
    });
  }
  msg.players.forEach((p,i) => {
    cards[i].querySelector('strong').textContent=p.points;
    cards[i].classList.toggle('lead',msg.players.length===2 && p.points>msg.players[1-i].points);
  });
  if (msg.result) finish(previous.result);
  // Background tabs may receive snapshots without any animation callbacks.
  else if (received - lastPaint >= STALE_FRAME_MS) draw(received);
};

function show(name, title) {
  view=name;
  for(const panel of modal.querySelectorAll('section,form')) panel.hidden=panel.id!==name;
  $('heading').textContent=title;
  $('dismiss').hidden=name==='waiting' || name==='result';
  if (!modal.open) modal.showModal();
  modal.scrollTop=0;
  clearControls();
}
function hide() {
  view='';
  for(const ribbon of modal.querySelectorAll('.ribbon')) ribbon.remove();
  modal.close();
}
function setRace(flying) {
  $('world').classList.toggle('flying',flying);
  $('game').hidden=$('exit').hidden=!flying;
  $('home').hidden=$('network').hidden=$('help').hidden=flying;
  setRacing(flying);
  clearControls();
}
function finish(wasDone) {
  const {seat,players,result,alone}=state;
  const p=players[seat];
  const solo=players.length===1;
  const title=solo?'练习完成':result.winner===null?'不分胜负':result.winner===seat?'冲线夺冠':'惜败一程';
  $('outcome').textContent=result.reason==='left'?'对手已退出，你赢了！':alone?'对手已离开房间':solo?'完成 60 秒单人竞速':`第 ${state.round} 局 · 比赛结束`;
  $('standings').replaceChildren();
  players.forEach((pilot,i) => {
    const line=document.createElement('div');
    const pic=new Image();pic.src=pilotSrc[i];pic.alt='';
    const points=document.createElement('strong');points.textContent=pilot.points+' 分';
    line.classList.toggle('self',seat===i);
    line.append(pic,pilot.name+(seat===i?' · 我':''),points);
    $('standings').append(line);
  });
  $('stats').textContent=`最高连击 ${p.best}　穿环 ${p.rings}　王冠 ${p.crowns}　触雷 ${p.hits}`;
  $('again').hidden=!!alone;
  $('again').disabled=p.ready;
  $('again').textContent=p.ready?'等待对手确认…':players[1-seat]?.ready?'对手邀你再战':'再来一局';
  if (result.reason==='finish') $('clock').textContent='0:00';
  $('cue').hidden=true;
  setRacing(false);
  show('result',title);
  if (!wasDone) {
    play('finish');
    if (!solo && result.winner===seat && result.reason==='finish') play('win');
    if ((solo || result.winner===seat) && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (let i=0;i<32;i++) {
        const ribbon=document.createElement('i');
        ribbon.className='ribbon';
        ribbon.style.background=['#35e4ff','#ffb238','#8c5cff','#f2fbff'][i%4];
        ribbon.style.left=`${Math.random()*100}%`;
        modal.append(ribbon);
        const fall=ribbon.animate([
          {transform:'translate(0,-32px) rotate(0)'},
          {transform:`translate(${Math.random()*120-60}px,${modal.clientHeight}px) rotate(${360+i*24}deg)`,opacity:0}
        ],{duration:1200+Math.random()*800,delay:Math.random()*550});
        fall.onfinish=()=>ribbon.remove();
      }
    }
  }
}

function clearControls() {
  hold=0;pendingDirection=0;heldKey='';
  clearTimeout(retry);
}
function active() { return online && !modal.open && state.type==='race' && !state.result && !state.paused && state.time>=0; }
function steer(dir) {
  if (!active()) return;
  pendingDirection=dir;
  function step() {
    if (!active() || !pendingDirection) return;
    const p=state.players[state.seat];
    const dt=Math.max(FLIGHT+18-(performance.now()-lastMove),FLIGHT-(state.time-p.moved));
    if (dt>0) { retry=setTimeout(step, Math.max(16,dt));return; }
    const lane=p.target+pendingDirection;
    pendingDirection=0;
    if (lane<0 || lane>=LANES) return;
    lastMove=performance.now();
    play('turn');send('steer',{lane});
  }
  clearTimeout(retry);step();
}
function boost() {
  if (!active()) return;
  const p=state.players[state.seat];
  if (p.boost>state.time) return;
  if (p.charge<CAPACITY) toast(`再穿 ${CAPACITY-p.charge} 个超频环即可冲刺`);
  else send('boost');
}

function frame(now) {
  requestAnimationFrame(frame);
  if (view==='waiting' && online) {
    const sec=Math.max(0,Math.floor((now-waitingAt)/1000));
    $('elapsed').textContent=[Math.floor(sec/60),sec%60].map(n=>String(n).padStart(2,'0')).join(':');
  }
  if (state.type!=='race' || state.result) return;
  if (hold && !pendingDirection && now-lastMove>=FLIGHT) steer(hold);
  draw(now);
}

function redraw() {
  if (state.type!=='race' || state.result) return;
  renderer.resize();
  draw(performance.now(), true);
}

function draw(now, force = false) {
  const {time,paused,players,seat}=state;
  const t=Math.min(DURATION,time+(paused||!online?0:Math.max(0,Math.min(100,now-received))));
  const p=players[seat];
  const count=Math.ceil(-t/1000);
  const secs=Math.ceil((DURATION-Math.max(0,t))/1000);
  const clock=`${Math.floor(secs/60)}:${String(secs%60).padStart(2,'0')}`;
  if ($('clock').textContent!==clock) {
    $('clock').textContent=clock;
    $('clock').classList.toggle('urgent',secs<=10);
  }
  let cue='', hint='';
  if (!online) cue='连接中断，正在重连…';
  else if (paused) cue=`等待对手重连 · ${Math.ceil(paused/1000)} 秒`;
  else if (t<700) {
    cue=count>0?String(count):'出发！';
    hint=count>0?'左右换道 · 穿环蓄能':'';
    if (count!==lastCount) {
      if (count===3) play('start');
      play(count>0?'count':'go');
      lastCount=count;
    }
  }
  $('cue').hidden=!cue;
  $('cue').classList.toggle('count',t<700 && online && !paused);
  for (const [tag,text] of [['strong',cue],['span',hint]]) {
    const line=$('cue').querySelector(tag);
    if (line.textContent!==text) line.textContent=text;
  }
  const ready=p.charge===CAPACITY;
  const remaining=p.boost-Math.max(t,0);
  const caption=remaining>0?`${(remaining/1000).toFixed(1)} 秒`:'超频';
  const label=$('boost').querySelector('span');
  if (label.textContent!==caption) label.textContent=caption;
  $('boost').classList.toggle('ready',ready);
  $('boost').classList.toggle('active',remaining>0);
  [...$('charge').children].forEach((el,i)=>el.classList.toggle('full',i<p.charge));
  if (renderer.paint(state,t,now,force)) lastPaint = now;
}
new ResizeObserver(redraw).observe(canvas);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) redraw();
});
window.addEventListener('resize', redraw);
requestAnimationFrame(frame);

function volume() {
  $('audio').setAttribute('aria-label',soundOn()?'关闭声音':'开启声音');
  $('audio').querySelector('use').setAttribute('href',soundOn()?'#sound':'#mute');
}
volume();
document.addEventListener('click',e=>{
  if(e.target.closest('button') && !e.target.closest('#audio') && !e.target.closest('.controls')) { unlock();play('click'); }
},true);
$('audio').onclick=()=>{toggle();volume();};
$('help').onclick=()=>show('guide','玩法说明');
$('dismiss').onclick=$('gotit').onclick=$('keep').onclick=hide;
$('exit').onclick=()=>{
  $('warning').textContent=state.players.length===1?'本次练习将结束。':'比赛仍在进行，提前退出将判负。';
  show('confirm','退出比赛？');
};
modal.addEventListener('cancel',e=>{e.preventDefault();if (!$('dismiss').hidden) hide();});
for(const name of ['practice','quick','create']) $(name).onclick=()=>send(name);
$('join').onclick=()=>{
  $('code').value='';$('error').textContent='';show('enter','加入房间');$('code').focus();
};
$('code').oninput=()=>{ $('code').value=$('code').value.replace(/\D/g,'');$('error').textContent=''; };
$('enter').onsubmit=e=>{e.preventDefault();send('join',{code:$('code').value});};
$('copyCode').onclick=async()=>{
  try {await navigator.clipboard.writeText(state.code);$('searching').textContent='房间号已复制，等待好友加入…';}
  catch {const r=document.createRange();r.selectNodeContents($('copyCode').querySelector('span'));getSelection().removeAllRanges();getSelection().addRange(r);$('searching').textContent='请手动复制上方房间号';}
};
$('cancel').onclick=$('back').onclick=$('quit').onclick=()=>send('leave');
$('again').onclick=()=>send('again');
$('boost').onclick=boost;
$('left').onclick=()=>steer(-1);$('right').onclick=()=>steer(1);
let drag=null;
canvas.onpointerdown=e=>{ canvas.setPointerCapture(e.pointerId);drag=e.clientX; };
canvas.onpointermove=e=>{
  if (drag==null || Math.abs(e.clientX-drag)<Math.max(22,innerWidth*.047)) return;
  steer(Math.sign(e.clientX-drag));drag=e.clientX;
};
canvas.onlostpointercapture=()=>drag=null;
const keys={ArrowLeft:-1,KeyA:-1,ArrowRight:1,KeyD:1};
window.addEventListener('keydown',e=>{
  if (modal.open || state.type!=='race') return;
  if (e.code==='Escape') { $('exit').click();return; }
  if (!keys[e.code] && e.code!=='Space') return;
  e.preventDefault();
  if (e.repeat) return;
  if (e.code==='Space') boost();
  else {hold=keys[e.code];heldKey=e.code;steer(hold);}
});
window.addEventListener('keyup',e=>{if(e.code===heldKey)hold=0;});
window.addEventListener('blur',clearControls);
