import { writeFile } from 'node:fs/promises';
import { config } from './config.js';
import { log } from './logger.js';

const B = config.heygen.baseUrl;
const H = () => ({ 'X-Api-Key': config.heygen.apiKey, 'Content-Type': 'application/json' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, opts = {}) {
  const r = await fetch(B + path, { ...opts, headers: H() });
  const body = await r.text();
  let json;
  try { json = JSON.parse(body); } catch { json = null; }
  return { ok: r.ok, status: r.status, json, body };
}

// Strip stage directions like [OPEN] and separators so only spoken words remain.
export function cleanScript(script) {
  let lines = script.split('\n');
  // Drop the title block (show name, date, anchor) that comes before an [OPEN] marker.
  const open = lines.findIndex((l) => /^\\?\[OPEN\\?\]$/i.test(l.trim()));
  if (open > 0) lines = lines.slice(open);
  return lines
    .map((l) => l.trim())
    .filter((l) => l && !/^\\?\[.*\\?\]$/.test(l) && !/^\\?-{3,}$/.test(l) && !/^END OF SCRIPT$/i.test(l))
    .join('\n\n');
}

export function wordCount(s) {
  return s.split(/\s+/).filter(Boolean).length;
}

// ---------- Video Agent (brand kit, b-roll, captions) ----------

async function findBrandKitId(name) {
  if (!name) return null;
  let token = '';
  for (let page = 0; page < 5; page++) {
    const r = await api('/v3/brand-kits?limit=100' + (token ? '&token=' + encodeURIComponent(token) : ''));
    if (!r.ok) { log('Could not list brand kits (' + r.status + '), going without one'); return null; }
    const kits = r.json?.data || [];
    const hit = kits.find((k) => k.name?.toLowerCase() === name.toLowerCase())
      || kits.find((k) => k.name?.toLowerCase().includes(name.toLowerCase()));
    if (hit) { log('Brand kit: ' + hit.name); return hit.brand_kit_id; }
    if (!r.json?.has_more) break;
    token = r.json.next_token;
  }
  log('Brand kit "' + name + '" not found, going without one');
  return null;
}

function agentPrompt(script, title, words) {
  const seconds = Math.round((words / 155) * 60);
  return [
    title + '. Landscape local news show with Corey Spicer as the host on camera, using his own avatar and voice clone. Never use a stock or public avatar.',
    'Setting: ' + config.heygen.scene,
    'Show a small lower-third tag reading "AI Corey" on screen whenever he is on camera.',
    'Use the script below word for word. Do not add, cut or reorder any lines.',
    'Pacing: a normal TV news pace of about 150 to 160 words per minute, with the voice at about ' + config.heygen.voiceSpeed + 'x speed. ' +
      'Do not add pauses, holds or filler to stretch the length. The video should run only as long as the script needs, about ' + seconds + ' seconds.',
    'Keep it moving: change the visual every 4 to 6 seconds with on-screen headlines, simple number graphics for the dollar figures, and local Wise County b-roll. Captions on.',
    'Do not stop to ask for approval of a storyboard; go straight to the finished video.',
    '',
    'SCRIPT:',
    script,
  ].join('\n');
}

export async function generateAgentVideo(script, title) {
  const words = wordCount(script);
  log('Script: ' + words + ' words, about ' + Math.round((words / 155) * 60) + ' s at news pace');
  const brandKitId = await findBrandKitId(config.heygen.brandKitName);
  const body = {
    prompt: agentPrompt(script, title, words),
    mode: 'generate',
    orientation: 'landscape',
    ...(brandKitId ? { brand_kit_id: brandKitId } : {}),
    ...(config.heygen.avatarId ? { avatar_id: config.heygen.avatarId } : {}),
    ...(config.heygen.voiceId ? { voice_id: config.heygen.voiceId } : {}),
  };
  let r = await api('/v3/video-agents', { method: 'POST', body: JSON.stringify(body) });
  if (!r.ok && [400, 403, 404, 422].includes(r.status) && (body.avatar_id || body.voice_id)) {
    // The stored avatar or voice IDs may belong to another HeyGen account or not fit Video Agent; let the prompt pick a presenter.
    log('Video Agent refused the stored avatar or voice ID (' + r.body.slice(0, 200) + '), retrying by name');
    delete body.avatar_id; delete body.voice_id;
    r = await api('/v3/video-agents', { method: 'POST', body: JSON.stringify(body) });
  }
  if (!r.ok) throw new Error('HeyGen Video Agent failed (' + r.status + '): ' + r.body.slice(0, 500));
  const sessionId = r.json?.data?.session_id;
  if (!sessionId) throw new Error('HeyGen Video Agent returned no session_id');
  log('Video Agent session: ' + sessionId);
  return waitForAgent(sessionId);
}

async function waitForAgent(sessionId) {
  const end = Date.now() + config.maxPollMinutes * 60000;
  let videoId = null, last = '';
  while (Date.now() < end) {
    if (!videoId) {
      const s = await api('/v3/video-agents/' + sessionId);
      const d = s.json?.data;
      if (d) {
        if (d.status !== last) { log('Agent: ' + d.status + (d.progress != null ? ' ' + d.progress + '%' : '')); last = d.status; }
        if (d.video_id) videoId = d.video_id;
        if (d.status === 'failed') throw new Error('Video Agent failed: ' + JSON.stringify(d.error || {}).slice(0, 300));
        if (d.status === 'waiting_for_input') {
          const msg = (d.messages || []).find((m) => m.role !== 'user');
          throw new Error('Video Agent stopped to ask a question: ' + String(msg?.content || '').slice(0, 300));
        }
      }
    }
    if (videoId) {
      const v = await api('/v3/videos/' + videoId);
      const d = v.json?.data;
      if (d?.status === 'completed') {
        return { videoId, videoUrl: d.video_url, duration: d.duration, pageUrl: d.video_page_url, sessionId };
      }
      if (d?.status === 'failed') throw new Error('Render failed: ' + (d.failure_message || d.failure_code || 'unknown'));
      if (d?.status && d.status !== last) { log('Video: ' + d.status); last = d.status; }
    }
    await sleep(config.pollIntervalMs);
  }
  throw new Error('HeyGen timed out after ' + config.maxPollMinutes + ' minutes (session ' + sessionId + ')');
}

// ---------- Plain avatar video (older v2 API) ----------

export async function generateVideo(script, title) {
  log('Submitting avatar video to HeyGen');
  const r = await api('/v2/video/generate', {
    method: 'POST',
    body: JSON.stringify({
      video_inputs: [{
        character: { type: 'avatar', avatar_id: config.heygen.avatarId, avatar_style: 'normal' },
        voice: { type: 'text', input_text: script, voice_id: config.heygen.voiceId, speed: config.heygen.voiceSpeed },
        background: { type: 'color', value: '#1a1a2e' },
      }],
      caption: true,
      dimension: { width: 1920, height: 1080 },
      title: title || 'Wise County Briefing',
    }),
  });
  if (!r.ok) throw new Error('HeyGen generate failed: ' + r.body.slice(0, 500));
  const id = r.json?.data?.video_id;
  if (!id) throw new Error('No video_id');
  log('Video submitted: ' + id);
  return id;
}

export async function waitForVideo(id) {
  const end = Date.now() + config.maxPollMinutes * 60000;
  while (Date.now() < end) {
    const r = await api('/v1/video_status.get?video_id=' + id);
    const d = r.json?.data;
    if (d?.status === 'completed') return { videoId: id, videoUrl: d.video_url, duration: d.duration, pageUrl: '' };
    if (d?.status === 'failed') throw new Error('Render failed: ' + JSON.stringify(d.error || {}).slice(0, 300));
    if (d?.status) log('Status: ' + d.status);
    await sleep(config.pollIntervalMs);
  }
  throw new Error('HeyGen timed out');
}

export async function makeVideo(script, title) {
  if (config.heygen.mode === 'avatar') return waitForVideo(await generateVideo(script, title));
  return generateAgentVideo(script, title);
}

export async function downloadVideo(url) {
  const p = '/tmp/briefing-' + Date.now() + '.mp4';
  const r = await fetch(url);
  if (!r.ok) throw new Error('Download failed: ' + r.status);
  const b = Buffer.from(await r.arrayBuffer());
  await writeFile(p, b);
  log('Downloaded ' + (b.length / 1048576).toFixed(1) + ' MB');
  return p;
}
