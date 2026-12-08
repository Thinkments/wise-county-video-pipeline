import { google } from 'googleapis';
import { config, todayInChicago } from './config.js';
import { log } from './logger.js';

function getAuth() {
  const o = new google.auth.OAuth2(config.google.clientId, config.google.clientSecret);
  o.setCredentials({ refresh_token: config.google.refreshToken });
  return o;
}

async function exportDoc(drive, file) {
  const t = await drive.files.export({ fileId: file.id, mimeType: 'text/plain' });
  return String(t.data).trim();
}

export async function getTodaysScript() {
  const today = todayInChicago();
  const { prefix, docId, text } = config.script;

  if (text) {
    log('Using script text passed to this run');
    return { fileId: '', fileName: 'Script passed to run (' + prefix + ')', script: text.trim(), date: today };
  }

  const drive = google.drive({ version: 'v3', auth: getAuth() });

  if (docId) {
    const f = (await drive.files.get({ fileId: docId, fields: 'id,name' })).data;
    log('Using doc "' + f.name + '"');
    return { fileId: f.id, fileName: f.name, script: await exportDoc(drive, f), date: today };
  }

  log('Looking for "' + prefix + '" script dated ' + today);
  const base = "name contains '" + today + "' and mimeType='application/vnd.google-apps.document' and trashed=false";
  const queries = [base];
  if (config.google.scriptsFolderId) queries.unshift("'" + config.google.scriptsFolderId + "' in parents and " + base);

  for (const q of queries) {
    const r = await drive.files.list({ q, orderBy: 'modifiedTime desc', pageSize: 20, fields: 'files(id,name,modifiedTime)' });
    // Drive's "contains" matches word prefixes only, so filter on the name's start here.
    const f = (r.data.files || []).find((x) => x.name.toLowerCase().startsWith(prefix.toLowerCase()));
    if (f) {
      log('Found: "' + f.name + '"');
      return { fileId: f.id, fileName: f.name, script: await exportDoc(drive, f), date: today };
    }
  }
  throw new Error('No "' + prefix + '" script found for ' + today);
}
