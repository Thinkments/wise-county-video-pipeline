// Mixed council video: Corey's own avatar only for the fresh opening, plus a fixed AI line and ThinkMents
// closing that are rendered once and reused; his cloned voice (HeyGen text to speech) carries the middle
// over free stock footage with our own headline cards, a simple drawn map and captions.
// Tools: headless Chrome for the cards and ffmpeg for the edit (both free at any team size).
// Keys, balances and emails are never logged: the repo and its logs are public.
import { mkdir, writeFile, readFile, access } from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';
import { hg, download } from './hg.js';

export const AI_LINE = "I'm Corey Spicer's AI twin. The real one's out working, so I read the council notes for you.";
export const CLOSING = "I'm AI, put to work by ThinkMents. Imagine what we could build for your business.";

const W = 1920, H = 1080;
const VOICE_SPEED = 1.1;
// From the account's own API price list (platform.heygen.com/pricing, Dec 24, 2026); photo-avatar rates.
const RATE = { 'heygen-avatar-6-turbo': 0.05, avatar_iii: 0.0165 };
const TTS_PER_CHAR = 15 / 1e6;
const MAX_FRESH_AVATAR_SECONDS = 24;
const LOOK_NAME = process.env.MIXED_LOOK_NAME || 'Podcast host in blue hoodie';
const VOICE_NAME = process.env.MIXED_VOICE_NAME || 'corey spicer';
const TOWNS = { Decatur: [33.234, -97.586], Bridgeport: [33.21, -97.755], Boyd: [33.079, -97.565], Paradise: [33.15, -97.689], Rhome: [33.053, -97.471], Alvord: [33.358, -97.694], Chico: [33.297, -97.799], Newark: [33.001, -97.484], 'Runaway Bay': [33.168, -97.876] };

