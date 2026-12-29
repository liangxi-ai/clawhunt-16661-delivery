import { DURATION, LEAD, LANES, position } from './rules.mjs';
import { play } from './audio.mjs';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const tips = { lost:'被抢先了', shield:'免疫', storm:'雷击', boost:'冲刺！', split:'平分', crown:'夺冠' };

function shape(c, points) {
  c.beginPath();
  for (const [x,y] of points) c.lineTo(x,y);
  c.closePath();
}
function ellipse(c,x,y,w,h,color) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x,y,w,h,0,0,Math.PI*2);
  c.fill();
}
function gradient(c,start,end,...colors) {
  const g = c.createLinearGradient(0,start,0,end);
  colors.forEach((col,i) => g.addColorStop(i/(colors.length-1),col));
  return g;
}
function item(c,kind,x,y,r,t) {
  c.save();
  c.translate(x,y);
  c.scale(r,r);
  c.lineJoin = 'round';
  c.shadowColor = '#13468166';
  c.shadowOffsetY = 3;
  c.shadowBlur = 6;
  if (kind === 'storm') {
    c.fillStyle = gradient(c,-1,.7,'#9389d5','#504481','#372d6e');
    c.beginPath();
    c.moveTo(-.83,.4);
    c.bezierCurveTo(-1.6,.4,-1.6,-.56,-.76,-.54);
    c.bezierCurveTo(-.65,-1.33,.5,-1.42,.73,-.49);
    c.bezierCurveTo(1.56,-.53,1.56,.42,.82,.42);
    c.closePath();
    c.fill();
    c.strokeStyle = '#382974'; c.lineWidth=.09; c.stroke();
    shape(c,[[0,-.38],[.47,-.38],[.12,.22],[.47,.22],[-.49,1.25],[-.18,.49],[-.54,.49]]);
    c.fillStyle='#ffef60';c.fill();c.stroke();
  } else if (kind === 'ring') {
    c.beginPath(); c.arc(0,0,.89,0,Math.PI*2);
    for (const [width,color] of [[.45,'#096eab'],[.31,'#20e2dd'],[.11,'#dbfff8']]) {
      c.strokeStyle=color;
      c.lineWidth=width; c.stroke();c.shadowBlur=0;c.shadowOffsetY=0;
    }
    shape(c,[[-.33,.22],[0,-.2],[.33,.22]]);
    c.strokeStyle='#048bad';c.lineWidth=.15;c.stroke();
  } else {
    if (kind === 'crown') {
      ellipse(c,0,0,1.44,1.44,'#ff9042a0');
      shape(c,[[-.85,-.83],[-1,-1.69],[-.37,-1.35],[0,-1.95],[.38,-1.35],[.97,-1.69],[.82,-.83]]);
      c.fillStyle='#f75644';c.fill();c.strokeStyle='#ffea61';c.lineWidth=.12;c.stroke();
    }
    c.rotate(Math.sin(t/290 + x)*.15);
    shape(c, Array.from({length:10},(_,i) => {
      const a=i*Math.PI/5, radius=i%2 ? .59 : 1.09;
      return [Math.sin(a)*radius,-Math.cos(a)*radius];
    }));
    c.fillStyle=gradient(c,-1,1,'#ffffac','#ffe737','#ffad22');
    c.strokeStyle='#d86e0c'; c.lineWidth=.2;c.stroke();c.fill();
    c.shadowBlur=0;c.shadowOffsetY=0;c.strokeStyle='#fffaa5';c.lineWidth=.08;c.stroke();
    ellipse(c,-.22,-.26,.13,.13,'#fff');
  }
  c.restore();
}

