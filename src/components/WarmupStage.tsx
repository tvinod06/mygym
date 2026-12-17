import { useEffect, useRef } from 'react';
import type { WarmupAnimationKind, WarmupRoutine } from '../types/gym';

interface WarmupStageProps {
  warmup: WarmupRoutine;
  warmupLeft: number;
  timerRunning: boolean;
  isDoneToday: boolean;
  checkedSteps: boolean[];
  onToggleStep: (idx: number) => void;
}

const ANIMATION_LABELS: Record<WarmupAnimationKind, string> = {
  arm_circles: 'Dynamic Shoulder Circles & Pass-Throughs',
  squat_mobility: 'Deep Squat Pry & Hip Opener Flow',
  thoracic_twist: 'Thoracic Reach & Scapular Row Prep',
  jumping_jacks: 'Cardio Jumping Jacks & Core Activation',
  hip_hinge: 'Good-Morning Hinge & Hip Bridge Prep',
  full_body_flow: 'Squat-to-Reach Full-Body Mobility Flow',
};

function drawWarmupFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  kind: WarmupAnimationKind,
  phase: number,
): void {
  ctx.clearRect(0, 0, w, h);

  const cycle = (Math.sin(phase) + 1) / 2; // 0..1 smooth pulse
  const scale = Math.min(w / 460, h / 290, 1.35);

  ctx.save();
  ctx.translate(w * 0.5, h * 0.48);
  ctx.scale(scale, scale);

  // Warm ambient floor halo
  const haloGrad = ctx.createRadialGradient(0, 88, 10, 0, 88, 150);
  haloGrad.addColorStop(0, 'rgba(16, 185, 129, 0.24)');
  haloGrad.addColorStop(1, 'rgba(16, 185, 129, 0)');
  ctx.fillStyle = haloGrad;
  ctx.beginPath();
  ctx.ellipse(0, 88, 150, 26, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 253, 243, 0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-135, 88);
  ctx.lineTo(135, 88);
  ctx.stroke();

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (kind === 'arm_circles') {
    // Rotating full shoulder circles + subtle knee bounce
    const bounce = Math.sin(phase * 2) * 3;
    ctx.strokeStyle = '#fffdf3';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, -56 + bounce, 15, 0, Math.PI * 2);
    ctx.stroke();

    // Torso & legs
    ctx.beginPath();
    ctx.moveTo(0, -39 + bounce);
    ctx.lineTo(0, 24 + bounce);
    ctx.moveTo(0, 24 + bounce);
    ctx.lineTo(-22, 86);
    ctx.moveTo(0, 24 + bounce);
    ctx.lineTo(22, 86);
    ctx.stroke();

    // Subtle circular path ring
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.32)';
    ctx.setLineDash([5, 6]);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(-20, -24 + bounce, 44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(20, -24 + bounce, 44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Rotating arms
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

    // Head & spine
    ctx.strokeStyle = '#fffdf3';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, headY, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, headY + 17);
    ctx.lineTo(hipX, hipY);
    ctx.stroke();

    // Legs in squat mobility sit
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

    // Dynamic arms counterweight / overhead reach on ascent
    const armReach =
      kind === 'full_body_flow' ? (1 - cycle) * 72 : cycle * 38;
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

    // Athletic hinge torso
    ctx.beginPath();
    ctx.moveTo(0, -39 + bounce);
    ctx.lineTo(-10, 22 + bounce);
    ctx.moveTo(-10, 22 + bounce);
    ctx.lineTo(-28, 86);
    ctx.moveTo(-10, 22 + bounce);
    ctx.lineTo(16, 86);
    ctx.stroke();

    // Open-book arm sweeps left/right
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

    // Flat back pushing hips backward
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

    // Arms reaching cleanly along shins / chest
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY + 4);
    ctx.lineTo(shoulderX - 6, shoulderY + 44);
    ctx.stroke();
  } else {
    // jumping_jacks: high-energy overhead jump/march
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

    // Legs opening wide
    const footSpread = 12 + open * 30;
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(0, 22 - liftY);
    ctx.lineTo(-footSpread, 84 - liftY * 0.4);
    ctx.moveTo(0, 22 - liftY);
    ctx.lineTo(footSpread, 84 - liftY * 0.4);
    ctx.stroke();

    // Arms sweeping overhead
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
  checkedSteps,
  onToggleStep,
}: WarmupStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef(0);

  const totalSec = Math.max(1, warmup.durationSeconds);
  const elapsedSec = Math.max(0, totalSec - warmupLeft);
  const progressPct = Math.min(100, Math.max(0, Math.round((elapsedSec / totalSec) * 100)));
  const activeStepIdx = Math.min(
    warmup.steps.length - 1,
    Math.floor((elapsedSec / totalSec) * warmup.steps.length),
  );
  const currentStepText = warmup.steps[activeStepIdx] ?? warmup.focus;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, rect.width * dpr);
      canvas.height = Math.max(1, rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let raf = 0;
    const tick = () => {
      phaseRef.current += timerRunning ? 0.055 : 0.025;
      drawWarmupFrame(
        ctx,
        canvas.clientWidth,
        canvas.clientHeight,
        warmup.animationKind,
        phaseRef.current,
      );
      if (!prefersReduced) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    window.addEventListener('resize', resize);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [timerRunning, warmup.animationKind]);

  const statusLabel = isDoneToday
    ? 'WARM-UP COMPLETED ✓'
    : timerRunning
      ? 'WARM-UP ACTIVE'
      : elapsedSec > 0
        ? 'WARM-UP PAUSED'
        : 'READY TO START WARM-UP';

  return (
    <div className="media-grid">
      <div className={`warmup-anim-card ${timerRunning ? 'is-running' : ''}`}>
        <div className="warmup-anim-topbar">
          <span className={`warmup-status-badge ${timerRunning ? 'running' : isDoneToday ? 'done' : ''}`}>
            <span className="warmup-live-dot" />
            {statusLabel}
          </span>
          <span className="warmup-motion-label">{ANIMATION_LABELS[warmup.animationKind]}</span>
        </div>

        <div className="warmup-canvas-wrap" role="img" aria-label={`Animated warm-up: ${warmup.title}`}>
          <canvas ref={canvasRef} className="warmup-canvas-el" />

          <div className="warmup-progress-chip" aria-hidden="true">
            <svg width="52" height="52" viewBox="0 0 52 52">
              <circle
                cx="26"
                cy="26"
                r="21"
                fill="none"
                stroke="rgba(255,255,255,0.16)"
                strokeWidth="5"
              />
              <circle
                cx="26"
                cy="26"
                r="21"
                fill="none"
                stroke="#10b981"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={`${Math.PI * 42}`}
                strokeDashoffset={`${Math.PI * 42 * (1 - progressPct / 100)}`}
                transform="rotate(-90 26 26)"
              />
            </svg>
            <span className="warmup-pct-text">{progressPct}%</span>
          </div>
        </div>

        <div className="video-bar-strip">
          <span className="video-cue-pill">
            Step {activeStepIdx + 1}: {currentStepText}
          </span>
          <span className="video-audio-pill audible">Guided Animation · No Video Audio Needed</span>
        </div>
      </div>

      <div className="muscle-card warmup-checklist-card" aria-label="Warm-Up Checklist">
        <div className="muscle-info" style={{ width: '100%' }}>
          <div className="muscle-heading">Pre-Workout Warm-Up Sequence</div>
          <div className="warmup-steps-list">
            {warmup.steps.map((step, idx) => {
              const checked = Boolean(checkedSteps[idx]);
              const isCurrent = timerRunning && idx === activeStepIdx && !checked;
              return (
                <button
                  key={idx}
                  type="button"
                  className={`warmup-step-item ${checked ? 'checked' : ''} ${
                    isCurrent ? 'current' : ''
                  }`}
                  onClick={() => onToggleStep(idx)}
                >
                  <span className="warmup-step-num">{checked ? '✓' : idx + 1}</span>
                  <span className="warmup-step-text">{step}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
