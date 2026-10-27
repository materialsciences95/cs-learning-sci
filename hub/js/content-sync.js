// Recover only the exact versions in the active hub's handoff catalogue. The
// server verifies size and SHA-256 before making any received bytes visible.
export async function sendContent(call, entry, blob, chunkSize = 4 * 1024 * 1024) {
  let offset = 0;
  for (let tries = 0; tries < Math.ceil(blob.size / chunkSize) + 8; tries++) {
    const response = await call('/api/content?path=' + encodeURIComponent(entry.path) +
      '&sha256=' + entry.sha256 + '&offset=' + offset,
    { method: 'POST', body: blob.slice(offset, offset + chunkSize) });
    const result = await response.json();
    if (!response.ok && !(response.status === 409 && Number.isSafeInteger(result.offset))) throw Object.assign(new Error(result.error || 'content recovery refused'), { status: response.status });
    if (result.saved && response.ok) return true;
    if (!Number.isSafeInteger(result.offset) || result.offset < 0 || result.offset > blob.size) throw new Error('invalid content recovery offset');
    offset = result.offset;
  }
  throw new Error('content recovery made no progress');
}
export async function fillMissing({ call, root, read, progress = () => {}, refused = () => {} }) {
  const response = await call('/api/content', { cache: 'no-store', quiet: true });
  if (response.status === 404) return { missing: 0, sent: 0, conflicts: 0 }; // older hub
  if (!response.ok) throw new Error('could not read missing content');
  const catalogue = await response.json();
  // Another workspace's catalogue: nothing for this one, and nothing the reader need say.
  if (catalogue.root !== root || !Array.isArray(catalogue.files)) throw Object.assign(new Error('content belongs to a different workspace'), { elsewhere: true });
  let sent = 0, conflicts = 0;
  for (const entry of catalogue.files) {
    if (entry.conflict) { conflicts++; continue; }
    const blob = await read(entry);
    if (!blob || blob.size !== entry.size) continue;
    try { await sendContent(call, entry, blob, catalogue.chunkSize); }
    catch (error) {
      if (error.status === 422) { refused(entry); continue; }
      if (error.status === 409) continue; // another contributor may have completed it
      throw error;
    }
    sent++;
    progress({ sent, total: catalogue.files.length });
  }
  return { missing: catalogue.files.length - sent, sent, conflicts };
}
