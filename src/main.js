import { appendFile, unlink } from 'node:fs/promises';
import { config, todayInChicago } from './config.js';
import { log, writeRunLog } from './logger.js';
import { getTodaysScript } from './drive.js';
import { makeVideo, downloadVideo, cleanScript, wordCount } from './heygen.js';
import { uploadToYouTube } from './youtube.js';
import { updateSite } from './site-update.js';

function titleFor(date) {
  return config.script.prefix.toLowerCase().includes('roundup')
    ? 'Wise County Council Roundup - ' + date
    : "What's New in Wise County - " + date;
}

async function summary(lines) {
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n').catch(() => {});
}

async function main() {
  log('=== Wise County Video Pipeline ===');
  if (config.dryRun) log('DRY RUN');
  if (config.testMode) log('TEST RUN: makes the video only, no YouTube, site update or run log');

  const miss = [];
  if (!config.heygen.apiKey) miss.push('HEYGEN_API_KEY');
  if (config.heygen.mode === 'avatar') {
    if (!config.heygen.avatarId) miss.push('HEYGEN_AVATAR_ID');
    if (!config.heygen.voiceId) miss.push('HEYGEN_VOICE_ID');
  }
  if (!config.script.text) {
    if (!config.google.clientId) miss.push('GOOGLE_CLIENT_ID');
    if (!config.google.clientSecret) miss.push('GOOGLE_CLIENT_SECRET');
    if (!config.google.refreshToken) miss.push('GOOGLE_REFRESH_TOKEN');
  }
  if (miss.length) throw new Error('Missing secrets: ' + miss.join(', '));

  let si, ytId, ytUrl, dur, lp;
  try {
    log('STEP 1/5 - Fetching script');
    si = await getTodaysScript();
    const spoken = cleanScript(si.script);
    log('Script: ' + si.fileName + ' (' + wordCount(spoken) + ' words)');
    if (wordCount(spoken) > config.maxScriptWords) {
      throw new Error('Script is ' + wordCount(spoken) + ' words, over the ' + config.maxScriptWords + '-word limit (about 3 minutes). Stopped before HeyGen so nothing was charged.');
    }
    if (config.dryRun) { await writeRunLog({ date: si.date, scriptFile: si.fileName, status: 'dry-run' }); return; }

    const title = titleFor(si.date);
    log('STEP 2/5 - Making the HeyGen video (' + config.heygen.mode + ' mode)');
    let v;
    if (config.heygen.mode === 'mixed') {
      // Corey's avatar opens, the reused AI line and ThinkMents closing bookend it, his cloned voice carries the middle.
      const { buildMixed, uploadToHeygenMedia } = await import('./mixed/build.js');
      const show = config.script.prefix.toLowerCase().includes('roundup') ? 'Wise County Council Roundup' : "What's New in Wise County";
      const r = await buildMixed({ script: spoken, show, date: si.date, outDir: 'out' });
      log('Mixed video: ' + Math.round(r.report.totalSeconds) + ' s, new HeyGen charges about $' + (r.report.newCharges.avatar + r.report.newCharges.voice).toFixed(2));
      if (config.testMode) await uploadToHeygenMedia(r.file, 'video/mp4');
      v = { duration: r.report.totalSeconds, localFile: r.file, pageUrl: '' };
    } else {
      v = await makeVideo(spoken, title);
    }
    dur = v.duration;
    log('Video ready: ' + (dur ? Math.round(dur) + ' s' : 'length unknown') + (v.pageUrl ? ' ' + v.pageUrl : ''));
    await summary([
      '## ' + title + (config.testMode ? ' (test)' : ''),
      '- Script: ' + si.fileName + ', ' + wordCount(spoken) + ' words',
      '- Length: ' + (dur ? Math.round(dur) + ' seconds' : 'unknown'),
      '- Voice speed: ' + config.heygen.voiceSpeed + 'x, mode: ' + config.heygen.mode,
      v.pageUrl ? '- HeyGen page: ' + v.pageUrl : '',
    ]);

    if (config.testMode) { log('=== Test run complete ==='); return; }

    lp = v.localFile || (await downloadVideo(v.videoUrl));
    log('STEP 3/5 - Uploading to YouTube');
    const yt = await uploadToYouTube(lp, { title, date: si.date });
    ytId = yt.videoId; ytUrl = yt.videoUrl;
    log('STEP 4/5 - Updating site');
    await updateSite({ videoUrl: ytUrl, videoId: ytId, title, date: si.date, duration: dur });
    if (lp && !v.localFile) await unlink(lp).catch(() => {});
    log('STEP 5/5 - Logging');
    log('=== Pipeline complete === YouTube: ' + ytUrl);
    await summary(['- YouTube: ' + ytUrl]);
    await writeRunLog({ date: si.date, scriptFile: si.fileName, videoId: ytId, videoUrl: ytUrl, duration: dur, status: 'success' });
  } catch (e) {
    log('FAILED: ' + e.message);
    await summary(['## Run failed', '', e.message]);
    if (!config.testMode) {
      await writeRunLog({ date: si?.date || todayInChicago(), scriptFile: si?.fileName, videoId: ytId, videoUrl: ytUrl, status: 'failed', error: e.message });
    }
    process.exit(1);
  }
}

main();
