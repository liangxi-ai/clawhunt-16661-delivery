import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const root=new URL('../',import.meta.url);
const text=file=>readFile(new URL(file,root),'utf8');

test('delivery: playable project, structure, design and development history', async()=>{
  const readme=await text('README.md');
  for (const file of ['server.mjs','public/index.html','lib/race.mjs','lib/lobby.mjs','art/paint.py','docs/DESIGN.md','docs/HISTORY.md','docs/RIGHTS.md','ACCEPTANCE.md']) {
    assert.ok((await text(file)).length>200,file);
  }
  assert.match(readme,/交付结构与格式/);
  assert.match(readme,/node server\.mjs/);
  assert.match(await text('docs/HISTORY.md'),/1\.0\.0/);
  assert.match(await text('public/index.html'),/v1\.0\.0/);
});

test('delivery: stated supply is one complete game, not a count of modes', async()=>{
  assert.match(await text('README.md'),/可供量：\*\*1 套\*\*/);
});

test('delivery: traceable packaged media, permissions and no external page resources', async()=>{
  const {assets}=JSON.parse(await text('assets/MANIFEST_MEDIA.json'));
  const paths=assets.map(entry=>entry.path);
  const expected=(await readdir(new URL('assets/',root))).filter(name=>name!=='MANIFEST_MEDIA.json').map(name=>'assets/'+name);
  assert.deepEqual(paths.sort(),[...expected,'cover.svg'].sort());
  for (const a of assets) {
    assert.equal(a.license,'self-generated');
    assert.ok(a.provider && a.kind && a.prompt_summary);
    const bytes=await readFile(new URL(a.path,root));
    assert.ok(bytes.length>100);
    if (a.path.endsWith('.png')) assert.equal(bytes.toString('hex',0,8),'89504e470d0a1a0a');
    if (a.path.endsWith('.webp')) assert.equal(bytes.toString('ascii',8,12),'WEBP');
  }
  const cover=await text('cover.svg');
  assert.match(cover,/viewBox="0 0 1280 720"/);
  assert.doesNotMatch(cover,/<text\b|href="https?:/);
  const rights=await text('docs/RIGHTS.md');
  for(const scope of ['训练','评测','改写','加工','预置','gateway_image']) assert.ok(rights.includes(scope));
  for(const file of ['public/index.html','public/style.css']) assert.doesNotMatch(await text(file),/(?:src=|href=|url\()["']?(?:https?:)?\/\//);
});
