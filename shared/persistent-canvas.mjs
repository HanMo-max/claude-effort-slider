// shared/persistent-canvas.mjs — Orbital stardust particle loop + moving nebula glow
//
// Renders inside `.ces-fill` (clipped by the pill border-radius) using HiDPI 2D canvas:
//   - "off":        idle (rAF stopped, canvas cleared, skips resize/getContext)
//   - "ultra":      sparse, softly drifting white micro-particles on the Ultra stop
//   - "holding":    gradually intensifying orbital swirl during the 1s hold-to-activate
//   - "persistent": continuous clockwise elliptical orbital stardust loop + moving violet nebula

const PARTICLE_COUNT = 64;
const ULTRA_PARTICLE_COUNT = 16;

/** Deterministic PRNG (Mulberry32) so particle distribution is balanced and repeatable. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createParticles() {
  const rand = mulberry32(0x63a57a);
  const list = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const depthRoll = rand();
    const depth = depthRoll < 0.36 ? 0 : (depthRoll < 0.80 ? 1 : 2);
    const radius =
      depth === 0 ? 0.45 + rand() * 0.40
      : depth === 1 ? 0.70 + rand() * 0.54
      : 1.05 + rand() * 0.60;
    const lane = 0.32 + rand() * 0.64;
    const speedBase = depth === 0 ? 0.52 : depth === 1 ? 0.80 : 1.08;
    const speed = speedBase * (0.72 + rand() * 0.64);
    list.push({
      angle: rand() * Math.PI * 2,
      speed,
      lane,
      radius,
      depth,
      baseAlpha:
        depth === 0 ? 0.25 + rand() * 0.25
        : depth === 1 ? 0.50 + rand() * 0.34
        : 0.78 + rand() * 0.22,
      twinkleFreq: 1.4 + rand() * 2.8,
      twinklePhase: rand() * Math.PI * 2,
      wobbleFreq: 0.7 + rand() * 1.4,
      wobblePhase: rand() * Math.PI * 2,
      wobbleAmp: 0.05 + rand() * 0.11,
      xScale: 0.86 + rand() * 0.14,
      glow: depth === 2 || (depth === 1 && rand() > 0.58),
    });
  }
  return list;
}

/**
 * Mount the orbital particle canvas inside a container (`.ces-fill`).
 * Should only be instantiated for Persistent-capable models.
 */
