/**
 * Takes a tuning session with the clinic's microscope: about 1000 photos of
 * one head, by area and by zoom, plus a ruler at each zoom (the only exact
 * way to know how many millimetres a photo shows).
 *
 *   node scripts/capture-hair-session.mjs [folder] [--port 3210]
 *
 * Opens nothing by itself: go to http://localhost:3210 in Chrome or Edge.
 * Close DinoCapture first, only one program can hold the camera.
 *
 * Default folder: test-data/hair-scope/session3 (git-ignored). The photos are
 * of a person's scalp: they stay on this computer and are never committed or
 * uploaded. The page is served to this computer only.
 *
 * Writes <phase>_<n>.png (lossless) and frames.csv
 * (n,phase,focus,width,height,device,time,area,zoom), which
 * scripts/evaluate-hair-real.ts reads. Stop and start again at any time: it
 * continues from what is in the folder.
 */
import http from 'node:http';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const argv = process.argv.slice(2);
const portAt = argv.indexOf('--port');
const PORT = portAt >= 0 ? Number(argv[portAt + 1]) : 3210;
const dir = resolve(argv.find((a, i) => !a.startsWith('--') && (portAt < 0 || i !== portAt + 1)) ?? 'test-data/hair-scope/session3');
const csv = join(dir, 'frames.csv');
const HEADER = 'n,phase,focus,width,height,device,time,area,zoom\n';

/** Every step of the session. `repeat`: lift the scope and put it back on the same spot (how much do results vary?). */
const AREAS = [
  ['hairline', 'مقدمة الشعر (خط الشعر)'],
  ['frontal', 'أعلى الجبهة من الأمام'],
  ['mid', 'منتصف الرأس'],
  ['vertex', 'قمة الرأس'],
  ['crown', 'التاج (الدوّامة من الخلف)'],
  ['temples', 'الجانبان فوق الأذن'],
  ['occipital', 'مؤخرة الرأس'],
];
const STEPS = [
  { area: 'ruler', zoom: 50, target: 10, ar: 'مسطرة: صوّر خطوط الملليمتر والعدسة تلمس المسطرة', every: 700 },
  ...AREAS.map(([area, ar]) => ({ area, zoom: 50, target: 100, ar, every: 250 })),
  { area: 'repeat', zoom: 50, target: 60, ar: 'نفس النقطة: ارفع الميكروسكوب وأعده على نفس المكان كل مرة', every: 1000 },
  { area: 'ruler', zoom: 200, target: 10, ar: 'مسطرة على 200×: صوّر خطوط الملليمتر', every: 700 },
  ...AREAS.map(([area, ar]) => ({ area, zoom: 200, target: 32, ar, every: 250 })),
].map((s) => ({ ...s, phase: `${s.area}-${s.zoom}x` }));
const phases = new Map(STEPS.map((s) => [s.phase, s]));

mkdirSync(dir, { recursive: true });
if (!existsSync(csv)) writeFileSync(csv, HEADER);
else if (!readFileSync(csv, 'utf8').startsWith(HEADER.trim())) {
  console.error(`${csv} is from another kind of session. Give a new folder.`);
  process.exit(1);
}
const counts = {};
let last = 0;
for (const line of readFileSync(csv, 'utf8').split('\n').slice(1)) {
  const [n, phase] = line.split(',');
  if (!n || !phase) continue;
  last = Math.max(last, Number(n));
  counts[phase] = (counts[phase] ?? 0) + 1;
}

