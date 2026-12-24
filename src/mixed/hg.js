// Small HeyGen API helpers for the mixed builder. Never logs keys or balances.
const BASE = 'https://api.heygen.com';
const KEY = process.env.HEYGEN_API_KEY;

export async function hg(path, opts = {}) {
  const r = await fetch(BASE + path, {
    ...opts,
    headers: { 'x-api-key': KEY, Accept: 'application/json', ...(opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) },
  });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch {}
  return { ok: r.ok, status: r.status, json, text };
}

export async function download(url, file) {
  const { writeFile } = await import('node:fs/promises');
  const r = await fetch(url);
  if (!r.ok) throw new Error('Download failed ' + r.status);
  await writeFile(file, Buffer.from(await r.arrayBuffer()));
  return file;
}
