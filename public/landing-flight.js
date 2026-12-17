// The bee traces each request and reply on a single continuous route.
export function startFlight(canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const honey = "#ffcc68";
  const sage = "#c4d6ba";
  const paper = "#252720";
  const home = [25, 30];
  const specialist = [451, 116];
  const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");

  // Sample the curves once so the messenger can travel at a constant speed.
  function makeLane(start, segments) {
    const path = new Path2D();
    const stops = [{ x: start[0], y: start[1], distance: 0 }];
    let [x, y] = start;
    path.moveTo(x, y);
    for (const [ax, ay, bx, by, endX, endY] of segments) {
      path.bezierCurveTo(ax, ay, bx, by, endX, endY);
      for (let step = 1; step <= 48; step++) {
        const t = step / 48;
        const s = 1 - t;
        const px = s ** 3 * x + 3 * s * s * t * ax + 3 * s * t * t * bx + t ** 3 * endX;
        const py = s ** 3 * y + 3 * s * s * t * ay + 3 * s * t * t * by + t ** 3 * endY;
        const last = stops[stops.length - 1];
        stops.push({ x: px, y: py, distance: last.distance + Math.hypot(px - last.x, py - last.y) });
      }
      [x, y] = [endX, endY];
    }
    return { path, stops, length: stops[stops.length - 1].distance };
  }

  const question = makeLane(home, [
    [92, 24, 134, 146, 218, 110],
    [303, 74, 251, 0, 216, 48],
    [170, 116, 344, 148, ...specialist],
  ]);
  const reply = makeLane(specialist, [
    [334, 165, 171, 143, 113, 79],
    [77, 40, 49, 60, ...home],
  ]);

  function pose(lane, progress) {
    const distance = progress * lane.length;
    const i = lane.stops.findIndex((point, index) => index > 0 && point.distance >= distance);
    const b = lane.stops[i];
    const a = lane.stops[i - 1];
    const t = (distance - a.distance) / (b.distance - a.distance);
    ctx.translate(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
    ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
  }

  function drawArrow(lane, progress, color) {
    ctx.save();
    pose(lane, progress);
    ctx.fillStyle = color;
    ctx.fill(new Path2D("M 5 0 L -4 -4 L -2 0 L -4 4 Z"));
    ctx.restore();
  }

  function drawBee() {
    // Two pairs of veined wings surround a striped abdomen.
    ctx.strokeStyle = paper;
    ctx.lineWidth = 1.6;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(1, side);
      ctx.fillStyle = "#f6edce";
      const wing = new Path2D("M 4 -2 C 9 -14 3 -26 -4 -25 C -12 -23 -11 -10 2 -2 Z");
      ctx.fill(wing);
      ctx.stroke(wing);
      ctx.strokeStyle = "#a09874";
      ctx.lineWidth = 1;
      ctx.stroke(new Path2D("M 3 -4 Q -4 -14 -4 -22"));
      ctx.restore();
    }
    const body = new Path2D("M -18 0 Q -9 -11 3 -6 Q 12 -1 3 6 Q -9 11 -18 0 Z");
    ctx.fillStyle = honey;
    ctx.fill(body);
    ctx.stroke(body);
    ctx.save();
    ctx.clip(body);
    ctx.lineWidth = 3;
    ctx.stroke(new Path2D("M -9 -8 Q -4 0 -9 8 M -3 -8 Q 2 0 -3 8"));
    ctx.restore();
    ctx.beginPath();
    ctx.arc(8, 0, 4.5, 0, 2 * Math.PI);
    ctx.fillStyle = paper;
    ctx.fill();
    ctx.strokeStyle = honey;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.stroke(new Path2D("M 11 -2 Q 14 -6 16 -5 M 11 2 Q 14 6 16 5"));
  }

  let progress = 0;
  function draw() {
    ctx.setTransform(canvas.width / 480, 0, 0, canvas.height / 160, 0, 0);
    ctx.clearRect(0, 0, 480, 160);
    ctx.lineCap = "round";
    ctx.lineWidth = 1.9;
    ctx.strokeStyle = sage;
    ctx.setLineDash([1, 6]);
    ctx.stroke(reply.path);
    ctx.setLineDash([]);
    ctx.strokeStyle = honey;
    ctx.lineWidth = 2.5;
    ctx.stroke(question.path);
    drawArrow(question, 0.24, honey);
    drawArrow(reply, 0.31, sage);
    for (const [point, color] of [[home, honey], [specialist, sage]]) {
      ctx.beginPath();
      ctx.arc(...point, 6, 0, 2 * Math.PI);
      ctx.fillStyle = paper;
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(...point, 2, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
    }
    const distance = (question.length * 0.66 + progress * (question.length + reply.length))
      % (question.length + reply.length);
    ctx.save();
    if (distance < question.length) pose(question, distance / question.length);
    else pose(reply, (distance - question.length) / reply.length);
    drawBee();
    ctx.restore();
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width) return;
    const scale = Math.min(devicePixelRatio || 1, 3);
    canvas.width = Math.round(bounds.width * scale);
    canvas.height = Math.round(bounds.height * scale);
    draw();
  }
  resize();
  new ResizeObserver(resize).observe(canvas);
  const playback = document.createElement("button");
  playback.type = "button";
  playback.className = "flight-playback";
  canvas.closest(".exchange").append(playback);

  let paused = motionPreference.matches;
  let inView = false;
  let frame = null;
  let previousTime = null;
  function fly(now) {
    if (previousTime !== null) progress = (progress + (now - previousTime) / 4200) % 1;
    previousTime = now;
    draw();
    frame = requestAnimationFrame(fly);
  }

  function updatePlayback() {
    if (!paused && inView && !document.hidden) {
      if (frame === null) frame = requestAnimationFrame(fly);
    } else {
      cancelAnimationFrame(frame);
      frame = null;
      previousTime = null;
    }
  }

  function setPaused(value) {
    paused = value;
    playback.textContent = paused ? "▶" : "Ⅱ";
    playback.title = paused ? "Play bee animation" : "Pause bee animation";
    playback.setAttribute("aria-label", playback.title);
    updatePlayback();
  }
  setPaused(paused);
  playback.addEventListener("click", () => setPaused(!paused));
  motionPreference.addEventListener("change", (event) => setPaused(event.matches));
  document.addEventListener("visibilitychange", updatePlayback);
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    updatePlayback();
  }).observe(canvas);
}