const PAGE = String.raw`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>تصوير الشعر</title>
<style>
body{margin:0;font:18px/1.6 system-ui,sans-serif;background:#0b1b2e;color:#fff}
main{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:20px;padding:20px}
video{width:100%;background:#000;border-radius:14px;outline:6px solid #555}
video.good{outline-color:#22c55e}video.bad{outline-color:#f59e0b}
h1{font-size:28px;margin:0 0 4px}button,select{font:inherit;padding:12px 18px;border-radius:12px;border:0;cursor:pointer}
#go{background:#22c55e;color:#04210f;font-weight:700;font-size:22px;width:100%}#go.on{background:#ef4444;color:#fff}
ol{margin:16px 0 0;padding:0;list-style:none;font-size:15px;max-height:52vh;overflow:auto}
li{display:flex;justify-content:space-between;padding:5px 10px;border-radius:8px;cursor:pointer}li.now{background:#1d4ed8}li.done{opacity:.55}
#n{font-size:40px;font-weight:800}.row{display:flex;gap:12px;align-items:center;margin:12px 0;flex-wrap:wrap}#msg{color:#fde68a;min-height:1.6em}
</style><main><section>
<h1 id="title"></h1><div>اضبط العجلة على <b id="zoom" dir="ltr"></b></div>
<div class="row"><span id="n" dir="ltr"></span><span id="hint"></span></div>
<video id="v" autoplay muted playsinline></video><div id="msg"></div>
</section><aside><button id="go">ابدأ</button><div class="row"><select id="cam" aria-label="الكاميرا"></select></div>
<div>الإجمالي: <b id="total" dir="ltr"></b></div><ol id="steps"></ol></aside></main>
<script>
const STEPS=__STEPS__;let counts=__COUNTS__;const $=(i)=>document.getElementById(i);
let at=Math.max(0,STEPS.findIndex(s=>(counts[s.phase]||0)<s.target)),on=false,busy=false,lastSmall=null,lastAt=0,prev=null,peak=0;
const full=document.createElement('canvas'),small=document.createElement('canvas');small.width=200;small.height=150;
const sx=small.getContext('2d',{willReadFrequently:true});
function draw(){const s=STEPS[at];$('title').textContent=s.ar;$('zoom').textContent=s.zoom+'×';$('n').textContent=(counts[s.phase]||0)+' / '+s.target;
 $('total').textContent=STEPS.reduce((a,x)=>a+(counts[x.phase]||0),0)+' / '+STEPS.reduce((a,x)=>a+x.target,0);
 $('go').textContent=on?'إيقاف':'ابدأ';$('go').classList.toggle('on',on);
 $('steps').replaceChildren(...STEPS.map((x,i)=>{const li=document.createElement('li');const c=counts[x.phase]||0;li.className=(i===at?'now ':'')+(c>=x.target?'done':'');
  const a=document.createElement('span');a.textContent=x.ar.split(':')[0]+' '+x.zoom+'×';const b=document.createElement('span');b.dir='ltr';b.textContent=c+'/'+x.target;li.append(a,b);li.onclick=()=>{at=i;on=false;reset();draw()};return li}))}
let zoomNow=0;
// The sharpest view so far is kept between areas at one zoom; a new zoom looks different and starts again.
function reset(){lastSmall=null;prev=null;if(STEPS[at].zoom!==zoomNow){zoomNow=STEPS[at].zoom;peak=0}}
async function open(id){const old=$('v').srcObject;old&&old.getTracks().forEach(t=>t.stop());
 const st=await navigator.mediaDevices.getUserMedia({video:{...(id?{deviceId:{exact:id}}:{}),width:{ideal:1280},height:{ideal:960}}});$('v').srcObject=st;await $('v').play();return st}
async function cams(){return (await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput')}
async function start(){try{await open();let l=await cams();const dino=l.find(d=>/dino[\s-]?lite/i.test(d.label));if(dino)await open(dino.deviceId);
 const cur=$('v').srcObject.getVideoTracks()[0].getSettings().deviceId;$('cam').replaceChildren(...l.map(d=>new Option(d.label||'camera',d.deviceId,false,d.deviceId===cur)));
 $('msg').textContent=dino?'':'لم أجد Dino-Lite. وصّله أو اختر الكاميرا من القائمة.'}
 catch(e){$('msg').textContent='الكاميرا لا تعمل. أغلق DinoCapture ثم أعد تحميل الصفحة. ('+e.name+')'}}
$('cam').onchange=()=>open($('cam').value).catch(e=>$('msg').textContent=e.message);
$('go').onclick=()=>{on=!on;reset();draw()};
document.onkeydown=(e)=>{if(e.code==='Space'&&e.target.tagName!=='BUTTON'&&e.target.tagName!=='SELECT'){e.preventDefault();$('go').click()}};
function look(){const v=$('v');sx.drawImage(v,0,0,200,150);const d=sx.getImageData(0,0,200,150).data,g=new Float32Array(30000);
 for(let i=0;i<30000;i++)g[i]=.299*d[i*4]+.587*d[i*4+1]+.114*d[i*4+2];let s=0,q=0,c=0;
 for(let y=1;y<149;y++)for(let x=1;x<199;x++){const i=y*200+x,l=4*g[i]-g[i-1]-g[i+1]-g[i-200]-g[i+200];s+=l;q+=l*l;c++}return{g,focus:q/c-(s/c)**2}}
const diff=(a,b)=>{let s=0;for(let i=0;i<a.length;i+=3)s+=Math.abs(a[i]-b[i]);return s/(a.length/3)};
async function tick(){const v=$('v'),s=STEPS[at];if(!v.videoWidth||busy)return;const {g,focus}=look();
 const still=prev&&diff(g,prev)<9;prev=g;peak=Math.max(peak*.995,focus);const sharp=focus>=.45*peak&&focus>15;const fresh=s.area==='ruler'||!lastSmall||diff(g,lastSmall)>=6;
 v.className=sharp&&still?'good':'bad';$('hint').textContent=!on?'اضغط ابدأ (أو المسافة)':!sharp?'غير واضحة: لفّ العجلة قليلًا':!still?'ثبّت يدك لحظة':!fresh?(s.area==='repeat'?'ارفعه وأعده على نفس المكان':'حرّكه إلى مكان جديد'):'تمام';
 if(!on||!sharp||!still||!fresh||performance.now()-lastAt<s.every)return;busy=true;
 try{full.width=v.videoWidth;full.height=v.videoHeight;full.getContext('2d').drawImage(v,0,0);const blob=await new Promise(r=>full.toBlob(r,'image/png'));
  const label=v.srcObject.getVideoTracks()[0].label;const r=await fetch('/frame?'+new URLSearchParams({phase:s.phase,focus:Math.round(focus),w:full.width,h:full.height,device:label}),{method:'POST',headers:{'content-type':'image/png'},body:blob});
  if(!r.ok)throw new Error(await r.text());counts=await r.json();lastSmall=g;lastAt=performance.now();$('msg').textContent='';
  if((counts[s.phase]||0)>=s.target){on=false;const nx=STEPS.findIndex(x=>(counts[x.phase]||0)<x.target);if(nx>=0)at=nx;else $('msg').textContent='خلصنا، شكرًا!';reset()}draw()}
 catch(e){on=false;$('msg').textContent='لم تُحفظ الصورة: '+e.message;draw()}finally{busy=false}}
setInterval(tick,120);draw();start();
</script></html>`;