const log = (m) => console.log('[mixed] ' + m);
const sh = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024 }).toString();
const probeDur = (f) => Number(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]));
const words = (t) => t.split(/\s+/).filter(Boolean).length;
const estSec = (t) => words(t) / ((155 / 60) * VOICE_SPEED);
const norm = (t) => t.replace(/[’']/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
const exists = async (f) => access(f).then(() => true, () => false);

// ---------- Script ----------
export function splitScript(script) {
  const paras = script.replace(/\[(OPEN|CLOSE)\]/gi, '').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean)
    .filter((p) => norm(p) !== norm(AI_LINE) && norm(p) !== norm(CLOSING));
  if (paras.length < 2) throw new Error('Script needs an opening paragraph and at least one story');
  return { hook: paras[0], middle: paras.slice(1) };
}

// ---------- Cards ----------
function autoSlide(p) {
  const town = Object.keys(TOWNS).find((t) => p.includes(t)) || '';
  const county = /\bcounty\b/i.test(p) && !town;
  const first = p.split(/(?<=[.!?])\s/)[0].replace(/^(And|But|So|Same night),?\s+/i, '');
  return { town, kicker: town ? town + (/council/i.test(p) ? ' City Council' : '') : county ? 'Wise County' : '', headline: first.length > 70 ? first.slice(0, 67).replace(/\s+\S*$/, '') + '…' : first, stat: '', statLabel: '', source: '' };
}
const mapSvg = (town) => {
  const x = (lon) => ((lon + 97.92) / 0.54) * 300, y = (lat) => ((33.43 - lat) / 0.44) * 300;
  const dots = Object.entries(TOWNS).map(([n, [la, lo]]) => {
    const on = n === town;
    return `<circle cx="${x(lo)}" cy="${y(la)}" r="${on ? 11 : 5}" fill="${on ? '#f5a623' : '#8794ad'}"/>` + (on ? `<text x="${x(lo) + 15}" y="${y(la) + 7}" font-size="24" fill="#fff" font-weight="700">${n}</text>` : '');
  }).join('');
  return `<svg width="380" height="360" viewBox="-20 -20 420 360"><rect x="0" y="0" width="300" height="300" fill="rgba(10,12,20,.55)" stroke="#c9d2e3" stroke-width="2" rx="6"/><text x="0" y="330" font-size="16" fill="#c9d2e3">WISE COUNTY · simplified map</text>${dots}</svg>`;
};
const cardHtml = (show, s) => `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:${W}px;height:${H}px;background:transparent;font-family:'DejaVu Sans',Arial,sans-serif;color:#fff;overflow:hidden}
.shade{position:absolute;inset:0;background:linear-gradient(90deg,rgba(8,8,14,.92) 0%,rgba(8,8,14,.78) 42%,rgba(8,8,14,.15) 75%,rgba(8,8,14,0) 100%)}
.bug{position:absolute;left:80px;top:60px;font-size:26px;letter-spacing:4px;color:#f5a623;font-weight:700}
.kicker{position:absolute;left:80px;top:260px;font-size:34px;color:#d5dcea}
.head{position:absolute;left:80px;top:318px;width:1000px;font-size:72px;font-weight:800;line-height:1.08;text-shadow:0 2px 12px rgba(0,0,0,.5)}
.stat{position:absolute;left:80px;top:610px;font-size:140px;font-weight:800;color:#f5a623;text-shadow:0 2px 12px rgba(0,0,0,.5)}
.label{position:absolute;left:84px;top:785px;font-size:34px;color:#eef1f7;width:1050px}
.src{position:absolute;left:80px;bottom:150px;font-size:22px;color:#aab4c8}
.map{position:absolute;right:90px;top:250px}
.tag{position:absolute;right:80px;top:56px;background:#f5a623;color:#111;font-weight:800;font-size:26px;padding:10px 20px;border-radius:8px}
.stock{position:absolute;right:84px;bottom:40px;font-size:16px;color:rgba(255,255,255,.6)}
</style></head><body><div class="shade"></div><div class="bug">${show.toUpperCase()}</div><div class="tag">AI COREY · VOICE</div>
${s.kicker ? `<div class="kicker">${s.kicker}</div>` : ''}<div class="head">${s.headline}</div>
${s.stat ? `<div class="stat">${s.stat}</div>` : ''}${s.statLabel ? `<div class="label">${s.statLabel}</div>` : ''}
${s.source ? `<div class="src">Source: ${s.source}</div>` : ''}${s.town ? `<div class="map">${mapSvg(s.town)}</div>` : ''}<div class="stock">Stock footage</div></body></html>`;

// ---------- Footage ----------
async function pickFootage(text, used) {
  const lib = JSON.parse(await readFile(new URL('./footage.json', import.meta.url), 'utf8'));
  const t = text.toLowerCase();
  // Score by how many tags appear (longer, more specific tags count more); avoid repeating a clip.
  const scored = lib.clips.map((c) => ({ c, s: c.tags.filter((g) => t.includes(g)).reduce((a, g) => a + 1 + g.split(' ').length * 0.5, 0) - (used.has(c.id) ? 2 : 0) })).sort((a, b) => b.s - a.s);
  const best = scored[0].s > 0 ? scored[0].c : lib.clips.find((c) => c.tags.includes('default'));
  used.add(best.id);
  return best;
}
async function fetchClip(id, dir) {
  // Download once, then make a clean 30 fps, full-frame, silent copy so it loops without dropped frames.
  const raw = `${dir}/stock-${id}-raw.mp4`, f = `${dir}/stock-${id}.mp4`;
  if (await exists(f)) return f;
  let ok = false;
  for (const q of ['1080', '720', '360']) {
    try { await download(`https://assets.mixkit.co/videos/${id}/${id}-${q}.mp4`, raw); ok = true; break; } catch {}
  }
  if (!ok) throw new Error('Could not download stock clip ' + id);
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-an', '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=30,setsar=1,format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', f]);
  return f;
}

// ---------- HeyGen ----------
async function renderAvatar({ avatarId, voiceId, engine, text, title }) {
  const body = { type: 'avatar', avatar_id: avatarId, script: text, voice_id: voiceId, voice_settings: { speed: VOICE_SPEED }, engine: { type: engine }, resolution: '1080p', aspect_ratio: '16:9', fit: 'cover', title };
  const r = await hg('/v3/videos', { method: 'POST', body: JSON.stringify(body), headers: { 'Idempotency-Key': ('clip-' + title + '-' + (process.env.GITHUB_RUN_ID || Date.now())).replace(/[^A-Za-z0-9_:.-]/g, '-').slice(0, 250) } });
  if (!r.ok) throw new Error('Avatar clip refused (' + r.status + '): ' + r.text.slice(0, 300));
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
async function findFinished(titles) {
  const r = await hg('/v3/videos?limit=100');
  for (const t of titles) {
    const hit = (r.json?.data || []).find((x) => x.title === t && x.status === 'completed');
    if (hit) return hit.id;
  }
  return null;
}

// ---------- Middle voice ----------
async function ttsMiddle(text, voiceId, dir) {
  const r = await hg('/v3/models/audio/tts', { method: 'POST', body: JSON.stringify({ text, voice_id: voiceId, model: 'heygen-voice-1', speed: VOICE_SPEED, with_timestamps: true }) });
  if (!r.ok) throw new Error('Voice refused (' + r.status + '): ' + r.text.slice(0, 300));
  const d = r.json.data || r.json;
  await download(d.audio_url, dir + '/middle.audio');
  const raw = d.original_words || d.words || [];
  const list = (Array.isArray(raw) ? raw : raw.words || []).map((w) => ({ w: w.word ?? w.text, s: Number(w.start ?? w.start_time), e: Number(w.end ?? w.end_time) })).filter((x) => x.w && !isNaN(x.s));
  return { file: dir + '/middle.audio', words: list, charged: true };
}
// Reuse the middle voice from an earlier mixed video (no new charge): cut it out of that video's audio,
// then find paragraph breaks from the longest pauses.
async function reuseMiddle(prevDir, dir) {
  const rep = JSON.parse(await readFile(prevDir + '/report.json', 'utf8'));
  const start = (rep.avatarSeconds.hook || 0) + (rep.avatarSeconds.ai_line || 0);
  const len = rep.middleSeconds;
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-ss', start.toFixed(3), '-t', len.toFixed(3), '-i', prevDir + '/mixed-test.mp4', '-vn', '-c:a', 'pcm_s16le', '-ar', '48000', dir + '/middle.wav']);
  const out = spawnSync('ffmpeg', ['-hide_banner', '-i', dir + '/middle.wav', '-af', 'silencedetect=n=-35dB:d=0.25', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).stderr || '';
  return { file: dir + '/middle.wav', words: [], silences: [...out.matchAll(/silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/g)].map((m) => ({ end: +m[1], d: +m[2] })), charged: false };
}
function paragraphTimes(middle, voice, dur) {
  if (voice.words.length > 10) {
    const starts = []; let i = 0;
    for (const p of middle) { starts.push(voice.words[Math.min(i, voice.words.length - 1)].s); i += words(p); }
    return { starts, words: voice.words };
  }
  // From pauses: expect each paragraph to start where its share of the words says, then snap to the
  // longest pause near that point.
  const total = middle.reduce((s, p) => s + p.length, 0); let acc = 0;
  const starts = [0];
  const sil = (voice.silences || []).filter((s) => s.end > 1 && s.end < dur - 0.5);
  for (let k = 1; k < middle.length; k++) {
    acc += middle[k - 1].length;
    const expect = (dur * acc) / total;
    const near = sil.filter((s) => Math.abs(s.end - expect) < 4 && s.end > starts[k - 1] + 1).sort((a, b) => (b.d - Math.abs(b.end - expect) * 0.05) - (a.d - Math.abs(a.end - expect) * 0.05))[0];
    starts.push(near ? near.end : expect);
  }
  // Spread each paragraph's words over its span, by length.
  const ws = [];
  middle.forEach((p, k) => {
    const a = starts[k], b = k + 1 < middle.length ? starts[k + 1] - 0.2 : dur;
    const tok = p.split(/\s+/); const total = tok.reduce((s, w) => s + w.length + 1, 0); let acc = 0;
    for (const w of tok) { const s = a + ((b - a) * acc) / total; acc += w.length + 1; ws.push({ w, s, e: a + ((b - a) * acc) / total }); }
  });
  return { starts, words: ws };
}

// ---------- Build ----------
export async function buildMixed({ script, show = 'Wise County Council Roundup', date = '', outDir = 'out', slidesSpec = null, hookTitle = null, reuseFrom = null }) {
  const dir = outDir + '/work';
  await mkdir(dir, { recursive: true });
  const { hook, middle } = splitScript(script);

  if (!(await exists(outDir + '/probe.json'))) await import('./probe.js');
  const probe = JSON.parse(await readFile(outDir + '/probe.json', 'utf8'));
  const look = (probe.looks || []).filter((l) => l.name === LOOK_NAME && l.status === 'completed').sort((a, b) => (b.w || 0) - (a.w || 0))[0];
  const voiceRec = (probe.voices || []).find((x) => x.name === VOICE_NAME && x.status === 'ACTIVE');
  if (!look) throw new Error('Look "' + LOOK_NAME + '" not found among Corey\'s own looks');
  if (!voiceRec) throw new Error('Voice "' + VOICE_NAME + '" not found among Corey\'s cloned voices');
  const engine = (look.engines || []).includes('heygen-avatar-6-turbo') ? 'heygen-avatar-6-turbo' : 'avatar_iii';
  log('Look: ' + look.name + ', voice: ' + voiceRec.name + ' (' + voiceRec.mode + ' clone), engine ' + engine);

  // Avatar clips: reuse finished ones, render only what's missing.
  const hookName = hookTitle || 'Hook ' + date;
  const clipDefs = [
    { name: 'hook', text: hook, titles: [hookName], fresh: hookName },
    { name: 'ai_line', text: AI_LINE, titles: ['Reusable ai_line', 'Mixed test ai_line'], fresh: 'Reusable ai_line' },
    { name: 'closing', text: CLOSING, titles: ['Reusable closing', 'Mixed test closing'], fresh: 'Reusable closing' },
  ];
  const ids = {}; let freshSec = 0;
  for (const c of clipDefs) { ids[c.name] = await findFinished(c.titles); if (ids[c.name]) log('Reusing finished clip: ' + c.name); else freshSec += estSec(c.text); }
  if (freshSec > MAX_FRESH_AVATAR_SECONDS) throw new Error('New avatar parts too long (' + freshSec.toFixed(1) + ' s); stopped before any charge');
  if (process.env.MIXED_NO_NEW_CHARGES === 'true' && freshSec > 0) throw new Error('A new avatar clip would be needed (about ' + freshSec.toFixed(1) + ' s, $' + (freshSec * RATE[engine]).toFixed(2) + '); stopped before any charge');
  for (const c of clipDefs) if (!ids[c.name]) { ids[c.name] = await renderAvatar({ avatarId: look.id, voiceId: voiceRec.id, engine, text: c.text, title: c.fresh }); c.charged = true; }

  // Middle voice.
  const middleText = middle.join('\n\n');
  let voice;
  if (reuseFrom && (await exists(reuseFrom + '/mixed-test.mp4'))) { voice = await reuseMiddle(reuseFrom, dir); log('Reusing the middle voice from the earlier test (no charge)'); }
  else if (process.env.MIXED_NO_NEW_CHARGES === 'true') throw new Error('The middle voice would need a new text-to-speech call (about $' + (middleText.length * TTS_PER_CHAR).toFixed(3) + '); stopped before any charge');
  else voice = await ttsMiddle(middleText, voiceRec.id, dir);
  const middleDur = probeDur(voice.file);
  const pt = paragraphTimes(middle, voice, middleDur);
  log('Middle voice: ' + middleDur.toFixed(1) + ' s, paragraph starts ' + pt.starts.map((x) => x.toFixed(1)).join(', '));

  const clips = {};
  for (const c of clipDefs) {
    const d = await waitVideo(ids[c.name]);
    await download(d.video_url, `${dir}/${c.name}.mp4`);
    clips[c.name] = probeDur(`${dir}/${c.name}.mp4`);
  }

  // Cards (transparent PNGs) over footage, one segment per paragraph.
  const chrome = ['google-chrome', 'google-chrome-stable', 'chromium-browser', 'chromium'].find((c) => { try { execFileSync('which', [c], { stdio: 'ignore' }); return true; } catch { return false; } });
  if (!chrome) throw new Error('No Chrome on the runner');
  const used = new Set(); const footage = []; const segs = [];
  for (let i = 0; i < middle.length; i++) {
    const s = (slidesSpec?.slides || []).find((x) => middle[i].startsWith(x.match)) || autoSlide(middle[i]);
    await writeFile(`${dir}/card${i}.html`, cardHtml(show, s));
    execFileSync(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--default-background-color=00000000', `--window-size=${W},${H}`, `--screenshot=${dir}/card${i}.png`, `file://${process.cwd()}/${dir}/card${i}.html`], { stdio: 'ignore' });
    const clip = await pickFootage(middle[i] + ' ' + (s.headline || ''), used);
    const src = await fetchClip(clip.id, dir);
    footage.push({ paragraph: i + 1, id: clip.id, title: clip.title, source: 'mixkit.co', license: 'Mixkit Free License' });
    const a = i === 0 ? 0 : pt.starts[i], b = i === middle.length - 1 ? middleDur : pt.starts[i + 1];
    const d = Math.max(0.5, b - a);
    sh('ffmpeg', ['-y', '-loglevel', 'error', '-stream_loop', '-1', '-i', src, '-i', `${dir}/card${i}.png`, '-t', d.toFixed(3),
      '-filter_complex', `[0:v]eq=brightness=-0.06:saturation=0.9[bg];[bg][1:v]overlay=0:0,format=yuv420p[v]`, '-r', '30',
      '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', `${dir}/seg${i}.mp4`]);
    segs.push(`${dir}/seg${i}.mp4`);
  }
  await writeFile(`${dir}/segs.txt`, segs.map((f) => `file '${process.cwd()}/${f}'`).join('\n') + '\n');
  // Re-encode on join so the segments line up cleanly with the voice.
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${dir}/segs.txt`, '-i', voice.file, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-ar', '48000', '-ac', '2', `${dir}/middle.mp4`]);

  // Avatar clips: same size, "AI Corey" tag.
  const tag = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=30,setsar=1,drawbox=x=iw-330:y=56:w=250:h=58:color=0xf5a623@1:t=fill,drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:text='AI COREY':fontcolor=0x111111:fontsize=30:x=w-312:y=70,format=yuv420p`;
  for (const n of ['hook', 'ai_line', 'closing']) sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${dir}/${n}.mp4`, '-vf', tag, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-ar', '48000', '-ac', '2', `${dir}/${n}_t.mp4`]);

  // Join (re-encoded, the parts have different time bases), then burn captions.
  const order = ['hook_t', 'ai_line_t', 'middle', 'closing_t'];
  sh('ffmpeg', ['-y', '-loglevel', 'error', ...order.flatMap((n) => ['-i', `${dir}/${n}.mp4`]),
    '-filter_complex', order.map((_, i) => `[${i}:v]setsar=1,fps=30,format=yuv420p[v${i}];[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`).join(';') + ';' + order.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${order.length}:v=1:a=1[v][a]`,
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-ar', '48000', `${dir}/joined.mp4`]);
  const dd = (n) => probeDur(`${dir}/${n}.mp4`);
  const streamDur = (f, sel) => Number(sh('ffprobe', ['-v', 'error', '-select_streams', sel, '-show_entries', 'stream=duration', '-of', 'csv=p=0', f]).trim().split('\n')[0]);
  for (const n of [...order, 'joined']) log('Part ' + n + ': video ' + streamDur(`${dir}/${n}.mp4`, 'v:0').toFixed(2) + ' s, audio ' + streamDur(`${dir}/${n}.mp4`, 'a:0').toFixed(2) + ' s');
  const even = (text, start, len) => { const ws = text.split(/\s+/); return ws.map((w, i) => ({ w, s: start + (i * len) / ws.length, e: start + ((i + 1) * len) / ws.length })); };
  const all = []; let t0 = 0;
  all.push(...even(hook, t0, dd('hook_t'))); t0 += dd('hook_t');
  all.push(...even(AI_LINE, t0, dd('ai_line_t'))); t0 += dd('ai_line_t');
  all.push(...pt.words.map((x) => ({ w: x.w, s: x.s + t0, e: x.e + t0 }))); t0 += dd('middle');
  all.push(...even(CLOSING, t0, dd('closing_t')));
  const groups = []; for (let i = 0; i < all.length; i += 6) { const g = all.slice(i, i + 6); groups.push({ s: g[0].s, e: g[g.length - 1].e, t: g.map((x) => x.w).join(' ') }); }
  const ts = (x) => { const h = Math.floor(x / 3600), m = Math.floor((x % 3600) / 60), s = (x % 60).toFixed(2).padStart(5, '0'); return `${h}:${String(m).padStart(2, '0')}:${s}`; };
  const ass = `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Cap,DejaVu Sans,54,&H00FFFFFF,&H00FFFFFF,&H00000000,&H99000000,-1,0,0,0,100,100,0,0,3,2,0,2,80,80,70,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n` +
    groups.map((g) => `Dialogue: 0,${ts(g.s)},${ts(g.e)},Cap,,0,0,0,,${g.t.replace(/[{}\\]/g, '')}`).join('\n') + '\n';
  await writeFile(`${dir}/captions.ass`, ass);
  const file = outDir + '/mixed-video.mp4';
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${dir}/joined.mp4`, '-vf', `ass=${dir}/captions.ass`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-c:a', 'copy', file]);
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vf', 'fps=1/5,scale=480:-2,tile=4x5', '-frames:v', '1', outDir + '/frames.png']);

  const fresh = clipDefs.filter((c) => c.charged);
  const report = {
    engine, look: look.name, voice: voiceRec.name,
    avatarSeconds: clips, middleSeconds: middleDur, totalSeconds: probeDur(file),
    newCharges: { avatarClips: fresh.map((c) => c.name), avatar: +fresh.reduce((s, c) => s + clips[c.name] * RATE[engine], 0).toFixed(3), voice: voice.charged ? +(middleText.length * TTS_PER_CHAR).toFixed(4) : 0 },
    perLaterVideo: { avatar: +(clips.hook * RATE[engine]).toFixed(3), voice: +(middleText.length * TTS_PER_CHAR).toFixed(4) },
    footage,
  };
  await writeFile(outDir + '/report.json', JSON.stringify(report, null, 2));
  return { file, report };
}

// Put a file in Corey's own HeyGen media, so it stays private to his account (only IDs go in the public log).
export async function uploadToHeygenMedia(file, type) {
  const fd = new FormData();
  fd.append('file', new Blob([await readFile(file)], { type }), file.split('/').pop());
  const r = await hg('/v3/assets', { method: 'POST', body: fd });
  log('Upload ' + file.split('/').pop() + ': ' + (r.ok ? 'asset ' + r.json?.data?.asset_id : 'failed ' + r.status));
  return r.ok;
}
