// Mixed test video: Corey's own avatar only for the hook, the AI line and the ThinkMents closing;
// his cloned voice (HeyGen text to speech) carries the middle over our own graphics.
// Graphics: HTML slides rendered by headless Chrome, put together with ffmpeg (both free at any team size).
// Results go to out/ (uploaded as a short-lived artifact). Keys, balances and emails are never logged.
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { hg, download } from './hg.js';

const OUT = 'out';
const W = 1920, H = 1080;
const VOICE_SPEED = 1.1;
// Prices from the account's own API price list (platform.heygen.com/pricing, Dec 24, 2026).
// Photo-avatar rates: Avatar 6 Turbo 1080p $0.05/s, Avatar III photo $0.0165/s.
const RATE = { 'heygen-avatar-6-turbo': 0.05, avatar_iii: 0.0165 };
const TTS_PER_CHAR = 15 / 1e6;
const MAX_AVATAR_SECONDS = 24; // keeps the test well under $2

let avatarId = process.env.HEYGEN_AVATAR_ID;
let voiceId = process.env.HEYGEN_VOICE_ID;
// Which of Corey's own looks and cloned voices to use (by name, from the free checks).
const LOOK_NAME = process.env.MIXED_LOOK_NAME || 'Podcast host in blue hoodie';
const VOICE_NAME = process.env.MIXED_VOICE_NAME || 'corey spicer';
const script = (process.env.SCRIPT_TEXT || '').trim();
const log = (m) => console.log('[mixed] ' + m);
const sh = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'] }).toString();

if (!avatarId || !voiceId) throw new Error('Avatar or voice ID missing');
if (!script) throw new Error('No script text');
await mkdir(OUT + '/work', { recursive: true });

// ---------- Split the script ----------
const paras = script.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
if (paras.length < 4) throw new Error('Script needs a hook, an AI line, a middle and a closing paragraph');
const hook = paras[0], aiLine = paras[1], closing = paras[paras.length - 1];
const middle = paras.slice(2, -1);
const words = (t) => t.split(/\s+/).filter(Boolean).length;
const estSec = (t) => words(t) / ((155 / 60) * VOICE_SPEED);

// ---------- Pick the engine from the look ----------
const probe = JSON.parse(await readFile(OUT + '/probe.json', 'utf8'));
const named = (probe.looks || []).filter((l) => l.name === LOOK_NAME && l.status === 'completed').sort((a, b) => (b.w || 0) - (a.w || 0))[0];
const look = named || (probe.looks || []).find((l) => l.isConfigured) || {};
if (look.id) avatarId = look.id;
const v = (probe.voices || []).find((x) => x.name === VOICE_NAME && x.status === 'ACTIVE');
if (v) voiceId = v.id;
log('Look: ' + look.name + ' (' + look.type + '), voice: ' + (v ? v.name + ' (' + v.mode + ' clone)' : 'stored voice setting'));
const engines = look.engines || look.supported_api_engines || [];
const engine = engines.includes('heygen-avatar-6-turbo') ? 'heygen-avatar-6-turbo' : engines.includes('avatar_iii') ? 'avatar_iii' : null;
if (!engine) throw new Error('This look supports neither Avatar 6 Turbo nor Avatar III: ' + JSON.stringify(engines));
const avatarClips = [['hook', hook], ['ai_line', aiLine], ['closing', closing]];
const estAvatar = avatarClips.reduce((s, [, t]) => s + estSec(t), 0);
log('Engine ' + engine + ', estimated avatar time ' + estAvatar.toFixed(1) + ' s');
if (estAvatar > MAX_AVATAR_SECONDS) throw new Error('Avatar parts too long (' + estAvatar.toFixed(1) + ' s); stopped before any charge');

