import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from '../server.mjs';
import { COUNTDOWN, DURATION } from '../public/rules.mjs';

async function fixture(t) {
  let time=0;
  const server=createServer(undefined, () => time);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url=`http://127.0.0.1:${server.address().port}`;
  const clients=[];
  t.after(async()=>{
    clients.forEach(c=>c.abort());
    await new Promise(done=>{ server.close(done);server.closeAllConnections(); });
  });
  async function connect() {
    const id=randomBytes(16).toString('hex');
    const connection=new AbortController();
    clients.push(connection);
    const response=await fetch(`${url}/events?id=${id}`, {signal:connection.signal});
    assert.equal(response.status,200);
    const stream=response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer='';
    async function waitFor(check) {
      while(true) {
        while(buffer.includes('\n\n')) {
          const i=buffer.indexOf('\n\n');
          const packet=buffer.slice(0,i);
          buffer=buffer.slice(i+2);
          if (!packet.startsWith('data: ')) continue;
          const msg=JSON.parse(packet.slice(6));
          if (check(msg)) return msg;
        }
        const {done,value}=await stream.read();
        assert.equal(done,false);
        buffer+=value;
      }
    }
    await waitFor(m=>m.type==='home');
    async function post(op,args={}) {
      const result=await fetch(`${url}/action`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,op,round:1,...args})});
      assert.equal(result.status,204);
    }
    return {waitFor,post};
  }
  return {url,connect,advance:n=>time=n};
}

test('actual HTTP streams agree on steering, scoring, final result and rematch', {timeout:6000}, async t=>{
  const {connect,advance}=await fixture(t);
  const a=await connect(), b=await connect();
  await a.post('create');
  const {code}=await a.waitFor(m=>m.type==='waiting');
  await b.post('join',{code});
  const initial=await b.waitFor(m=>m.type==='race');
  assert.equal(initial.seat,1);
  advance(COUNTDOWN+250);
  await Promise.all([a.post('steer',{lane:1}),b.post('steer',{lane:3})]);
  const other=await a.waitFor(m=>m.players?.[1].target===3 && m.players[0].target===1);
  assert.equal(other.seat,0);
  advance(COUNTDOWN+DURATION);
  const finals=await Promise.all([a,b].map(c=>c.waitFor(m=>m.result)));
  assert.equal(finals[0].result.reason,'finish');
  assert.deepEqual(finals[0].result,finals[1].result);
  assert.deepEqual(finals[0].players,finals[1].players);
  await Promise.all([a.post('again'),b.post('again')]);
  assert.equal((await b.waitFor(m=>m.round===2)).players[0].points,0);
  await a.post('leave');
  assert.equal((await b.waitFor(m=>m.alone)).result.winner,1);
});

test('web delivery serves every client dependency and no private project files', {timeout:6000}, async t=>{
  const {url}=await fixture(t);
  const response=await fetch(url);
  const html=await response.text();
  const ids=Array.from(html.matchAll(/\bid="([^"]+)"/g),m=>m[1]);
  assert.equal(ids.length,new Set(ids).size,'DOM identifiers must be unique');
  for(const [,ref] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(ref));
  for (const resource of ['app.mjs','style.css','rules.mjs','flight.mjs','fx.mjs','icons.mjs','audio.mjs','assets/sky.webp','assets/ship_crimson.png','assets/ship_aurora.png','assets/pin.svg','assets/dash.svg',
    ...['start','boost','combo','lead','win'].map(name=>`assets/vo_${name}.mp3`)]) {
    const res=await fetch(`${url}/${resource}`);
    assert.equal(res.status,200,resource);
    assert.ok((await res.arrayBuffer()).byteLength>100);
    if (resource.endsWith('.mp3')) assert.equal(res.headers.get('content-type'),'audio/mpeg');
  }
  for (const file of ['server.mjs','assets/cover.png','lib/lobby.mjs','docs/DESIGN.md']) assert.equal((await fetch(`${url}/${file}`)).status,404);
  assert.equal((await fetch(`${url}/action`, {method:'POST',body:'abc'})).status,415);
  assert.equal((await fetch(`${url}/action`, {method:'POST',body:'not-json',headers:{'Content-Type':'application/json'}})).status,400);
});