export function createPersistentCanvas(container) {
  const canvas = document.createElement("canvas");
  canvas.className = "ces-orbit-canvas";
  canvas.setAttribute("aria-hidden", "true");
  container.prepend(canvas);

  const particles = createParticles();
  let ctx = null;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let mode = "off";       // "off" | "ultra" | "holding" | "persistent"
  let holdProgress = 0;   // 0..1
  let speedBoost = 1;
  let motionAllowed = true;
  let visible = true;
  let rafId = 0;
  let lastTime = 0;
  let elapsed = 0;
  let destroyed = false;

  function resize() {
    if (destroyed || mode === "off" || !visible) return false;
    const w = Math.max(32, Math.round(container.clientWidth || 252));
    const h = Math.max(24, Math.round(container.clientHeight || 32));
    const nextDpr = Math.min(2.5, Math.max(1, globalThis.devicePixelRatio || 1));
    if (w === width && h === height && nextDpr === dpr && ctx) return true;
    width = w;
    height = h;
    dpr = nextDpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx = canvas.getContext("2d");
    return Boolean(ctx);
  }

  let ro = null;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(() => {
      if (destroyed || mode === "off" || !visible) return;
      if (!rafId) drawFrame(0);
    });
    ro.observe(container);
  }

  function drawNebula(c, w, h, t, intensity) {
    if (intensity <= 0.01) return;
    const x1 = w * (0.28 + 0.24 * Math.sin(t * 0.55));
    const y1 = h * (0.42 + 0.16 * Math.cos(t * 0.43));
    const g1 = c.createRadialGradient(x1, y1, 0, x1, y1, w * 0.44);
    g1.addColorStop(0, `rgba(179, 136, 255, ${(0.34 * intensity).toFixed(3)})`);
    g1.addColorStop(0.55, `rgba(124, 58, 237, ${(0.14 * intensity).toFixed(3)})`);
    g1.addColorStop(1, "rgba(124, 58, 237, 0)");
    c.fillStyle = g1;
    c.fillRect(0, 0, w, h);

    const x2 = w * (0.68 + 0.22 * Math.cos(t * 0.42 + 1.4));
    const y2 = h * (0.58 + 0.18 * Math.sin(t * 0.51 + 0.8));
    const g2 = c.createRadialGradient(x2, y2, 0, x2, y2, w * 0.38);
    g2.addColorStop(0, `rgba(216, 180, 254, ${(0.28 * intensity).toFixed(3)})`);
    g2.addColorStop(0.5, `rgba(139, 92, 246, ${(0.12 * intensity).toFixed(3)})`);
    g2.addColorStop(1, "rgba(91, 33, 182, 0)");
    c.fillStyle = g2;
    c.fillRect(0, 0, w, h);
  }

  function clearCanvas() {
    if (!ctx || width <= 0 || height <= 0) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
  }

  function drawFrame(dt) {
    if (destroyed || mode === "off" || !visible) return;
    if (!resize() || !ctx || width <= 0 || height <= 0) return;

    const c = ctx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, width, height);

    elapsed += dt;

    const isPersistent = mode === "persistent";
    const isHolding = mode === "holding";
    const isUltra = mode === "ultra";

    const count = isPersistent
      ? PARTICLE_COUNT
      : isHolding
        ? Math.round(ULTRA_PARTICLE_COUNT + (PARTICLE_COUNT - ULTRA_PARTICLE_COUNT) * (0.25 + 0.75 * holdProgress))
        : ULTRA_PARTICLE_COUNT;

    const nebulaIntensity = isPersistent ? 1 : isHolding ? 0.22 + 0.55 * holdProgress : 0;
    drawNebula(c, width, height, elapsed, nebulaIntensity);

    const leftPad = 10;
    const rightPad = isPersistent ? 34 : 26;
    const usableW = Math.max(24, width - leftPad - rightPad);
    const cx = leftPad + usableW * 0.5;
    const cy = height * 0.5;
    const rxBase = usableW * 0.5;
    const ryBase = Math.max(5, height * 0.39);

    const modeSpeed = isPersistent
      ? 1.0 * speedBoost
      : isHolding
        ? (0.48 + 0.62 * holdProgress) * speedBoost
        : 0.28;

    const globalAlpha = isPersistent ? 1 : isHolding ? 0.62 + 0.38 * holdProgress : 0.70;

    c.save();
    for (let i = 0; i < count; i++) {
      const p = particles[i];
      if (dt > 0) {
        p.angle = (p.angle + p.speed * modeSpeed * dt) % (Math.PI * 2);
      }

      const cosA = Math.cos(p.angle);
      const sinA = Math.sin(p.angle);

      const signX = cosA < 0 ? -1 : 1;
      const signY = sinA < 0 ? -1 : 1;
      const shapedX = signX * Math.pow(Math.abs(cosA), 0.92);
      const shapedY = signY * Math.pow(Math.abs(sinA), 0.92);

      const radialWobble = 1 + Math.sin(elapsed * p.wobbleFreq + p.wobblePhase) * p.wobbleAmp;
      const rx = rxBase * p.xScale * (isUltra ? 0.92 : 1);
      const ry = ryBase * p.lane * radialWobble;

      const x = cx + shapedX * rx;
      const y = cy + shapedY * ry;

      const twinkle = 0.58 + 0.42 * Math.sin(elapsed * p.twinkleFreq + p.twinklePhase);
      const endBoost = 1 + 0.14 * Math.abs(cosA);
      const alpha = Math.min(1, p.baseAlpha * twinkle * endBoost * globalAlpha);
      if (alpha <= 0.02) continue;

      if (p.glow && (isPersistent || isHolding)) {
        const haloR = p.radius * 2.5;
        const halo = c.createRadialGradient(x, y, 0, x, y, haloR);
        halo.addColorStop(0, `rgba(255, 255, 255, ${(alpha * 0.88).toFixed(3)})`);
        halo.addColorStop(0.4, `rgba(233, 213, 255, ${(alpha * 0.34).toFixed(3)})`);
        halo.addColorStop(1, "rgba(196, 181, 253, 0)");
        c.fillStyle = halo;
        c.beginPath();
        c.arc(x, y, haloR, 0, Math.PI * 2);
        c.fill();
      }

      c.fillStyle = p.depth === 0
        ? `rgba(237, 233, 254, ${alpha.toFixed(3)})`
        : `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
      c.beginPath();
      c.arc(x, y, p.radius, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  function tick(now) {
    if (destroyed || mode === "off" || !motionAllowed || !visible || !canvas.isConnected) {
      rafId = 0;
      return;
    }
    const dt = lastTime ? Math.min(0.05, Math.max(0, (now - lastTime) / 1000)) : 0.016;
    lastTime = now;
    drawFrame(dt);
    rafId = requestAnimationFrame(tick);
  }

  function start() {
    if (destroyed || mode === "off" || !visible) return;
    if (!motionAllowed) {
      stop();
      drawFrame(0);
      return;
    }
    if (rafId) return;
    lastTime = 0;
    rafId = requestAnimationFrame(tick);
  }

  function stop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastTime = 0;
  }

  function syncRunState(modeChanged, motionChanged, visibilityChanged) {
    if (mode === "off") {
      stop();
      clearCanvas();
      return;
    }
    if (!visible) {
      stop();
      return;
    }
    if (!motionAllowed) {
      stop();
      // Draw a single static frame only when entering a mode, turning visible, or switching to reduced motion
      if (modeChanged || motionChanged || visibilityChanged) {
        drawFrame(0);
      }
      return;
    }
    if (modeChanged || motionChanged || visibilityChanged || !rafId) {
      start();
    }
  }

  return {
    el: canvas,
    setVisible(nextVisible) {
      if (destroyed) return;
      const v = Boolean(nextVisible);
      if (v === visible) return;
      visible = v;
      syncRunState(false, false, true);
    },
    setState({ mode: nextMode = "off", hold = 0, boost = 1, motion = true } = {}) {
      if (destroyed) return;
      const modeChanged = nextMode !== mode;
      const nextMotion = Boolean(motion);
      const motionChanged = nextMotion !== motionAllowed;
      mode = nextMode;
      holdProgress = Math.max(0, Math.min(1, hold));
      speedBoost = boost;
      motionAllowed = nextMotion;
      canvas.dataset.cesOrbitMode = mode;
      syncRunState(modeChanged, motionChanged, false);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stop();
      ro?.disconnect();
      ro = null;
      canvas.remove();
    },
  };
}
