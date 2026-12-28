// SVR and TEXTIN download pages (they come from the old Worker; functions/_middleware.js adds this file):
// the download starts by itself right after the sign-in, instead of waiting for a click or the email.
(() => {
  const box = document.getElementById('mbox');
  if (!box) return;
  const ua = navigator.userAgent;
  const pc = /Windows NT/.test(ua) ? 'win' : /Macintosh/.test(ua) && !navigator.maxTouchPoints ? 'mac' : '';
  let started = false;
  new MutationObserver(() => {
    if (box.querySelector('.spin')) { started = false; return; }   // a new sign-in
    const a = box.querySelector('a.pri[data-dl]');
    if (!a || started) return;
    const forMac = /Mac/.test(a.textContent);
    if (pc !== (forMac ? 'mac' : 'win')) return;   // not on a phone, nor the other computer's file
    started = true;
    setTimeout(() => a.isConnected && a.click(), 400);
  }).observe(box, { childList: true, subtree: true });
})();