const clean = (v) => String(v ?? '').replace(/[^\p{L}\p{N} ().:_-]/gu, ' ').slice(0, 80);
const server = http.createServer((req, res) => {
  const say = (code, text, type = 'text/plain; charset=utf-8') => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(text);
  };
  // This computer's own page only (no other site may post here).
  const own = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
  if (!own.includes(req.headers.host ?? '')) return say(403, 'no');
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === 'GET' && url.pathname === '/') {
    return say(200, PAGE.replace('__STEPS__', () => JSON.stringify(STEPS)).replace('__COUNTS__', () => JSON.stringify(counts)), 'text/html; charset=utf-8');
  }
  if (req.method !== 'POST' || url.pathname !== '/frame') return say(404, 'not found');
  if (!own.some((h) => req.headers.origin === `http://${h}`)) return say(403, 'no');
  const step = phases.get(url.searchParams.get('phase'));
  if (!step) return say(400, 'unknown step');
  const chunks = [];
  let size = 0;
  req.on('data', (c) => {
    size += c.length;
    if (size > 20_000_000) req.destroy();
    else chunks.push(c);
  });
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    if (body.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return say(400, 'not a PNG');
    try {
      const n = String(last + 1).padStart(4, '0');
      const q = url.searchParams;
      writeFileSync(join(dir, `${step.phase}_${n}.png`), body, { flag: 'wx' });
      last += 1;
      appendFileSync(csv, [n, step.phase, Number(q.get('focus')) || 0, Number(q.get('w')) || 0, Number(q.get('h')) || 0, clean(q.get('device')), new Date().toISOString(), step.area, step.zoom].join(',') + '\n');
      counts[step.phase] = (counts[step.phase] ?? 0) + 1;
      say(200, JSON.stringify(counts), 'application/json');
    } catch (e) {
      say(500, e.message);
    }
  });
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Photos are saved in ${dir}`);
  console.log(`Open http://localhost:${PORT} in Chrome or Edge (close DinoCapture first).`);
});
