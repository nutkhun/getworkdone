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
    document.querySelectorAll('main > section:not(:first-child) > .wrap').forEach((el) => {
      if (el.querySelector('[data-scrub]')) return; /* these follow the scroll instead */ el.classList.add('reveal'); io.observe(el); });
  }

  // Scroll-driven motion. Without JS or with reduced motion everything simply shows in its final state.
  if (reduce) document.querySelectorAll('svg').forEach((s) => s.pauseAnimations && s.pauseAnimations());
  const scrubs = [...document.querySelectorAll('[data-scrub]')];
  const morph = document.querySelector('[data-morph]');
  if (!reduce && 'IntersectionObserver' in window && (scrubs.length || morph)) {
    document.documentElement.classList.add('motion');
    const clamp = (v) => Math.max(0, Math.min(1, v));
    const pageTop = (el) => { let y = 0; for (let n = el; n; n = n.offsetParent) y += n.offsetTop; return y; }; // ignores transforms
    // [starts, ends] = where the element's top is in the window, as a share of its height
    const RANGE = { lit: [0.92, 0.5], card: [1, 0.62], grow: [1, 0.45] };
    let marks = [];
    let heroRun = 1;
    let heroP = 0;
    let queued = false;
    const paint = () => {
      queued = false;
      const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 4;
      marks.forEach((m) => {
        const [a, b] = RANGE[m.kind];
        const p = atEnd ? 1 : clamp((a - (m.top - scrollY) / innerHeight - m.lag) / (a - b));
        if (p !== m.p) { m.p = p; m.el.style.setProperty('--p', p.toFixed(4)); }
      });
      if (morph) { heroP = clamp(scrollY / heroRun); morph.style.setProperty('--p', heroP.toFixed(4)); }
    };
    const queue = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
    const measure = () => {
      marks = scrubs.map((el) => ({ el, kind: el.dataset.scrub, top: pageTop(el), p: -1,
        // the right-hand card of a pair follows a moment later
        lag: el.dataset.scrub === 'card' && el.offsetLeft > el.parentElement.offsetLeft + 40 ? 0.07 : 0 }));
      if (morph) heroRun = Math.max(1, morph.offsetHeight - innerHeight);
      queue();
    };
    measure();
    addEventListener('scroll', queue, { passive: true });
    addEventListener('resize', measure);
    addEventListener('load', measure);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);

    // Illustrations draw themselves once, when their card is on screen; loops rest while off screen
    const draw = new IntersectionObserver((es) => es.forEach((en) => {
      en.target.classList.toggle('live', en.isIntersecting);
      if (en.isIntersecting) en.target.classList.add('drawn');
    }), { threshold: 0.35 });
    document.querySelectorAll('.pillar-art').forEach((el) => draw.observe(el));

    // Light follows the pointer across the cards
    document.querySelectorAll('.pillar').forEach((el) => el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - r.left}px`);
      el.style.setProperty('--my', `${e.clientY - r.top}px`);
    }));

    if (morph) logoMorph(morph, () => heroP);
  }

  // Loose, drifting points pull together into the G logo as the hero scrolls
  function logoMorph(root, progress) {
    const cv = root.querySelector('canvas.morph');
    const g = cv.getContext('2d');
    if (!g) return;
    const small = innerWidth < 700;
    const LINKED = small ? 34 : 80;
    const STEP = small ? 3 : 2; // fewer, larger points on phones
    let w = 0; let h = 0; let pts = []; let raf = 0; let shown = true;
    const mouse = { x: -999, y: -999 };
    const size = () => {
      const d = Math.min(devicePixelRatio || 1, 2);
      w = cv.clientWidth; h = cv.clientHeight;
      cv.width = Math.round(w * d); cv.height = Math.round(h * d);
      g.setTransform(d, 0, 0, d, 0, 0);
    };
    const logo = new Image();
    logo.onload = () => {
      const N = 128;
      const o = document.createElement('canvas'); o.width = o.height = N;
      const og = o.getContext('2d', { willReadFrequently: true });
      og.drawImage(logo, 0, 0, N, N);
      let px;
      try { px = og.getImageData(0, 0, N, N).data; } catch { return; }
      const spots = [];
      for (let y = 0; y < N; y += STEP) for (let x = 0; x < N; x += STEP) {
        const i = (y * N + x) * 4;
        if (px[i + 3] > 150) spots.push([x / N - 0.5, y / N - 0.5, `rgb(${px[i]},${px[i + 1]},${px[i + 2]})`]);
      }
      for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
      pts = spots.map(([tx, ty, c], i) => ({
        tx, ty, c, x: Math.random(), y: Math.random(), a: Math.random() * 6.28, s: 0.4 + Math.random() * 0.8,
        late: Math.random() * 0.3, r: i < LINKED ? 1.7 : 0.6 + Math.random() * 0.5, lead: i < LINKED,
      }));
      size();
      run();
    };
    logo.src = '/logo-mark.png';
    function frame(t) {
      raf = 0;
      g.clearRect(0, 0, w, h);
      const p = progress();
      const side = Math.min(w * 0.72, h * 0.56, 480);
      const cell = Math.max(2, (side / 128) * STEP * 0.78);
      const time = t / 1000;
      const lead = [];
      for (const q of pts) {
        // each point leaves at its own moment, then eases into place
        let k = Math.max(0, Math.min(1, (p - 0.12 - q.late * 0.8) / 0.5));
        k = k * k * (3 - 2 * k);
        let x = q.x * w + Math.cos(time * 0.16 * q.s + q.a) * 34;
        let y = q.y * h + Math.sin(time * 0.2 * q.s + q.a) * 30;
        const dx = x - mouse.x; const dy = y - mouse.y; const d = Math.hypot(dx, dy);
        if (d < 150 && d > 0) { const f = (1 - d / 150) * 26; x += (dx / d) * f; y += (dy / d) * f; }
        const swirl = Math.sin(k * Math.PI) * 90;
        x += (w / 2 + q.tx * side - x) * k + Math.cos(q.a) * swirl;
        y += (h / 2 + q.ty * side - y) * k + Math.sin(q.a) * swirl;
        const r = q.r * 2 + (cell - q.r * 2) * k;
        g.globalAlpha = (q.lead ? 0.75 : 0.22) + (0.95 - (q.lead ? 0.75 : 0.22)) * k;
        g.fillStyle = k > 0.5 ? q.c : '#6db8ff';
        g.fillRect(x - r / 2, y - r / 2, r, r);
        if (q.lead) lead.push([x, y]);
      }
      const web = 1 - Math.min(1, p / 0.45);
      if (web > 0) {
        g.strokeStyle = '#3d9bff'; g.lineWidth = 1;
        for (let i = 0; i < lead.length; i++) for (let j = i + 1; j < lead.length; j++) {
          const d = Math.hypot(lead[i][0] - lead[j][0], lead[i][1] - lead[j][1]);
          if (d < 140) { g.globalAlpha = (1 - d / 140) * 0.3 * web; g.beginPath(); g.moveTo(...lead[i]); g.lineTo(...lead[j]); g.stroke(); }
        }
      }
      run();
    }
    function run() { if (!raf && shown && !document.hidden && pts.length) raf = requestAnimationFrame(frame); }
    addEventListener('resize', size);
    document.addEventListener('visibilitychange', run);
    root.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; const r = cv.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; });
    root.addEventListener('pointerleave', () => { mouse.x = mouse.y = -999; });
    new IntersectionObserver((es) => { shown = es[es.length - 1].isIntersecting; run(); }).observe(root);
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
