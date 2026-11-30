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
