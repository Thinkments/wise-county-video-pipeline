// Private test of the mixed format: builds the video, puts it in Corey's own HeyGen media, logs only IDs and costs.
import { readFile, access } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { buildMixed, uploadToHeygenMedia } from './build.js';

const script = (process.env.SCRIPT_TEXT || '').trim();
if (!script) throw new Error('No script text');
const spec = process.env.MIXED_SLIDES_SPEC ? JSON.parse(await readFile(process.env.MIXED_SLIDES_SPEC, 'utf8')) : null;
const reuseDir = process.env.REUSE_DIR || '';
const reuseFrom = reuseDir && (await access(reuseDir + '/mixed-test.mp4').then(() => true, () => false)) ? reuseDir : null;
if (reuseDir && !reuseFrom) console.log('[mixed] Earlier test files not found; will not reuse its voice');

const { file, report } = await buildMixed({ script, slidesSpec: spec, hookTitle: process.env.MIXED_HOOK_TITLE || null, reuseFrom, date: new Date().toISOString().slice(0, 10) });
await uploadToHeygenMedia(file, 'video/mp4');
await uploadToHeygenMedia('out/frames.png', 'image/png');
console.log('report: ' + JSON.stringify(report));
execFileSync('rm', ['-rf', 'out/work']);