// ---------- Avatar clips ----------
async function renderAvatar(name, text) {
  const body = {
    type: 'avatar', avatar_id: avatarId, script: text, voice_id: voiceId,
    voice_settings: { speed: VOICE_SPEED },
    engine: { type: engine }, resolution: '1080p', aspect_ratio: '16:9', fit: 'cover',
    title: 'Mixed test ' + name,
  };
  let r = await hg('/v3/videos', { method: 'POST', body: JSON.stringify(body), headers: { 'Idempotency-Key': 'mixed-' + name + '-' + process.env.GITHUB_RUN_ID } });
  if (!r.ok) throw new Error('Avatar clip ' + name + ' refused (' + r.status + '): ' + r.text.slice(0, 300));
  return r.json.data.video_id;
}
async function waitVideo(id) {
  for (let i = 0; i < 180; i++) {
    const r = await hg('/v3/videos/' + id);
    const d = r.json?.data;
    if (d?.status === 'completed') return d;
    if (d?.status === 'failed') throw new Error('Clip failed: ' + JSON.stringify(d.failure_message || d.error || {}).slice(0, 300));
    await new Promise((s) => setTimeout(s, 10000));
  }
  throw new Error('Clip timed out');
}

// ---------- Middle voice ----------
async function tts(text) {
  const r = await hg('/v3/models/audio/tts', { method: 'POST', body: JSON.stringify({ text, voice_id: voiceId, model: 'heygen-voice-1', speed: VOICE_SPEED, with_timestamps: true }) });
  if (!r.ok) throw new Error('Voice refused (' + r.status + '): ' + r.text.slice(0, 300));
  return r.json.data || r.json;
}

// Reuse finished clips from an earlier try with the same text, so a retry never pays twice.
const ids = {};
const prior = await hg('/v3/videos?limit=50&title=' + encodeURIComponent('Mixed test '));
for (const [name] of avatarClips) {
  const hit = (prior.json?.data || []).find((x) => x.title === 'Mixed test ' + name && x.status === 'completed');
  if (hit) { ids[name] = hit.id; log('Reusing finished clip ' + name); }
}
for (const [name, text] of avatarClips) if (!ids[name]) ids[name] = await renderAvatar(name, text);
log('Avatar clips submitted');
const middleText = middle.join('\n\n');
const voice = await tts(middleText);
await download(voice.audio_url, OUT + '/work/middle.audio');
log('Middle voice ready, ' + Math.round(voice.duration || 0) + ' s');

