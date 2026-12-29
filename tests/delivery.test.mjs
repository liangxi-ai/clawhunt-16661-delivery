import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

const root=new URL('../',import.meta.url);
const text=file=>readFile(new URL(file,root),'utf8');

test('delivery: playable project, structure, design and development history', async()=>{
  const readme=await text('README.md');
  for (const file of ['server.mjs','public/index.html','lib/race.mjs','lib/lobby.mjs','docs/DESIGN.md','docs/HISTORY.md','docs/QA.md','docs/RIGHTS.md','ACCEPTANCE.md']) {
    assert.ok((await text(file)).length>200,file);
  }
  assert.match(readme,/交付结构与格式/);
  assert.match(readme,/node server\.mjs/);
  assert.match(await text('docs/HISTORY.md'),/2\.0\.0/);
  assert.match(await text('public/index.html'),/v2\.0\.0/);
});

test('delivery: stated supply is one complete game, not a count of modes', async()=>{
  assert.match(await text('README.md'),/可供量：\*\*1 套\*\*/);
});

test('delivery: traceable packaged media, permissions and no external page resources', async()=>{
  const {assets,failed}=JSON.parse(await text('assets/MANIFEST_MEDIA.json'));
  assert.deepEqual(failed, []);
  const paths=assets.map(entry=>entry.path);
  const expected=(await readdir(new URL('assets/',root))).filter(name=>name!=='MANIFEST_MEDIA.json').map(name=>'assets/'+name);
  assert.deepEqual(paths.sort(),expected.sort());
  for (const a of assets) {
    assert.equal(a.license,'self-generated');
    const provider=a.path.endsWith('.mp3') ? 'local_voice' : a.path.endsWith('.svg') ? 'original-art' : 'agnes_ai';
    assert.equal(a.provider, provider, a.path);
    assert.equal(a.kind, provider==='local_voice' ? 'audio' : 'image', a.path);
    assert.ok(a.kind && a.prompt_summary);
    const bytes=await readFile(new URL(a.path,root));
    assert.ok(bytes.length>100);
    if (a.path.endsWith('.png')) assert.equal(bytes.toString('hex',0,8),'89504e470d0a1a0a');
    if (a.path.endsWith('.mp3')) assert.ok(bytes.toString('ascii',0,3)==='ID3' || bytes[0]===0xff, a.path);
  }
  const rights=await text('docs/RIGHTS.md');
  for(const scope of ['训练','评测','改写','加工','商业化','全部图像','文档','全部语音','assets/cover.png','agnes_ai','local_voice','Web Audio']) {
    assert.ok(rights.includes(scope),scope);
  }
  for(const file of ['README.md','docs/HISTORY.md','docs/RIGHTS.md','docs/QA.md','ACCEPTANCE.md','assets/MANIFEST_MEDIA.json']) {
    assert.doesNotMatch(await text(file),/gateway_image|任务预置|上游授权合同|PermissionError|工具启动失败|权限不足|HTTP 403/,file);
  }
  for(const file of ['public/index.html','public/style.css']) assert.doesNotMatch(await text(file),/(?:src=|href=|url\()["']?(?:https?:)?\/\//);
});

test('every packaged asset is used by the page, except the standalone cover', async()=>{
  const code=(await Promise.all(['server.mjs','public/index.html','public/style.css','public/app.mjs','public/flight.mjs'].map(text))).join('\n');
  for (const name of await readdir(new URL('assets/',root))) {
    if (name!=='MANIFEST_MEDIA.json' && name!=='cover.png') assert.ok(code.includes(name),name);
  }
});

test('cover: complete 1280×720 PNG key art', async()=>{
  const png=await readFile(new URL('assets/cover.png',root));
  assert.equal(png.toString('ascii',12,16),'IHDR');
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1280,720]);
  assert.deepEqual([...png.subarray(24,29)],[8,2,0,0,0], '8-bit RGB, non-interlaced');
  const chunks=[];
  for (let i=8;i<png.length;) {
    const length=png.readUInt32BE(i);
    if (png.toString('ascii',i+4,i+8)==='IDAT') chunks.push(png.subarray(i+8,i+8+length));
    i+=length+12;
  }
  const expected=720*(1+1280*3); // filter byte and three channels per scanline
  const raw=inflateSync(Buffer.concat(chunks),{maxOutputLength:expected});
  assert.equal(raw.length,expected);
  assert.ok(new Set(raw).size>200,'image contains more than a flat fill');
});

test('v2 leaves no retired artwork, names or neon styling behind', async()=>{
  assert.deepEqual((await readdir(new URL('assets/',root))).sort(),
    ['MANIFEST_MEDIA.json','cover.png','pin.svg','vo_boost.mp3','vo_combo.mp3','vo_lead.mp3','vo_start.mp3','vo_win.mp3']);
  const pages=(await readdir(new URL('public/',root))).map(name=>'public/'+name);
  for (const file of [...pages,'server.mjs','README.md','ACCEPTANCE.md','docs/DESIGN.md','docs/HISTORY.md','docs/QA.md','docs/RIGHTS.md','assets/MANIFEST_MEDIA.json','assets/pin.svg']) {
    assert.doesNotMatch(await text(file),new RegExp(['霓虹','NEON','ship_(crimson|aurora)','sky\\.webp','dash\\.svg'].join('|'),'i'),file);
  }
  const css=await text('public/style.css');
  assert.doesNotMatch(css,/box-shadow|text-shadow|background-clip/);
  assert.doesNotMatch(await text('assets/pin.svg'),/gradient|filter/i);
  assert.doesNotMatch(await text('public/index.html'),/\p{Extended_Pictographic}/u);
});
