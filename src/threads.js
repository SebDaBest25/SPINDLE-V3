// Animated background: slow drifting silk threads and floating dust.
(() => {
  const canvas = document.getElementById('threads');
  const ctx = canvas.getContext('2d');
  let w, h, dpr;
  const threads = [];
  const motes = [];

  function resize() {
    dpr = window.devicePixelRatio || 1;
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function seed() {
    threads.length = 0;
    for (let i = 0; i < 14; i++) {
      threads.push({
        x0: Math.random() * 1.1 - 0.05,
        x1: Math.random() * 1.1 - 0.05,
        sway: 0.02 + Math.random() * 0.05,
        speed: 0.00015 + Math.random() * 0.0003,
        phase: Math.random() * Math.PI * 2,
        width: Math.random() < 0.25 ? 1.6 : 0.7,
        red: Math.random() < 0.45,
        alpha: 0.12 + Math.random() * 0.28,
      });
    }
    motes.length = 0;
    for (let i = 0; i < 70; i++) {
      motes.push({ x: Math.random(), y: Math.random(), r: Math.random() * 1.4 + 0.3, v: 0.00004 + Math.random() * 0.0001, a: Math.random() * 0.5 + 0.1 });
    }
  }

  let accent = '195, 42, 58';
  window.addEventListener('themechange', () => { accent = getComputedStyle(document.body).getPropertyValue('--thread').trim() || accent; });
  function draw(t) {
    ctx.clearRect(0, 0, w, h);
    for (const th of threads) {
      const s = Math.sin(t * th.speed + th.phase);
      const c = Math.cos(t * th.speed * 0.7 + th.phase);
      const xa = th.x0 * w, xb = th.x1 * w;
      ctx.beginPath();
      ctx.moveTo(xa, -20);
      ctx.bezierCurveTo(
        xa + s * th.sway * w * 3, h * 0.35,
        xb + c * th.sway * w * 3, h * 0.65,
        xb, h + 20
      );
      ctx.lineWidth = th.width;
      ctx.strokeStyle = th.red ? `rgba(${accent}, ${th.alpha + 0.1})` : `rgba(239, 230, 220, ${th.alpha * 0.45})`;
      ctx.shadowColor = th.red ? `rgba(${accent}, 0.7)` : 'transparent';
      ctx.shadowBlur = th.red ? 8 : 0;
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    for (const m of motes) {
      m.y -= m.v * 16; if (m.y < -0.02) { m.y = 1.02; m.x = Math.random(); }
      ctx.beginPath();
      ctx.arc(m.x * w + Math.sin(t * 0.0005 + m.x * 10) * 8, m.y * h, m.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(239, 230, 220, ${m.a * 0.5})`;
      ctx.fill();
    }
    requestAnimationFrame(draw);
  }

  window.addEventListener('resize', resize);
  resize(); seed(); requestAnimationFrame(draw);
})();
