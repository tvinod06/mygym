import { useEffect, useRef, useState } from 'react';
import type { WarmupAnimationKind, WarmupRoutine } from '../types/gym';

interface WarmupStageProps {
  warmup: WarmupRoutine;
  warmupLeft: number;
  timerRunning: boolean;
  isDoneToday: boolean;
}

const MOVE_META: Record<WarmupAnimationKind, { short: string; cue: string }> = {
  arm_circles: {
    short: 'Shoulder Circles',
    cue: 'Big smooth arm circles & shoulder pass-throughs to open chest & delts',
  },
  squat_mobility: {
    short: 'Deep Squat Pry',
    cue: 'Sit tall into a slow bodyweight squat, opening hips, knees & ankles',
  },
  thoracic_twist: {
    short: 'Thoracic Twist',
    cue: 'Rotate upper back smoothly side-to-side to unlock spine & lats',
  },
  jumping_jacks: {
    short: 'Jumping Jacks',
    cue: 'Crisp overhead arm sweeps & light steps to elevate heart rate safely',
  },
  hip_hinge: {
    short: 'Hip Hinge',
    cue: 'Push hips back with a flat neutral spine to warm hamstrings & lower back',
  },
  full_body_flow: {
    short: 'Squat & Reach',
    cue: 'Drop smoothly into a squat, then stand tall reaching arms overhead',
  },
};

function drawWarmupFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  kind: WarmupAnimationKind,
  phase: number,
  haloGrad: CanvasGradient | null,
  opacity = 1,
): void {
  ctx.clearRect(0, 0, w, h);

  const cycle = (Math.sin(phase) + 1) / 2;
  const scale = Math.min(w / 460, h / 280, 1.48);

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.translate(w * 0.5, h * 0.49);
  ctx.scale(scale, scale);

  // Illuminated floor glow under centered figure (cached gradient)
  ctx.fillStyle = haloGrad ?? 'rgba(16, 185, 129, 0.16)';
  ctx.beginPath();
  ctx.ellipse(0, 88, 170, 28, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 253, 243, 0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-150, 88);
  ctx.lineTo(150, 88);
  ctx.stroke();

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (kind === 'arm_circles') {
    const bounce = Math.sin(phase * 2) * 3;
    ctx.strokeStyle = '#fffdf3';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, -56 + bounce, 15, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -39 + bounce);
    ctx.lineTo(0, 24 + bounce);
    ctx.moveTo(0, 24 + bounce);
    ctx.lineTo(-22, 86);
    ctx.moveTo(0, 24 + bounce);
    ctx.lineTo(22, 86);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(245, 158, 11, 0.34)';
    ctx.setLineDash([5, 6]);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(-20, -24 + bounce, 44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(20, -24 + bounce, 44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const lx = -20 + Math.cos(phase + Math.PI) * 44;
    const ly = -24 + bounce + Math.sin(phase + Math.PI) * 44;
    const rx = 20 + Math.cos(-phase) * 44;
    const ry = -24 + bounce + Math.sin(-phase) * 44;

    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(-18, -24 + bounce);
    ctx.lineTo(lx, ly);
    ctx.moveTo(18, -24 + bounce);
    ctx.lineTo(rx, ry);
    ctx.stroke();

    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(lx, ly, 6.5, 0, Math.PI * 2);
    ctx.arc(rx, ry, 6.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'squat_mobility' || kind === 'full_body_flow') {
    const depth = cycle * 42;
    const headY = -54 + depth * 0.85;
    const hipY = 18 + depth * 0.55;
    const hipX = -10 - cycle * 12;

    ctx.strokeStyle = '#fffdf3';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, headY, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, headY + 17);
    ctx.lineTo(hipX, hipY);
    ctx.stroke();

    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(18 + cycle * 18, 52 + depth * 0.25);
    ctx.lineTo(-4, 86);
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(-26, 54 + depth * 0.22);
    ctx.lineTo(-32, 86);
    ctx.stroke();

    const armReach = kind === 'full_body_flow' ? (1 - cycle) * 72 : cycle * 38;
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, headY + 24);
    ctx.lineTo(36, headY + 30 - armReach * 0.65);
    ctx.lineTo(48 - cycle * 10, headY + 24 - armReach);
    ctx.stroke();
  } else if (kind === 'thoracic_twist') {
    const twist = Math.sin(phase);
    const bounce = Math.abs(Math.cos(phase)) * 3;
    ctx.strokeStyle = '#fffdf3';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, -56 + bounce, 15, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -39 + bounce);
    ctx.lineTo(-10, 22 + bounce);
    ctx.moveTo(-10, 22 + bounce);
    ctx.lineTo(-28, 86);
    ctx.moveTo(-10, 22 + bounce);
    ctx.lineTo(16, 86);
    ctx.stroke();

    const reachX = twist * 58;
    const reachY = -28 - Math.abs(twist) * 32;
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(-4, -22 + bounce);
    ctx.lineTo(reachX, reachY);
    ctx.moveTo(-4, -22 + bounce);
    ctx.lineTo(-reachX * 0.45, 4 + bounce);
    ctx.stroke();

    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(reachX, reachY, 6.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'hip_hinge') {
    const hinge = cycle * 0.85;
    const shoulderX = 4 + hinge * 40;
    const shoulderY = -36 + hinge * 42;

    ctx.strokeStyle = '#fffdf3';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(shoulderX + 8, shoulderY - 18, 15, 0, Math.PI * 2);
    ctx.stroke();

    const hipX = -6 - hinge * 22;
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY);
    ctx.lineTo(hipX, 22);
    ctx.stroke();

    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(hipX, 22);
    ctx.lineTo(-10, 56);
    ctx.lineTo(-14, 86);
    ctx.moveTo(hipX, 22);
    ctx.lineTo(8, 56);
    ctx.lineTo(10, 86);
    ctx.stroke();

    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY + 4);
    ctx.lineTo(shoulderX - 6, shoulderY + 44);
    ctx.stroke();
  } else {
    const open = cycle;
    const liftY = open * 10;

    ctx.strokeStyle = '#fffdf3';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, -56 - liftY, 15, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -39 - liftY);
    ctx.lineTo(0, 22 - liftY);
    ctx.stroke();

    const footSpread = 12 + open * 30;
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(0, 22 - liftY);
    ctx.lineTo(-footSpread, 84 - liftY * 0.4);
    ctx.moveTo(0, 22 - liftY);
    ctx.lineTo(footSpread, 84 - liftY * 0.4);
    ctx.stroke();

    const handX = 18 + Math.sin(open * Math.PI) * 38;
    const handY = 20 - open * 92 - liftY;
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(0, -28 - liftY);
    ctx.lineTo(-handX, handY);
    ctx.moveTo(0, -28 - liftY);
    ctx.lineTo(handX, handY);
    ctx.stroke();
  }

  ctx.restore();
}