const clips = {};
for (const [name] of avatarClips) {
  const d = await waitVideo(ids[name]);
  await download(d.video_url, OUT + '/work/' + name + '.mp4');
  clips[name] = Number(d.duration) || Number(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', OUT + '/work/' + name + '.mp4']));
  log('Clip ' + name + ': ' + clips[name].toFixed(1) + ' s');
}
const middleDur = Number(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', OUT + '/work/middle.audio']));

// ---------- Word timings for the middle ----------
function wordTimes() {
  const raw = voice.original_words || voice.words || voice.timestamps || [];
  const list = Array.isArray(raw) ? raw : raw.words || [];
  const norm = list.map((w) => ({ w: w.word ?? w.text ?? w.w, s: Number(w.start ?? w.start_time ?? w.s), e: Number(w.end ?? w.end_time ?? w.e) })).filter((x) => x.w && !isNaN(x.s));
  if (norm.length > 10) return norm;
  // Fallback: spread words evenly over the audio.
  const ws = middleText.split(/\s+/).filter(Boolean);
  return ws.map((w, i) => ({ w, s: (i * middleDur) / ws.length, e: ((i + 1) * middleDur) / ws.length }));
}
const wt = wordTimes();

// Paragraph start times in the middle audio.
const paraStarts = [];
{ let idx = 0; for (const p of middle) { paraStarts.push(wt[Math.min(idx, wt.length - 1)].s); idx += words(p); } }

// ---------- Slides ----------
const spec = JSON.parse(await readFile('src/mixed/test-slides.json', 'utf8'));
const TOWNS = { Decatur: [33.234, -97.586], Bridgeport: [33.210, -97.755], Boyd: [33.079, -97.565], Paradise: [33.150, -97.689], Rhome: [33.053, -97.471], Alvord: [33.358, -97.694], Chico: [33.297, -97.799], Newark: [33.001, -97.484], 'Runaway Bay': [33.168, -97.876] };
// Wise County is close to a square: about 32.99 to 33.43 N, 97.92 to 97.38 W (approximate, drawn by us, not a survey map).
const map = (town) => {
  const x = (lon) => ((lon + 97.92) / 0.54) * 360, y = (lat) => ((33.43 - lat) / 0.44) * 360;
  const dots = Object.entries(TOWNS).map(([n, [la, lo]]) => {
    const on = n === town;
    return `<circle cx="${x(lo)}" cy="${y(la)}" r="${on ? 13 : 6}" fill="${on ? '#f5a623' : '#7d8aa3'}"/>` + `<text x="${x(lo) + 16}" y="${y(la) + 6}" font-size="${on ? 26 : 17}" fill="${on ? '#fff' : '#9aa6bd'}" font-weight="${on ? 700 : 400}">${n}</text>`;
  }).join('');
  return `<svg width="420" height="420" viewBox="-30 -30 480 450"><rect x="0" y="0" width="360" height="360" fill="none" stroke="#3b4a66" stroke-width="3" rx="6"/><text x="0" y="400" font-size="18" fill="#6c7a94">WISE COUNTY · simplified map</text>${dots}</svg>`;
};
const slideHtml = (s) => `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;width:${W}px;height:${H}px;font-family:'DejaVu Sans',Arial,sans-serif;color:#fff;
background:radial-gradient(ellipse at 70% 30%,#2a2238 0%,#14121c 55%,#0b0a10 100%);overflow:hidden;position:relative}
.glow{position:absolute;right:-200px;top:-200px;width:900px;height:900px;background:radial-gradient(circle,#f5a62333,transparent 60%)}
.bug{position:absolute;left:80px;top:60px;font-size:26px;letter-spacing:4px;color:#f5a623;font-weight:700}
.kicker{position:absolute;left:80px;top:250px;font-size:34px;color:#c9d2e3}
.head{position:absolute;left:80px;top:310px;width:1100px;font-size:76px;font-weight:800;line-height:1.08}
.stat{position:absolute;left:80px;top:620px;font-size:150px;font-weight:800;color:#f5a623}
.label{position:absolute;left:84px;top:800px;font-size:36px;color:#e6ebf5;width:1150px}
.src{position:absolute;left:80px;bottom:150px;font-size:22px;color:#7f8aa1}
.map{position:absolute;right:120px;top:260px}
.tag{position:absolute;right:80px;top:56px;background:#f5a623;color:#111;font-weight:800;font-size:26px;padding:10px 20px;border-radius:8px}
</style></head><body><div class="glow"></div><div class="bug">${spec.show.toUpperCase()}</div><div class="tag">AI COREY · VOICE</div>
<div class="kicker">${s.kicker}</div><div class="head">${s.headline}</div>
${s.stat ? `<div class="stat">${s.stat}</div>` : ''}<div class="label">${s.statLabel}</div>
${s.source ? `<div class="src">Source: ${s.source}</div>` : ''}${s.town ? `<div class="map">${map(s.town)}</div>` : ''}</body></html>`;

const chrome = ['google-chrome', 'google-chrome-stable', 'chromium-browser', 'chromium'].find((c) => { try { execFileSync('which', [c]); return true; } catch { return false; } });
if (!chrome) throw new Error('No Chrome on the runner');
const slideFiles = [];
for (let i = 0; i < middle.length; i++) {
  const s = spec.slides.find((x) => middle[i].startsWith(x.match)) || { kicker: spec.show, headline: middle[i].split('.')[0], stat: '', statLabel: '', source: '', town: '' };
  const html = OUT + `/work/slide${i}.html`, png = OUT + `/work/slide${i}.png`;
  await writeFile(html, slideHtml(s));
  execFileSync(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--window-size=${W},${H}`, '--screenshot=' + png, 'file://' + process.cwd() + '/' + html], { stdio: 'ignore' });
  slideFiles.push(png);
}

// ---------- Middle video: slides timed to the voice ----------
// One clip per slide (a looped still with a slow push-in), joined, then the voice laid over it.
const slideClips = [];
for (let i = 0; i < middle.length; i++) {
  const st = i === 0 ? 0 : paraStarts[i];
  const en = i === middle.length - 1 ? middleDur : paraStarts[i + 1];
  const d = Math.max(0.5, en - st);
  const f = OUT + `/work/slide${i}.mp4`;
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-framerate', '30', '-t', d.toFixed(3), '-i', slideFiles[i],
    '-vf', `scale=${Math.round(W * 1.06)}:-2,zoompan=z='min(zoom+0.0004,1.06)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=30,setsar=1,format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-an', f]);
  slideClips.push(f);
}
await writeFile(OUT + '/work/slides.txt', slideClips.map((f) => `file '${process.cwd()}/${f}'`).join('\n') + '\n');
sh('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', OUT + '/work/slides.txt', '-i', OUT + '/work/middle.audio',
  '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-ar', '48000', '-ac', '2', OUT + '/work/middle.mp4']);
