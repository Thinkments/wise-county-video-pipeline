// Free, read-only checks before a mixed render. Writes results to out/probe.json (uploaded as an artifact), not the public log.
import { mkdir, writeFile } from 'node:fs/promises';
import { hg } from './hg.js';

const avatarId = process.env.HEYGEN_AVATAR_ID || '';
const voiceId = process.env.HEYGEN_VOICE_ID || '';
const out = { checkedAt: new Date().toISOString() };

const me = await hg('/v3/users/me');
const d = me.json?.data || {};
// Keep only plan and credit fields; no email, name or balance.
const pick = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => /plan|tier|subscri|credit|quota|renew|reset/i.test(k)));
out.user = { status: me.status, keys: Object.keys(d), plan: pick(d), nested: Object.fromEntries(Object.entries(d).filter(([, v]) => v && typeof v === 'object').map(([k, v]) => [k, pick(v)])) };

const looks = [];
let token = '';
for (let i = 0; i < 5; i++) {
  const r = await hg('/v3/avatars/looks?ownership=private&limit=50' + (token ? '&token=' + token : ''));
  out.looksStatus = r.status;
  for (const l of r.json?.data || []) looks.push({ id: l.id, name: l.name, type: l.avatar_type, engines: l.supported_api_engines, voice: l.default_voice_id, preview: l.preview_image_url, w: l.image_width, h: l.image_height, status: l.status, isConfigured: l.id === avatarId });
  if (!r.json?.has_more) break; token = r.json.next_token;
}
out.looks = looks;
out.configuredAvatarFound = looks.some((l) => l.isConfigured);
if (!out.configuredAvatarFound && avatarId) {
  const g = await hg('/v3/avatars/looks/' + encodeURIComponent(avatarId));
  out.configuredLookDirect = { status: g.status, data: g.json?.data ?? g.text.slice(0, 300) };
}

const v = await hg('/v3/models/audio/voices?type=private&limit=100');
out.voicesStatus = v.status;
out.voices = (v.json?.data || []).map((x) => ({ id: x.voice_id, name: x.name, mode: x.mode, status: x.status, isConfigured: x.voice_id === voiceId }));
if (v.status !== 200) out.voicesError = v.text.slice(0, 300);
out.configuredVoiceFound = out.voices.some((x) => x.isConfigured);

const caps = await hg('/v3/videos/voice-capabilities' + (voiceId ? '?voice_id=' + encodeURIComponent(voiceId) : ''));
out.voiceCapabilities = { status: caps.status, data: caps.json?.data ?? caps.text.slice(0, 500) };

await mkdir('out', { recursive: true });
await writeFile('out/probe.json', JSON.stringify(out, null, 2));
for (const l of looks) console.log('look: ' + JSON.stringify({ name: l.name, type: l.type, engines: l.engines, status: l.status, configured: l.isConfigured, w: l.w, h: l.h }));
if (out.configuredLookDirect) console.log('configured look (direct): ' + JSON.stringify({ status: out.configuredLookDirect.status, name: out.configuredLookDirect.data?.name, type: out.configuredLookDirect.data?.avatar_type, engines: out.configuredLookDirect.data?.supported_api_engines }));
for (const x of out.voices) console.log('voice: ' + JSON.stringify({ name: x.name, mode: x.mode, status: x.status, configured: x.isConfigured }));
if (out.voicesError) console.log('voices error: ' + out.voicesError);
console.log('voice capabilities: ' + JSON.stringify(out.voiceCapabilities).slice(0, 1500));
console.log('plan fields: ' + JSON.stringify(Object.keys(out.user.plan || {})) + ' account keys: ' + JSON.stringify(out.user.keys));
console.log('Probe done: looks ' + looks.length + ', configured avatar found: ' + out.configuredAvatarFound + ', voices ' + out.voices.length + ', configured voice found: ' + out.configuredVoiceFound);