export function track(canvas, redraw) {
  const c = canvas.getContext('2d');
  const pilots = ['fox','rabbit'].map(name => {
    const image = new Image();
    image.onload = redraw;
    image.src = `/assets/${name}.png`;
    return image;
  });
  let w,h,top,bottom,span,plane,ratio;
  let particles = [], labels = [], played = new Set(), shake = 0, freeze = 0;
  function resize() {
    w = canvas.clientWidth; h = canvas.clientHeight;
    if (!w || !h) return;
    ratio = Math.min(devicePixelRatio,2);
    // Even assigning the same dimensions erases the backing store.
    const width = Math.round(w*ratio), height = Math.round(h*ratio);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    top = h < 540 ? 57 : h < 740 ? 85 : 105;
    span = Math.min(w*.98, h*1.45, 1280);
    plane = Math.min(span / LANES * .97, h * .178, 168);
    const controlsTop = canvas.parentElement.querySelector('.controls').getBoundingClientRect().top;
    bottom = controlsTop - plane*.5 - (h < 540 ? 10 : 18);
  }
  function xAt(lane,z=1) { return w/2 + (lane - 2) * span/LANES * (.48+.52*z); }
  function yAt(z) { return top + z * (bottom-top); }
  function reset() {
    resize();
    played.clear(); particles = []; labels = []; shake=0;freeze=0;
  }
  function burst(x,y,kind,at,count) {
    const colors=kind==='storm'?['#ff777a','#493567','#fff798']:['#ffa125','#ffef58','#fff','#45fff0','#6ab7ff'];
    for (let i=0;i<count;i++) {
      const a=Math.random()*Math.PI*2;
      const speed=.04+Math.random()*.21;
      particles.push({ x, y, at, dx:Math.cos(a)*speed, dy:Math.sin(a)*speed-.08, color:colors[i%colors.length], size:Math.random()*5+2 });
    }
  }
  function paint(state,t,now,force = false) {
    if (!w || !h) resize();
    if (!w || !h || (!force && now < freeze)) return false;
    const {players, seat}=state;
    const local=players[seat];
    const zTime=reduced?0:t;
    c.setTransform(ratio,0,0,ratio,0,0);
    c.clearRect(0,0,w,h);
    if (now < shake) c.translate(Math.cos(now)*4,Math.sin(now*.47)*4);
    const line = (lane,z) => [xAt(lane,z),yAt(z)];
    for (let i=0;i<LANES;i++) {
      shape(c,[line(i-.49,0),line(i+.49,0),line(i+.49,1.12),line(i-.49,1.12)]);
      c.fillStyle=gradient(c,top,yAt(1.12),'#1562bd05',i===local.target?'#00acc677':'#2371c646',i===local.target?'#0c9de49e':'#2265ad75');c.fill();
      c.strokeStyle='#ffffff96';c.lineWidth=1.5;c.stroke();
      c.fillStyle='#fdffff89';
      for(let j=0;j<5;j++) {
        const z=((zTime/2100+j*.2)%1+1)%1;
        shape(c,[line(i-.49,z),line(i-.47,z),line(i-.47,z+.044),line(i-.49,z+.044)]);c.fill();
      }
      ellipse(c,xAt(i),bottom,span/12,plane*.13,i===local.target?'#ffffffcc':'#ffffff6b');
    }
    const progress= Math.max(0,t)/DURATION;
    c.fillStyle='#174a8c40'; c.fillRect(0,0,w,5);
    c.fillStyle='#ffe060'; c.fillRect(0,0,w*progress,5);
    for(const wave of [...state.waves].reverse()) {
      const z=1-(wave.at-t)/LEAD;
      if (z < 0 || z > 1.06) continue;
      c.save();c.globalAlpha=Math.min(1,z*13);
      for(const [lane,kind] of wave.items) item(c,kind,xAt(lane,z),yAt(z),plane*(.136+.109*z),zTime);
      c.restore();
    }
    for(const i of [1-seat,seat]) {
      const p=players[i];if (!p) continue;
      const lane=position(p,t), mine=i===seat, boosting=p.boost>Math.max(0,t);
      const size=plane*(mine ? 1 : .78);
      const shared = players.length===2 && Math.abs(position(players[0],t)-position(players[1],t))<.81;
      const x=xAt(lane)+(shared?(mine ? .13:-.32)*plane:0);
      const y=bottom+(shared&&!mine ? -plane*.38:0);
      c.save();c.translate(x,y);
      if (!mine) c.globalAlpha=.71;
      if (boosting) {
        shape(c,[[-size*.45,0],[0,size*.95],[size*.45,0]]);
        c.fillStyle=gradient(c,0,size,'#fff676','#48fff5','#ffffff00'); c.fill();
        ellipse(c,0,0,size*.55,size*.55,'#4efff775');
        c.strokeStyle='#fffaa1';c.lineWidth=3;c.stroke();
      }
      c.rotate((p.target-lane)*.34 + Math.sin(zTime*.006)*.045);
      c.drawImage(pilots[i],-size/2,-size*.45,size,size*7/9);
      c.restore();
      if (mine) {
        c.font=`900 ${Math.max(12,Math.min(18,w/62))}px system-ui`;
        c.textAlign='center';c.lineWidth=5;c.strokeStyle='#18386e';c.fillStyle='#fffbdf';c.lineJoin='round';
        const label = p.combo>1 ? `连击 ×${p.combo}` : '我';
        c.strokeText(label,x,y+size*.47);c.fillText(label,x,y+size*.47);
      }
    }
    for (const event of state.effects) {
      const key=`${event.at}:${event.kind}`;
      if (event.seat!==seat || played.has(key)) continue;
      played.add(key);
      const { kind,points }=event;
      play(kind,local.combo);
      if (kind==='ring' && local.charge===3 && local.rings===3) play('combo');
      const text = (tips[kind] || '')+(points!==0 ? (points>0?' +':' ')+points : '');
      const x=xAt(position(local,t));
      labels.push({text, x, y:bottom-plane*.56, at:now, bad:kind==='storm' || kind==='lost'});
      if (!reduced) {
        burst(x,bottom,kind,now,kind==='star'?17:38);
        if (kind==='storm') {shake=now+155;freeze=now+46;}
      }
    }
    particles=particles.filter(p=>now-p.at<680);
    for(const p of particles) {
      const age=now-p.at;
      c.globalAlpha=1-age/680;
      ellipse(c,p.x+age*p.dx,p.y+age*p.dy+age*age*.00031,p.size,p.size*.62,p.color);
    }
    labels=labels.filter(l=>now-l.at<720);
    c.textAlign='center'; c.lineJoin='round';
    for(const l of labels) {
      const age=now-l.at;
      c.globalAlpha=Math.min(1,(720-age)/310);
      c.font=`900 ${Math.max(16,plane*.22)*(1+Math.sin(Math.min(1,age/180)*Math.PI)*.25)}px system-ui`;
      c.lineWidth=5;c.strokeStyle='#17336b';c.fillStyle=l.bad?'#ff937a':'#fff289';
      const x=Math.max(57,Math.min(w-57,l.x)),y=l.y-age*.081;
      c.strokeText(l.text,x,y);c.fillText(l.text,x,y);
    }
    c.globalAlpha=1;
    return true;
  }
  return { reset, resize, paint };
}
