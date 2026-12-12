// The trust page: say how the page arrived, show the authority's fingerprint,
// open the steps for the kind of device this is, and send a device that
// already trusts the hub straight on to the reader.
const state = document.getElementById('state');
const secure = location.protocol === 'https:';
state.textContent = secure
  ? 'This page reached you encrypted. If your browser showed no warning on the way here, this device already trusts the hub.'
  : 'This page reached you unencrypted, which is fine for this page only: it holds nothing private. The reader itself is only served over HTTPS.';
state.classList.toggle('ok', secure);
const open = document.getElementById('open');
open.href = 'https://' + location.host + '/';

fetch('/api/trust').then((r) => r.json()).then((t) => {
  // In groups of four bytes, so it can be compared a piece at a time.
  document.getElementById('print').textContent = t.fingerprint.split(':').reduce((out, b, i) => out + (i && i % 8 === 0 ? '\n' : i ? ':' : '') + b, '');
  document.getElementById('print').style.whiteSpace = 'pre';
  document.getElementById('broad').hidden = t.scope !== 'broad';
  if (!t.address) return;
  document.getElementById('name').textContent = new URL(t.address).hostname;
  open.href = t.address + '/';
  // Typed without https:// (or opened at an address): if this device already trusts the hub, the encrypted page answers,
  // and there is nothing to do here. A device that does not trust it yet gets a failed connection, and stays to read
  // the steps. (No answer is read: only whether the connection could be made. "?stay" keeps the page.)
  if (secure || new URLSearchParams(location.search).has('stay')) return;
  fetch(t.address + '/api/trust', { mode: 'no-cors', cache: 'no-store' }).then(() => {
    state.textContent = 'This device already trusts the hub. Opening the reader…';
    state.classList.add('ok');
    location.replace(t.address + '/');
  }, () => {});
}).catch(() => { document.getElementById('print').textContent = 'could not be fetched'; });

const ua = navigator.userAgent;
const os = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(ua) ? 'android' : /Mac/.test(ua) ? 'mac' : /Windows/.test(ua) ? 'windows' : 'linux';
document.querySelector(`#steps details[data-os="${os}"]`)?.setAttribute('open', '');   // the removal steps stay shut until asked for
