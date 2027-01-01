(() => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const css = getComputedStyle(document.documentElement);
  const colour = name => css.getPropertyValue(`--${name}`).trim();
  const $ = id => document.getElementById(id);

  const SHAPES = ['circle', 'square', 'diamond'];
  const KINDS = ['coral', 'yellow', 'pink'].map((name, i) => ({ fill: colour(name), shape: SHAPES[i] }));
  const PIPE = 32;
  const MESSAGE = 23;
  const WARM_UP_SECONDS = 45;

  function startNetwork() {
    const stage = $('stage');
    const canvas = stage.querySelector('canvas');
    const pen = canvas.getContext('2d');
    const portrait = () => stage.clientHeight > stage.clientWidth;
    const size = () => portrait()
      ? { length: stage.clientHeight, breadth: stage.clientWidth }
      : { length: stage.clientWidth, breadth: stage.clientHeight };
    const place = (u, v) => portrait() ? [v, u] : [u, v];

    const network = createNetwork(size());
    const sourceSize = () => Math.min(96, network.layout.breadth * 0.24);

    const add = (tag, className, text) => {
      const el = document.createElement(tag);
      el.className = className;
      el.textContent = text;
      stage.append(el);
      return el;
    };
    const sources = ['MQTT', 'OPC-UA', 'HTTP'].map(name => add('span', 'source', name));
    const queueLabel = add('span', '', 'Queue');
    const storageLabel = add('span', '', 'Storage');
    const buttons = network.services.map((_, i) => {
      const button = add('button', '', '');
      button.type = 'button';
      button.innerHTML = '<span class="eyes"><i></i><i></i></span><b></b>';
      button.addEventListener('click', () => { network.toggle(i); paint(); });
      return button;
    });

    function moveTo(el, u, v) {
      const [x, y] = place(u, v);
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
    }

    function fit() {
      const ratio = Math.min(devicePixelRatio || 1, 2);
      canvas.width = stage.clientWidth * ratio;
      canvas.height = stage.clientHeight * ratio;
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      network.resize(size());
      const { layout } = network;
      const between = layout.breadth / 3;
      sources.forEach((el, i) => moveTo(el, layout.source, layout.lane(i)));
      buttons.forEach((el, i) => moveTo(el, layout.service, layout.lane(i)));
      moveTo(queueLabel, layout.queue - (portrait() ? 44 : 64), between);
      moveTo(storageLabel, layout.store - (portrait() ? 20 : 44), between);
      paint();
    }

    function bar(u1, u2, v, thick, fill) {
      const [x, y] = place(u1, v - thick / 2);
      const [w, h] = place(u2 - u1, thick);
      pen.fillStyle = fill;
      pen.beginPath();
      pen.roundRect(x, y, w, h, Math.min(w, h) / 2);
      pen.fill();
    }

    function shape({ fill, shape: form }, u, v, side) {
      const [x, y] = place(u, v);
      pen.fillStyle = fill;
      pen.beginPath();
      if (form === 'circle') {
        pen.arc(x, y, side / 2, 0, 7);
        pen.fill();
        return;
      }
      pen.save();
      pen.translate(x, y);
      if (form === 'diamond') { pen.rotate(Math.PI / 4); side *= 0.84; }
      pen.roundRect(-side / 2, -side / 2, side, side, side * 0.24);
      pen.fill();
      pen.restore();
    }

    function paint() {
      const { layout, messages, tiles, services, stats } = network;
      pen.clearRect(0, 0, stage.clientWidth, stage.clientHeight);
      const track = colour('cobalt-deep');
      for (let i = 0; i < 3; i++) bar(layout.source, layout.store + PIPE, layout.lane(i), PIPE, track);

      const [sx, sy] = place(layout.store, 0);
      const [sw, sh] = place(layout.length - layout.store + 60, layout.breadth);
      pen.fillStyle = track;
      pen.beginPath();
      pen.roundRect(sx, sy, sw, sh, 32);
      pen.fill();

      bar(layout.queue - 24, layout.queue + 24, layout.breadth / 2, layout.breadth - 24, colour('white'));
      for (const t of tiles) shape(KINDS[t.kind], t.u, t.v, layout.tile - 7);
      for (const m of messages) if (m.state !== 'working') shape(KINDS[m.kind], m.u, m.v, MESSAGE);
      KINDS.forEach((kind, i) => shape(kind, layout.source, layout.lane(i), sourceSize()));

      buttons.forEach((button, i) => {
        const down = services[i].down > 0;
        button.classList.toggle('down', down);
        button.classList.toggle('busy', services[i].busy > 0);
        const label = down ? `Back in ${Math.ceil(services[i].down)}` : `Service ${i + 1}`;
        const text = button.lastChild;
        if (text.textContent === label) return;
        text.textContent = label;
        button.setAttribute('aria-label', down ? `Service ${i + 1} is down. Restart it` : `Take service ${i + 1} down`);
      });
      const allDown = services.every(s => s.down > 0);
      const invite = calm
        ? 'Messages from IoT devices, spread over three services.'
        : 'Tap a service to take it down. Its messages find another way.';
      const hint = allDown ? 'Everything is down. Messages wait in the queue.' : invite;
      if ($('hint').textContent !== hint) $('hint').textContent = hint;
      const score = `${stats.delivered} delivered, ${stats.lost} lost`;
      if ($('score').textContent !== score) $('score').textContent = score;
    }

    for (let i = 0; i < WARM_UP_SECONDS * 30; i++) network.step(1 / 30);
    const resized = new ResizeObserver(fit);
    resized.observe(stage);
    fit();
    if (calm) {
      buttons.forEach(b => { b.disabled = true; });
      return;
    }

    let visible = true;
    let last = 0;
    const frame = now => {
      if (!visible) return;
      network.step(Math.min((now - last) / 1000, 0.05));
      last = now;
      paint();
      requestAnimationFrame(frame);
    };
    const onScreen = new IntersectionObserver(([entry]) => {
      const resume = entry.isIntersecting && !visible;
      visible = entry.isIntersecting;
      if (resume) { last = performance.now(); requestAnimationFrame(frame); }
    });
    onScreen.observe(stage);
    requestAnimationFrame(now => { last = now; frame(now); });

    addEventListener('pointermove', event => {
      if (!visible) return;
      for (const button of buttons) {
        const box = button.getBoundingClientRect();
        const dx = event.clientX - box.x - box.width / 2;
        const dy = event.clientY - box.y - box.height / 2;
        const reach = Math.hypot(dx, dy) || 1;
        button.style.setProperty('--ex', `${dx / reach * 7}px`);
        button.style.setProperty('--ey', `${dy / reach * 4}px`);
      }
    }, { passive: true });
  }

  function fillIllustrations() {
    const OPEN_TESTS = new Set([9, 19, 28, 38, 69, 89]);
    $('tests').innerHTML = Array.from({ length: 100 }, (_, i) =>
      `<i${OPEN_TESTS.has(i) ? ' class="open"' : ''} style="--n:${i % 10 + Math.floor(i / 10)}"></i>`).join('');

    const ATTACKED = { 8: '0s', 21: '-2.3s', 16: '-4.6s' };
    $('cluster').innerHTML = Array.from({ length: 24 }, (_, i) =>
      ATTACKED[i] ? `<i class="bad" style="--d:${ATTACKED[i]}"></i>` : '<i></i>').join('');

    const fills = ['cobalt', 'coral', 'yellow', 'ink', 'mint', 'white'];
    const radii = ['50%', '24%', '50% 0'];
    const run = Array.from({ length: 12 }, (_, i) =>
      `<i style="background:var(--${fills[i % 6]});border-radius:${radii[i % 3]}"></i>`).join('');
    $('parade').innerHTML = run + run;
  }

  function playOnScreen() {
    const seen = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) target.classList.toggle('play', isIntersecting);
    });
    document.querySelectorAll('figure svg, #tests, #cluster, #parade').forEach(el => seen.observe(el));
  }

  function markCurrentSection() {
    const links = [...document.querySelectorAll('nav a')];
    const current = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        const link = links.find(a => a.hash === `#${target.id}`);
        if (isIntersecting) link.setAttribute('aria-current', 'true');
        else link.removeAttribute('aria-current');
      }
    }, { rootMargin: '-50% 0px -50% 0px' });
    links.forEach(a => current.observe(document.querySelector(a.hash)));
  }

  function copyEmail() {
    const button = $('copy');
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText('pavanrkadave@gmail.com');
        button.textContent = 'Copied';
      } catch {
        button.textContent = 'Copy failed';
      }
      setTimeout(() => { button.textContent = 'Copy email'; }, 1800);
    });
  }

  fillIllustrations();
  playOnScreen();
  markCurrentSection();
  copyEmail();
  startNetwork();
})();
