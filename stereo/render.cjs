// Usage: node stereo/render.cjs ./stereo-output [source-directory]
// Use --check to test the bundled engine without writing audio.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const S = require('./engine.cjs');

function sourceTracks(source) {
  const files = fs.readdirSync(source, {recursive:true});
  const rec = {};
  for (const k of S.inputs) {
    const found = files.filter(f => path.basename(f) === S.files[k]);
    assert.equal(found.length, 1, '请检查原轨目录中的 '+S.files[k]);
    const bytes = fs.readFileSync(path.resolve(source,found[0]));
    rec[k] = S.parseWav(bytes, S.title[k], k==='mix');
    assert.equal(rec[k].known, k, S.files[k]+' 与本项目原轨不匹配');
  }
  assert.ok(S.check(rec).project);
  return rec;
}

function testEngine(rec) {
  const html = fs.readFileSync(path.join(__dirname,'studio.html'),'utf8');
  const code = fs.readFileSync(path.join(__dirname,'engine.cjs'),'utf8');
  const embedded = html.split('<script id="engine">')[1].split('</script>')[0];
  const norm = str=>str.trim().replace(/\r\n/g,'\n');
  assert.equal(norm(embedded), norm(code), '网页与命令行应使用同一份引擎');
  assert.throws(()=>S.parseWav(Buffer.alloc(44)), /WAV/);
  assert.throws(()=>S.normalizeParams({voice:101}), /100/);
  assert.throws(()=>S.check({...rec, drums:null}), /鼓组/);
  assert.throws(()=>S.check({...rec, drums:rec.bass}), /贝斯/);
  assert.throws(()=>S.check({...rec, bass:{...rec.bass, n:rec.bass.n-1}}), /长度/);
  assert.throws(()=>S.check({...rec, bass:{...rec.bass, rate:44100}}), /采样率/);
  // No timing overrides should apply to a different recording.
  const tiny = Object.fromEntries(['guitar','drums','bass'].map((k,i)=>
    [k,{rate:96000, n:24001, hash:String(i), known:'',x:rec[k].x.slice(0,48002)}]));
  const roundTrip = S.run(tiny);
  assert.equal(roundTrip.report.project,false);
  assert.equal(roundTrip.report.timedSpots,false);
  assert.equal(roundTrip.report.frameSize,8192);
  for(const x of Object.values(tiny))x.x[400]=.9;
  const loud = S.run(tiny);
  assert.ok(loud.report.gain<1 && loud.report.gain>0);
  const mixed = S.parseWav(S.wav(loud.out,'band',96000));
  assert.ok(Math.abs(mixed.x[400]-.891250938)<1e-6);
  // Changing the guitar split alone must not change the source sum.
  const {out,report}=S.run(rec,{voice:0,rescue:0,intro:0,spots:0});
  assert.equal(report.gain,1);
  let worst=0;
  for(let i=0;i<rec.guitar.x.length;i++){
    worst=Math.max(worst,Math.abs(rec.guitar.x[i]-out.lead[i]-out.rhythm[i]),
      Math.abs(rec.drums.x[i]-out.drums[i]),Math.abs(rec.bass.x[i]-out.bass[i]));
  }
  assert.ok(worst<1e-6);
  console.log('分离与回加检查通过，最大浮点误差',worst);
}

function main() {
  const [dest,source]=process.argv.slice(2);
  if(!dest)throw Error('请指定新的输出目录，或使用 --check 运行检查。');
  const files = sourceTracks(source ? path.resolve(source) :
      path.resolve(__dirname,'..','LIVE in KOREA intro'));
  if(dest==='--check')return testEngine(files);
  const folder=path.resolve(dest);
  if(fs.existsSync(folder))throw Error('输出目录已存在，请指定新目录。');
  const {out,report}=S.run(files,S.defaults);
  fs.mkdirSync(folder);
  for(const k of [...S.order,'band']){
    const bytes=S.wav(out,k,report.rate);
    const file=path.join(folder,S.labels[k]+'.wav');
    fs.writeFileSync(file,bytes,{flag:'wx'});
    console.log(file);
  }
  fs.writeFileSync(path.join(folder,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
}

try { main() }
catch(e) { console.error(e.message);process.exitCode=1 }
