import { SCENES } from './scenes.js';

export class StageCanvasEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.sceneId = 'break';
    this.prevSceneId = null;
    this.transitionProgress = 1;
    this.intensity = 0.55;
    this.pulses = [];

    this.sceneImages = {};
    for (const [id, cfg] of Object.entries(SCENES)) {
      const img = new Image();
      img.decoding = 'async';
      img.src = cfg.imageUrl;
      this.sceneImages[id] = img;
    }

    this.motes = Array.from({ length: 62 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.9 + Math.random() * 2.4,
      vx: (Math.random() - 0.5) * 0.012,
      vy: -0.004 - Math.random() * 0.014,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.16 + Math.random() * 0.44,
    }));

    this.steamPuffs = Array.from({ length: 24 }, (_, idx) => ({
      baseX: 0.155 + (idx % 6) * 0.018,
      r: 14 + Math.random() * 26,
      phase: Math.random() * Math.PI * 2,
      life: Math.random(),
    }));

    this.rainStreaks = Array.from({ length: 68 }, () => ({
      x: Math.random(),
      y: Math.random(),
      len: 14 + Math.random() * 26,
      speed: 0.35 + Math.random() * 0.45,
      alpha: 0.06 + Math.random() * 0.14,
    }));

    this.cityBokeh = Array.from({ length: 34 }, () => ({
      x: 0.03 + Math.random() * 0.94,
      y: 0.44 + Math.random() * 0.17,
      r: 1.5 + Math.random() * 3.2,
      phase: Math.random() * Math.PI * 2,
      speed: 0.8 + Math.random() * 1.6,
      warm: Math.random() > 0.35,
    }));

    this.resize();
  }

  resize() {
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.viewW * this.dpr);
    this.canvas.height = Math.round(this.viewH * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  setScene(nextId) {
    if (!SCENES[nextId] || nextId === this.sceneId) return;
    this.prevSceneId = this.sceneId;
    this.sceneId = nextId;
    this.transitionProgress = 0;
  }

  setIntensity(norm) {
    this.intensity = Math.max(0, Math.min(1, norm));
  }

  triggerPulse(x, y) {
    this.pulses.push({ x, y, age: 0, duration: 1.5 });
  }

  drawCoverImage(img, alpha, breathScale) {
    if (!img || !img.complete || img.naturalWidth === 0) return;
    const { ctx, viewW, viewH } = this;
    const imgRatio = img.naturalWidth / img.naturalHeight;
    const viewRatio = viewW / viewH;
    let drawW = viewW;
    let drawH = viewH;
    if (viewRatio > imgRatio) {
      drawW = viewW * breathScale;
      drawH = drawW / imgRatio;
    } else {
      drawH = viewH * breathScale;
      drawW = drawH * imgRatio;
    }
    const dx = (viewW - drawW) / 2;
    const dy = (viewH - drawH) / 2;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();
  }

  render(tSec, dtSec) {
    const { ctx, viewW, viewH, intensity, sceneId } = this;

    if (this.transitionProgress < 1) {
      this.transitionProgress = Math.min(1, this.transitionProgress + dtSec * 1.25);
      if (this.transitionProgress >= 1) {
        this.prevSceneId = null;
      }
    }

    ctx.fillStyle = '#090a0f';
    ctx.fillRect(0, 0, viewW, viewH);

    const breath = 1.018 + Math.sin(tSec * 0.16) * 0.008 * (0.3 + intensity * 0.7);
    if (this.prevSceneId && this.transitionProgress < 1) {
      this.drawCoverImage(this.sceneImages[this.prevSceneId], 1, breath);
      this.drawCoverImage(this.sceneImages[sceneId], this.transitionProgress, breath);
    } else {
      this.drawCoverImage(this.sceneImages[sceneId], 1, breath);
    }

    this.drawAtmosphere(tSec, dtSec);
  }

  drawAtmosphere(tSec, dtSec) {
    const { ctx, viewW, viewH, intensity, sceneId } = this;
    const motion = 0.25 + intensity * 1.35;
    const cfg = SCENES[sceneId] ?? SCENES.break;
    const [r, g, b] = cfg.accentRgb;
    const [sr, sg, sb] = cfg.secondaryRgb;

    if (sceneId === 'break') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const sway = Math.sin(tSec * 0.28) * 28 * intensity;
      const beamGrad = ctx.createLinearGradient(viewW * 0.96, viewH * 0.1, viewW * 0.28 + sway, viewH * 0.95);
      beamGrad.addColorStop(0, `rgba(255, 210, 140, ${(0.08 + intensity * 0.14).toFixed(3)})`);
      beamGrad.addColorStop(0.55, `rgba(255, 178, 92, ${(0.03 + intensity * 0.06).toFixed(3)})`);
      beamGrad.addColorStop(1, 'rgba(255, 159, 67, 0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(viewW * 0.62, 0);
      ctx.lineTo(viewW, 0);
      ctx.lineTo(viewW * 0.72 + sway, viewH);
      ctx.lineTo(viewW * 0.18 + sway, viewH);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      if (intensity > 0.04) {
        ctx.save();
        for (const puff of this.steamPuffs) {
          puff.life += dtSec * (0.14 + intensity * 0.24);
          if (puff.life >= 1) puff.life = 0;
          const px = (puff.baseX + Math.sin(tSec * 0.9 + puff.phase) * 0.012) * viewW;
          const py = (0.64 - puff.life * 0.24) * viewH;
          const rad = puff.r * (0.65 + puff.life * 1.15);
          const fade = Math.sin(puff.life * Math.PI) * (0.045 + intensity * 0.065);
          const grad = ctx.createRadialGradient(px, py, 0, px, py, rad);
          grad.addColorStop(0, `rgba(255, 240, 224, ${fade.toFixed(3)})`);
          grad.addColorStop(1, 'rgba(255, 240, 224, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    } else if (sceneId === 'lab') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const lampBreath = 0.88 + Math.sin(tSec * 1.15) * 0.12 * intensity;
      const lx = viewW * 0.19;
      const ly = viewH * 0.56;
      const lampR = Math.max(viewW, viewH) * 0.28;
      const lampGrad = ctx.createRadialGradient(lx, ly, 4, lx, ly, lampR);
      lampGrad.addColorStop(0, `rgba(255, 206, 132, ${(0.16 * lampBreath).toFixed(3)})`);
      lampGrad.addColorStop(0.45, `rgba(255, 166, 84, ${(0.065 * lampBreath).toFixed(3)})`);
      lampGrad.addColorStop(1, 'rgba(255, 166, 84, 0)');
      ctx.fillStyle = lampGrad;
      ctx.fillRect(0, 0, viewW, viewH);

      for (const bk of this.cityBokeh) {
        const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(tSec * bk.speed + bk.phase));
        const a = pulse * (0.1 + intensity * 0.24);
        ctx.fillStyle = bk.warm
          ? `rgba(255, 212, 152, ${a.toFixed(3)})`
          : `rgba(125, 228, 242, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(bk.x * viewW, bk.y * viewH, bk.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      if (intensity > 0.2) {
        const rainStrength = (intensity - 0.2) / 0.8;
        ctx.save();
        ctx.lineWidth = 1;
        for (const drop of this.rainStreaks) {
          drop.y += dtSec * drop.speed * (0.45 + rainStrength * 0.9);
          drop.x -= dtSec * 0.03 * rainStrength;
          if (drop.y > 0.72) {
            drop.y = 0.18 + Math.random() * 0.1;
            drop.x = Math.random();
          }
          if (drop.x < 0) drop.x = 1;
          const x0 = drop.x * viewW;
          const y0 = drop.y * viewH;
          ctx.strokeStyle = `rgba(182, 232, 246, ${(drop.alpha * rainStrength).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x0 - 2.5, y0 + drop.len);
          ctx.stroke();
        }
        ctx.restore();
      }
    } else if (sceneId === 'discussion') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const sway = Math.sin(tSec * 0.42) * 34 * intensity;
      const shaft = ctx.createLinearGradient(viewW * 0.98, viewH * 0.2, viewW * 0.42 + sway, viewH * 0.9);
      shaft.addColorStop(0, `rgba(255, 238, 198, ${(0.08 + intensity * 0.13).toFixed(3)})`);
      shaft.addColorStop(0.6, `rgba(246, 196, 106, ${(0.03 + intensity * 0.055).toFixed(3)})`);
      shaft.addColorStop(1, 'rgba(246, 196, 106, 0)');
      ctx.fillStyle = shaft;
      ctx.beginPath();
      ctx.moveTo(viewW * 0.72, 0);
      ctx.lineTo(viewW, 0);
      ctx.lineTo(viewW, viewH);
      ctx.lineTo(viewW * 0.34 + sway, viewH);
      ctx.closePath();
      ctx.fill();

      const px = viewW * 0.5;
      const py = viewH * 0.38;
      const pGlow = 0.85 + Math.sin(tSec * 0.9) * 0.15;
      const pGrad = ctx.createRadialGradient(px, py, 2, px, py, viewW * 0.18);
      pGrad.addColorStop(0, `rgba(255, 212, 138, ${(0.12 * pGlow).toFixed(3)})`);
      pGrad.addColorStop(1, 'rgba(255, 212, 138, 0)');
      ctx.fillStyle = pGrad;
      ctx.fillRect(0, 0, viewW, viewH);
      ctx.restore();
    } else if (sceneId === 'warmup') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const drift = Math.sin(tSec * 0.22) * viewW * 0.04 * intensity;
      const horizonGrad = ctx.createRadialGradient(
        viewW * 0.45 + drift,
        viewH * 0.58,
        20,
        viewW * 0.48 + drift,
        viewH * 0.56,
        viewW * 0.46,
      );
      horizonGrad.addColorStop(0, `rgba(255, 206, 174, ${(0.09 + intensity * 0.13).toFixed(3)})`);
      horizonGrad.addColorStop(0.55, `rgba(245, 166, 135, ${(0.03 + intensity * 0.05).toFixed(3)})`);
      horizonGrad.addColorStop(1, 'rgba(245, 166, 135, 0)');
      ctx.fillStyle = horizonGrad;
      ctx.fillRect(0, 0, viewW, viewH);
      ctx.restore();
    }

    if (intensity > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const m of this.motes) {
        m.x += m.vx * dtSec * motion;
        m.y += m.vy * dtSec * motion;
        if (m.y < -0.02) {
          m.y = 1.02;
          m.x = Math.random();
        }
        if (m.x < -0.02) m.x = 1.02;
        if (m.x > 1.02) m.x = -0.02;

        const twinkle = 0.55 + 0.45 * Math.sin(tSec * 1.4 + m.phase);
        const alpha = m.alpha * twinkle * (0.2 + intensity * 0.85);
        const mx = m.x * viewW;
        const my = m.y * viewH;

        const grad = ctx.createRadialGradient(mx, my, 0, mx, my, m.r * 3.2);
        grad.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, ${alpha.toFixed(3)})`);
        grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.42).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(mx, my, m.r * 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (this.pulses.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = this.pulses.length - 1; i >= 0; i -= 1) {
        const p = this.pulses[i];
        p.age += dtSec;
        const prog = p.age / p.duration;
        if (prog >= 1) {
          this.pulses.splice(i, 1);
          continue;
        }
        const ease = 1 - Math.pow(1 - prog, 3);
        const rad = 18 + ease * Math.min(viewW, viewH) * 0.42;
        const alpha = (1 - prog) * 0.36;
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 2.2 * (1 - prog) + 0.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.stroke();

        const glowGrad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 0.55);
        glowGrad.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, ${(alpha * 0.42).toFixed(3)})`);
        glowGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = glowGrad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    const vig = ctx.createRadialGradient(
      viewW * 0.5,
      viewH * 0.48,
      Math.min(viewW, viewH) * 0.22,
      viewW * 0.5,
      viewH * 0.5,
      Math.max(viewW, viewH) * 0.78,
    );
    vig.addColorStop(0, 'rgba(9, 10, 15, 0.08)');
    vig.addColorStop(0.7, 'rgba(9, 10, 15, 0.24)');
    vig.addColorStop(1, 'rgba(9, 10, 15, 0.56)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, viewW, viewH);
  }
}
