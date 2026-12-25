// Settings come from environment variables (GitHub Actions secrets and inputs).
const num = (v, d) => (v === undefined || v === '' || isNaN(Number(v)) ? d : Number(v));

export const config = {
  heygen: {
    apiKey: process.env.HEYGEN_API_KEY,
    avatarId: process.env.HEYGEN_AVATAR_ID,
    voiceId: process.env.HEYGEN_VOICE_ID,
    baseUrl: 'https://api.heygen.com',
    // "agent" = HeyGen Video Agent (brand kit, b-roll, captions); "avatar" = plain avatar on a color background.
    // "mixed" = his avatar only for the opening, AI line and closing; cloned voice and our own footage and cards in the middle (about $0.22 a video).
    mode: process.env.HEYGEN_MODE || 'mixed',
    brandKitName: process.env.HEYGEN_BRAND_KIT_NAME || 'Local News Desk',
    // Normal news pace. HeyGen allows 0.5 to 1.5.
    // Where the avatar appears. Video Agent builds the scene from this text.
    scene: process.env.HEYGEN_SCENE || 'a generic podcast studio, not a real or recognizable place: dark acoustic-panel wall, warm practical lights, a podcast mic on a boom arm, and a large screen behind him that shows the headlines. No kitchen, sink, appliances or home interior anywhere in the shot.',
    voiceSpeed: Math.min(1.5, Math.max(0.5, num(process.env.HEYGEN_VOICE_SPEED, 1.1))),
  },
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    refreshToken: process.env.GOOGLE_REFRESH_TOKEN,
    scriptsFolderId: process.env.DRIVE_SCRIPTS_FOLDER_ID,
  },
  script: {
    // Which Drive doc to use: its name starts with this prefix and contains today's date.
    prefix: process.env.SCRIPT_PREFIX || 'Wise County Briefing',
    // Optional overrides, used for test runs.
    docId: process.env.SCRIPT_DOC_ID || '',
    text: process.env.SCRIPT_TEXT || '',
    timeZone: 'America/Chicago',
  },
  youtube: {
    channelPlaylistId: process.env.YOUTUBE_PLAYLIST_ID || '',
    defaultPrivacy: process.env.YOUTUBE_PRIVACY || 'public',
  },
  logging: {
    sheetId: process.env.LOG_SHEET_ID || '1hSj79AGsSfUMAelXmN-qlXiH1E5cgZIHL2fwmwH7maI',
    tabName: process.env.LOG_TAB_NAME || 'VideoRuns',
  },
  site: {
    netlifyBuildHook: process.env.NETLIFY_BUILD_HOOK,
    siteRepo: process.env.SITE_REPO || 'Thinkments/wise-county-news',
    // The built-in Actions token cannot write to another repo, so a PAT is needed here.
    token: process.env.SITE_REPO_TOKEN || process.env.GITHUB_TOKEN,
  },
  // Test runs make the video but skip YouTube, the site update and the run log.
  testMode: ['1', 'true', 'yes'].includes(String(process.env.TEST_MODE || '').toLowerCase()),
  dryRun: process.argv.includes('--dry-run'),
  // Stop before HeyGen when a script is far longer than a 90-second read, so a long doc can't run up a big render bill.
  maxScriptWords: num(process.env.MAX_SCRIPT_WORDS, 450),
  maxPollMinutes: num(process.env.HEYGEN_MAX_POLL_MINUTES, 45),
  pollIntervalMs: 20000,
};

export function todayInChicago() {
  return new Date().toLocaleDateString('en-CA', { timeZone: config.script.timeZone });
}
