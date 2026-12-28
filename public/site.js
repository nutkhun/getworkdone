(() => {
  // Mobile menu
  const btn = document.querySelector('.menu-btn');
  const nav = document.getElementById('site-nav');
  if (btn && nav) btn.addEventListener('click', () => {
    const open = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', open);
    nav.classList.toggle('open', open);
  });

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Scroll progress line under the header
  const bar = document.querySelector('.progress i');
  if (bar) {
    const upd = () => {
      const max = document.documentElement.scrollHeight - innerHeight;
      bar.style.width = `${max > 0 ? Math.min(100, (scrollY / max) * 100) : 0}%`;
    };
    addEventListener('scroll', upd, { passive: true }); upd();
  }

  // "Scroll" cue in the big hero jumps to the next section
  document.querySelectorAll('.scroll-cue').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    const next = a.closest('section')?.nextElementSibling;
    if (next) next.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
  }));

  // Fade sections in as they scroll into view
  if ('IntersectionObserver' in window && !reduce) {
    const io = new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { rootMargin: '0px 0px -8% 0px' });
    document.querySelectorAll('main > section:not(:first-child) > .wrap').forEach((el) => { el.classList.add('reveal'); io.observe(el); });
  }

  // App download pages: sign in with Google, then this device's file downloads at once; the others have a button
  const device = /Android/i.test(navigator.userAgent) ? 'android' : /Windows NT/.test(navigator.userAgent) ? 'win'
    : /Macintosh/.test(navigator.userAgent) && !navigator.maxTouchPoints ? 'mac' : '';
  document.querySelectorAll('[data-gate]').forEach((gate) => {
    const $ = (s) => gate.querySelector(s);
    const show = (step) => gate.querySelectorAll('[data-step]').forEach((el) => { el.hidden = el.dataset.step !== step; });
    const err = (m) => { const e = $('[data-err]'); e.textContent = m; e.hidden = !m; };
    const app = gate.dataset.app;
    const key = `gwd-dl-${app}`;
    async function unlock(credential, again) {
      err('');
      try {
        const res = await fetch('/api/download-auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ app, credential }) });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || 'Sign-in did not work. Please try again.');
        try { sessionStorage.setItem(key, credential); } catch {}
        gate.querySelectorAll('[data-hi]').forEach((el) => { el.textContent = `Hi ${out.name || out.email}!`; });
        if (out.files && out.files.length) {
          const box = $('[data-files]');
          box.replaceChildren(...out.files.map((f) => {
            const a = document.createElement('a');
            a.className = 'btn btn-primary'; a.href = f.url; a.rel = 'noopener';
            a.textContent = (f.label || 'Download') + (f.size ? ` · ${f.size}` : '');
            return a;
          }));
          const n = out.files.findIndex((f) => f.os && f.os === device);
          $('[data-started]').textContent = n < 0 ? 'Choose your download:' : again ? 'Ready to download:' : 'Your download is starting. If it doesn’t, use the button:';
          if (n > 0) box.prepend(box.children[n]);
          const m = $('[data-mailed]');
          m.textContent = out.emailed ? `We also emailed the link to ${out.email}.` : 'We couldn’t email you the link just now. You can download it here.';
          m.hidden = false;
          show('files');
          if (n >= 0 && !again) box.firstElementChild.click();
        } else show('wait');
      } catch (e) { if (again) { try { sessionStorage.removeItem(key); } catch {} } else err(e.message); show('signin'); }
    }
    let saved = null;
    try { saved = sessionStorage.getItem(key); } catch {}
    if (saved) unlock(saved, true);
    const client = gate.dataset.client;
    const start = () => {
      if (!window.google || !google.accounts || !google.accounts.id) return false;
      if (!client) { err('Google sign-in is not set up for this page yet.'); return true; }
      google.accounts.id.initialize({ client_id: client, callback: (r) => unlock(r.credential), ux_mode: 'popup' });
      google.accounts.id.renderButton($('[data-gbtn]'), { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: 300 });
      return true;
    };
    if (!start()) { let n = 0; const t = setInterval(() => { if (start() || ++n > 40) clearInterval(t); }, 250); }
  });

  // Tabs with an animated step-by-step flow
  document.querySelectorAll('[data-tabs]').forEach((root) => {
    const tabs = [...root.querySelectorAll('[data-tab]')];
    const panels = [...root.querySelectorAll('[data-panel]')];
    let timer;
    function play(panel) {
      clearInterval(timer);
      const steps = [...panel.querySelectorAll('[data-step]')];
      if (reduce) { steps.forEach((s) => s.classList.add('on')); return; }
      let i = 0;
      const tick = () => {
        steps.forEach((s, k) => { s.classList.toggle('on', k <= i); s.classList.toggle('now', k === i); });
        i = (i + 1) % (steps.length + 1);
        if (i === 0) steps.forEach((s) => s.classList.remove('now'));
      };
      tick();
      timer = setInterval(tick, 1600);
    }
    function select(n) {
      tabs.forEach((t, k) => t.setAttribute('aria-selected', k === n));
      panels.forEach((p, k) => { p.hidden = k !== n; });
      if (panels[n]) play(panels[n]);
    }
    tabs.forEach((t, k) => t.addEventListener('click', () => select(k)));
    select(0);
  });

  // Category filters
  document.querySelectorAll('[data-filter]').forEach((root) => {
    const buttons = [...root.querySelectorAll('[data-cat]')];
    const items = [...root.querySelectorAll('[data-item-cat]')];
    buttons.forEach((b) => b.addEventListener('click', () => {
      buttons.forEach((x) => x.setAttribute('aria-pressed', x === b));
      const cat = b.dataset.cat;
      items.forEach((it) => { it.hidden = cat !== '*' && it.dataset.itemCat !== cat; });
    }));
  });

  // Contact form
  document.querySelectorAll('form[data-contact]').forEach((form) => {
    const status = form.querySelector('.form-status');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submit = form.querySelector('[type=submit]');
      submit.disabled = true;
      status.textContent = 'Sending…';
      try {
        const res = await fetch(form.dataset.endpoint || '/api/contact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.fromEntries(new FormData(form))),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || 'Could not send. Please email us instead.');
        form.reset();
        status.textContent = form.dataset.success || 'Thanks!';
      } catch (err) {
        status.textContent = err.message;
      } finally {
        submit.disabled = false;
      }
    });
  });
})();