log('Middle video: ' + Number(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', OUT + '/work/middle.mp4'])).toFixed(1) + ' s');

// ---------- Avatar clips: same size, "AI Corey" tag ----------
const tagFilter = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=30,` +
  `drawbox=x=iw-330:y=56:w=250:h=58:color=0xf5a623@1:t=fill,drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:text='AI COREY':fontcolor=0x111111:fontsize=30:x=w-312:y=70,format=yuv420p`;
for (const name of ['hook', 'ai_line', 'closing']) {
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', OUT + `/work/${name}.mp4`, '-vf', tagFilter, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-ar', '48000', '-ac', '2', OUT + `/work/${name}_t.mp4`]);
}

// ---------- Join, then burn captions ----------
const order = ['hook_t', 'ai_line_t', 'middle', 'closing_t'];
await writeFile(OUT + '/work/join.txt', order.map((n) => `file '${process.cwd()}/${OUT}/work/${n}.mp4'`).join('\n') + '\n');
// Re-encode on join: the HeyGen clips and our middle use different time bases, so a plain copy cuts the video short.
sh('ffmpeg', ['-y', '-loglevel', 'error', ...order.flatMap((n) => ['-i', OUT + `/work/${n}.mp4`]),
  '-filter_complex', order.map((_, i) => `[${i}:v]setsar=1,fps=30,format=yuv420p[v${i}];[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`).join(';') + ';' + order.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${order.length}:v=1:a=1[v][a]`,
  '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-ar', '48000', OUT + '/work/joined.mp4']);

// Caption timeline (ASS): avatar parts spread by word; middle from the voice's word timings.
const dur = (n) => Number(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', OUT + `/work/${n}.mp4`]));
const segs = [];
let t0 = 0;
const evenWords = (text, start, len) => { const ws = text.split(/\s+/); return ws.map((w, i) => ({ w, s: start + (i * len) / ws.length, e: start + ((i + 1) * len) / ws.length })); };
const all = [];
all.push(...evenWords(hook, t0, dur('hook_t'))); t0 += dur('hook_t');
all.push(...evenWords(aiLine, t0, dur('ai_line_t'))); t0 += dur('ai_line_t');
all.push(...wt.map((x) => ({ w: x.w, s: x.s + t0, e: x.e + t0 }))); t0 += dur('middle');
all.push(...evenWords(closing, t0, dur('closing_t')));
for (let i = 0; i < all.length; i += 6) { const g = all.slice(i, i + 6); segs.push({ s: g[0].s, e: g[g.length - 1].e, t: g.map((x) => x.w).join(' ') }); }
const ts = (x) => { const h = Math.floor(x / 3600), m = Math.floor((x % 3600) / 60), s = (x % 60).toFixed(2).padStart(5, '0'); return `${h}:${String(m).padStart(2, '0')}:${s}`; };
const ass = `[Script Info]\nPlayResX: ${W}\nPlayResY: ${H}\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginV\nStyle: Cap,DejaVu Sans,54,&H00FFFFFF,&H00000000,&H99000000,1,3,2,0,2,70\n\n[Events]\nFormat: Layer, Start, End, Style, Text\n` +
  segs.map((g) => `Dialogue: 0,${ts(g.s)},${ts(g.e)},Cap,${g.t.replace(/[{}]/g, '')}`).join('\n') + '\n';
// The ASS "Format" lines above are trimmed; write a full one for libass.
const assFull = ass.replace('Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginV\nStyle: Cap,DejaVu Sans,54,&H00FFFFFF,&H00000000,&H99000000,1,3,2,0,2,70',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Cap,DejaVu Sans,54,&H00FFFFFF,&H00FFFFFF,&H00000000,&H99000000,-1,0,0,0,100,100,0,0,3,2,0,2,80,80,70,1')
  .replace('Format: Layer, Start, End, Style, Text', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text')
  .replace(/Dialogue: 0,([^,]+),([^,]+),Cap,/g, 'Dialogue: 0,$1,$2,Cap,,0,0,0,,');
await writeFile(OUT + '/work/captions.ass', assFull);
sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', OUT + '/work/joined.mp4', '-vf', 'ass=' + OUT + '/work/captions.ass', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-c:a', 'copy', OUT + '/mixed-test.mp4']);

// ---------- Cost report ----------
const avatarSec = Object.values(clips).reduce((a, b) => a + b, 0);
const report = {
  engine, look: { name: look.name, id: look.id },
  avatarSeconds: { ...clips, total: avatarSec },
  middleSeconds: middleDur, totalSeconds: dur('joined'),
  estCost: { avatar: +(avatarSec * RATE[engine]).toFixed(3), voice: +(middleText.length * TTS_PER_CHAR).toFixed(4), voiceChars: middleText.length },
  perLaterVideo: { note: 'AI line and closing reused; only the hook is fresh', avatar: +(clips.hook * RATE[engine]).toFixed(3), voice: +(middleText.length * TTS_PER_CHAR).toFixed(4) },
  wordTimingsFromVoice: wt.length > 10 && !!(voice.original_words || voice.words),
};
await writeFile(OUT + '/report.json', JSON.stringify(report, null, 2));
// Keep the reusable clips with the result.
for (const n of ['ai_line', 'closing']) execFileSync('cp', [OUT + `/work/${n}_t.mp4`, OUT + `/reusable-${n}.mp4`]);
// Frame check: one frame every 5 seconds, tiled, so the background can be checked.
sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', OUT + '/mixed-test.mp4', '-vf', 'fps=1/5,scale=480:-2,tile=4x5', '-frames:v', '1', OUT + '/frames.png']);
// Put the result in Corey's own HeyGen media, so it stays private to his account (only IDs go in this public log).
async function upload(file, type) {
  const fd = new FormData();
  fd.append('file', new Blob([await readFile(file)], { type }), file.split('/').pop());
  const r = await hg('/v3/assets', { method: 'POST', body: fd });
  log('Upload ' + file.split('/').pop() + ': ' + (r.ok ? 'asset ' + r.json?.data?.asset_id : 'failed ' + r.status));
}
await upload(OUT + '/mixed-test.mp4', 'video/mp4');
await upload(OUT + '/frames.png', 'image/png');
console.log('report: ' + JSON.stringify(report));
execFileSync('rm', ['-rf', 'out/work']);
log('Done: ' + report.totalSeconds.toFixed(1) + ' s');