export function WarmupStage({
  warmup,
  warmupLeft,
  timerRunning,
  isDoneToday,
}: WarmupStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef(0);
  const [previewIdx, setPreviewIdx] = useState(0);

  const sequence =
    warmup.sequence.length > 0
      ? warmup.sequence
      : (['arm_circles'] as WarmupAnimationKind[]);
  const totalSec = Math.max(1, warmup.durationSeconds);
  const elapsedSec = Math.max(0, totalSec - warmupLeft);
  const progressPct = Math.min(100, Math.max(0, Math.round((elapsedSec / totalSec) * 100)));

  // Continuous loop across all 6 animations when previewing before Start,
  // or evenly timed across all 6 moves during the active warm-up countdown.
  useEffect(() => {
    if (timerRunning || elapsedSec > 0) return;
    const id = window.setInterval(() => {
      setPreviewIdx((prev) => (prev + 1) % sequence.length);
    }, 4500);
    return () => window.clearInterval(id);
  }, [elapsedSec, sequence.length, timerRunning]);

  const timedIdx = Math.min(
    sequence.length - 1,
    Math.floor((elapsedSec / totalSec) * sequence.length),
  );
  const activeMoveIdx = timerRunning || elapsedSec > 0 ? timedIdx : previewIdx;
  const activeKind = sequence[activeMoveIdx] ?? sequence[0];
  const activeMeta = MOVE_META[activeKind];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cachedHalo: CanvasGradient | null = null;
    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      // Keep TV canvas at 1x resolution to minimize VRAM and software blit pressure
      canvas.width = Math.max(1, Math.round(rect.width));
      canvas.height = Math.max(1, Math.round(rect.height));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const g = ctx.createRadialGradient(0, 88, 12, 0, 88, 170);
      g.addColorStop(0, 'rgba(16, 185, 129, 0.28)');
      g.addColorStop(1, 'rgba(16, 185, 129, 0)');
      cachedHalo = g;
    };
    resize();

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let raf = 0;
    let lastDrawTime = 0;
    const frameIntervalMs = 50; // ~20fps smooth stick-figure motion with 3x less GPU/CPU work

    // Paint initial frame immediately
    drawWarmupFrame(ctx, canvas.width, canvas.height, activeKind, phaseRef.current, cachedHalo);

    const tick = (now: number) => {
      if (prefersReduced) return;
      if (!document.hidden && now - lastDrawTime >= frameIntervalMs) {
        lastDrawTime = now;
        phaseRef.current += timerRunning ? 0.14 : 0.08;
        drawWarmupFrame(ctx, canvas.width, canvas.height, activeKind, phaseRef.current, cachedHalo);
      }
      raf = requestAnimationFrame(tick);
    };
    if (!prefersReduced) {
      raf = requestAnimationFrame(tick);
    }
    window.addEventListener('resize', resize);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [activeKind, timerRunning]);

  const statusLabel = isDoneToday
    ? 'WARM-UP COMPLETED ✓'
    : timerRunning
      ? 'WARM-UP ACTIVE'
      : elapsedSec > 0
        ? 'WARM-UP PAUSED'
        : 'FULL-BODY PRE-WORKOUT';

  return (
    <div className="warmup-solo-stage">
      <div className={`warmup-anim-card warmup-anim-centered ${timerRunning ? 'is-running' : ''}`}>
        <div className="warmup-anim-topbar">
          <span
            className={`warmup-status-badge ${timerRunning ? 'running' : isDoneToday ? 'done' : ''}`}
          >
            <span className="warmup-live-dot" />
            {statusLabel}
          </span>
          <span className="warmup-motion-label">
            Move {activeMoveIdx + 1} of {sequence.length} · {activeMeta.short}
          </span>
        </div>

        <div
          className="warmup-canvas-wrap warmup-canvas-tall"
          role="img"
          aria-label={`Full-body warm-up animation: ${activeMeta.short}`}
        >
          <canvas ref={canvasRef} className="warmup-canvas-el" />

          <div className="warmup-progress-chip" aria-hidden="true">
            <svg width="56" height="56" viewBox="0 0 56 56">
              <circle
                cx="28"
                cy="28"
                r="23"
                fill="none"
                stroke="rgba(255,255,255,0.16)"
                strokeWidth="5"
              />
              <circle
                cx="28"
                cy="28"
                r="23"
                fill="none"
                stroke="#10b981"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={`${Math.PI * 46}`}
                strokeDashoffset={`${Math.PI * 46 * (1 - progressPct / 100)}`}
                transform="rotate(-90 28 28)"
              />
            </svg>
            <span className="warmup-pct-text">{progressPct}%</span>
          </div>
        </div>

        <div className="warmup-phase-strip" aria-label="Combined Warm-Up Animations">
          {sequence.map((kind, idx) => {
            const isCurrent = idx === activeMoveIdx;
            const isPast = (timerRunning || elapsedSec > 0) && idx < activeMoveIdx;
            return (
              <button
                key={`${kind}-${idx}`}
                type="button"
                className={`warmup-phase-pill ${isCurrent ? 'active' : isPast ? 'done' : ''}`}
                onClick={() => setPreviewIdx(idx)}
                disabled={timerRunning || elapsedSec > 0}
              >
                <span>{isPast ? '✓' : idx + 1}.</span>
                <span>{MOVE_META[kind].short}</span>
              </button>
            );
          })}
        </div>

        <div className="video-bar-strip">
          <span className="video-cue-pill">{activeMeta.cue}</span>
          <span className="video-audio-pill audible">All {sequence.length} Moves Combined</span>
        </div>
      </div>
    </div>
  );
}
