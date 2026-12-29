// The ribbon is decorative. All plots below use timestamped samples only.
function ribbon(canvas) {
  if (!canvas) return;
  const dpr = Math.min(devicePixelRatio * 1.35, 2.4);
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  let seed = 127;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tone = Number(
    getComputedStyle(document.body).getPropertyValue("--hue"),
  );
  const hue = (n) => (tone + n + 360) % 360;
  const x0 = w * 0.763,
    y0 = h * 0.54,
    s = Math.min(h / 214, w / 620);
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 380; i++) {
    const x = w * (0.3 + 0.7 * random()),
      y = random() * h,
      r = random() ** 4 * 1.25 + 0.14;
    ctx.fillStyle = "rgba(255,230,252," + random() * 0.72 + ")";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.translate(x0, y0);
  ctx.scale(s, s);
  ctx.rotate(-0.43);
  // A twisted annulus with filaments, a bright rim and a diffuse bloom pass.
  for (let pass = 0; pass < 2; pass++) {
    const count = pass ? 155 : 30;
    for (let j = 0; j < count; j++) {
      const t = j / count,
        v = (t - 0.5) * 2;
      const grad = ctx.createLinearGradient(-150, 0, 160, 40);
      const alpha = pass ? 0.11 + 0.27 * Math.pow(Math.abs(v), 5) : 0.032;
      for (const [p, offset, light] of [
        [0, -39, 64],
        [0.24, -20, 75],
        [0.49, 4, 70],
        [0.77, 14, 72],
        [1, -28, 68],
      ]) {
        grad.addColorStop(
          p,
          "hsla(" + hue(offset + v * 12) + ",98%," + light + "%," + alpha + ")",
        );
      }
      ctx.strokeStyle = grad;
      ctx.lineWidth = pass ? 0.55 + 0.6 * Math.abs(v) ** 16 : 11;
      ctx.beginPath();
      for (let n = 0; n <= 440; n++) {
        const a = (n * Math.PI) / 220;
        const r =
          111 +
          13 * Math.cos(3 * a + 0.4 + v * 0.9) +
          v * (32 + 14 * Math.sin(a * 2));
        const x = 1.22 * r * Math.cos(a) + 14 * Math.sin(2 * a + v * 1.7);
        const y =
          0.67 * r * Math.sin(a) +
          22 * Math.sin(2 * a + 0.55 + v * 1.65) +
          6 * Math.cos(3 * a + 0.4);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
}
function chart(canvas, points, key, hover) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    dpr = devicePixelRatio;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  const css = getComputedStyle(document.body);
  const color = css.getPropertyValue("--" + key).trim();
  const x0 = 38,
    x1 = w - 13,
    y0 = 11,
    y1 = h - 26;
  ctx.font = "11px Manrope, sans-serif";
  ctx.fillStyle = css.getPropertyValue("--muted");
  ctx.textBaseline = "middle";
  for (let i = 0; i <= 4; i++) {
    let y = y0 + ((y1 - y0) * i) / 4;
    ctx.fillText(100 - i * 25 + "%", 0, y);
    ctx.strokeStyle = css.getPropertyValue("--line");
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
  }
  for (let i = 0; i <= 6; i++) {
    ctx.textAlign = "center";
    ctx.fillText(
      60 - i * 10 + (document.documentElement.lang === "ru" ? "с" : "s"),
      x0 + ((x1 - x0) * i) / 6,
      h - 8,
    );
  }
  const end = Date.now();
  const runs = [];
  let run = [];
  for (const point of points) {
    if (end - point.time > 60000 || !Number.isFinite(point[key])) {
      run = [];
      continue;
    }
    if (run.length && point.time - run.at(-1).time > 2500) run = [];
    if (!run.length) runs.push(run);
    run.push({
      x: x1 - ((end - point.time) * (x1 - x0)) / 60000,
      y: y1 - (point[key] * (y1 - y0)) / 100,
      value: point[key],
      time: point.time,
    });
  }
  const fill = ctx.createLinearGradient(0, y0, 0, y1);
  fill.addColorStop(0, color + "65");
  fill.addColorStop(1, color + "04");
  for (const line of runs) {
    ctx.beginPath();
    ctx.moveTo(line[0].x, line[0].y);
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i],
        mid = (a.x + b.x) / 2;
      ctx.bezierCurveTo(mid, a.y, mid, b.y, b.x, b.y);
    }
    ctx.lineWidth = 1.9;
    ctx.strokeStyle = color;
    ctx.stroke();
    const last = line.at(-1);
    ctx.lineTo(last.x, y1);
    ctx.lineTo(line[0].x, y1);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(last.x, last.y, 3, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
  const all = runs.flat();
  const tip = canvas.nextElementSibling;
  tip.hidden = true;
  if (!all.length) {
    ctx.fillStyle = css.getPropertyValue("--muted");
    ctx.fillText(
      document.documentElement.lang === "ru" ? "Нет показаний" : "No readings",
      (x1 + x0) / 2,
      (y0 + y1) / 2 - 12,
    );
  } else if (hover != null) {
    const p = all.reduce((a, b) =>
      Math.abs(a.x - hover) < Math.abs(b.x - hover) ? a : b,
    );
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(p.x, y0);
    ctx.lineTo(p.x, y1);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    tip.hidden = false;
    tip.textContent =
      new Date(p.time).toLocaleTimeString() + " · " + p.value.toFixed(1) + "%";
    tip.style.left =
      Math.max(0, Math.min(w - tip.offsetWidth, p.x - tip.offsetWidth / 2)) +
      "px";
    tip.style.top = Math.max(-8, p.y - 48) + "px";
  }
}
