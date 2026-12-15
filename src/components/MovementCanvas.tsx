import { useEffect, useRef } from 'react';
import type { MovementPattern } from '../types/gym';

interface MovementCanvasProps {
  pattern: MovementPattern;
  active: boolean;
  label: string;
}

export function drawMovementPatternFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pattern: MovementPattern,
  phase: number,
): void {
  ctx.clearRect(0, 0, w, h);

  const cycle = (Math.sin(phase) + 1) / 2; // 0..1 smooth cycle
  const cx = w * 0.5;
  const cy = h * 0.44;
  const scale = Math.min(w / 620, h / 380, 1.35);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Subtle floor line
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-150, 96);
  ctx.lineTo(150, 96);
  ctx.stroke();

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (pattern === 'bench_press' || pattern === 'fly' || pattern === 'hip_thrust') {
    // Weight bench silhouette
    ctx.fillStyle = '#303030';
    ctx.fillRect(-74, 34, 148, 14);
    ctx.fillRect(-56, 48, 10, 48);
    ctx.fillRect(46, 48, 10, 48);

    // Body lying on bench
    ctx.strokeStyle = '#f7f7f7';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(-62, 18, 13, 0, Math.PI * 2);
    ctx.stroke();

    if (pattern === 'hip_thrust') {
      const hipLift = cycle * 32;
      ctx.beginPath();
      ctx.moveTo(-48, 26);
      ctx.lineTo(0, 32 - hipLift);
      ctx.lineTo(44, 32 - hipLift * 0.4);
      ctx.lineTo(54, 92);
      ctx.stroke();

      ctx.fillStyle = '#e7e5e6';
      ctx.beginPath();
      ctx.arc(0, 22 - hipLift, 11, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(-46, 26);
      ctx.lineTo(36, 28);
      ctx.lineTo(58, 92);
      ctx.stroke();

      // Arms pressing or flying
      const handY = pattern === 'fly' ? 10 - cycle * 42 : 8 - cycle * 56;
      const spread = pattern === 'fly' ? 42 - cycle * 32 : 0;
      ctx.strokeStyle = '#92b586';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(-24, 24);
      ctx.lineTo(-24 - spread * 0.6, handY + 14);
      ctx.lineTo(-20 - spread, handY);
      ctx.stroke();

      // Barbell / Dumbbell
      ctx.fillStyle = '#e7e5e6';
      ctx.fillRect(-36 - spread, handY - 6, 32, 10);
    }
  } else if (pattern === 'treadmill') {
    // Treadmill deck + uprights
    ctx.strokeStyle = '#555555';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-105, 86);
    ctx.lineTo(92, 68); // 8% incline deck
    ctx.moveTo(-88, 84);
    ctx.lineTo(-100, -18);
    ctx.lineTo(-74, -26);
    ctx.stroke();

    const stride = Math.sin(phase * 2.1);
    const bounce = Math.abs(Math.cos(phase * 2.1)) * 8;

    ctx.strokeStyle = '#f7f7f7';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(0, -54 - bounce, 14, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -38 - bounce);
    ctx.lineTo(-4, 16 - bounce);
    ctx.stroke();

    // Animated legs running on deck
    ctx.strokeStyle = '#92b586';
    ctx.beginPath();
    ctx.moveTo(-4, 16 - bounce);
    ctx.lineTo(-4 + stride * 34, 46 - bounce * 0.4);
    ctx.lineTo(-4 + stride * 42, 74);
    ctx.moveTo(-4, 16 - bounce);
    ctx.lineTo(-4 - stride * 34, 46 - bounce * 0.4);
    ctx.lineTo(-4 - stride * 42, 74);
    ctx.stroke();

    // Pumping arms
    ctx.strokeStyle = '#f7f7f7';
    ctx.beginPath();
    ctx.moveTo(-2, -26 - bounce);
    ctx.lineTo(-2 - stride * 26, 2 - bounce);
    ctx.stroke();
  } else if (pattern === 'squat' || pattern === 'thruster' || pattern === 'lunge') {
    const drop = cycle * 44;
    const kneeFwd = cycle * 24;

    ctx.strokeStyle = '#f7f7f7';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(0, -48 + drop * 0.85, 15, 0, Math.PI * 2);
    ctx.stroke();

    // Torso
    ctx.beginPath();
    ctx.moveTo(0, -30 + drop * 0.85);
    ctx.lineTo(-10 - cycle * 12, 26 + drop * 0.55);
    ctx.stroke();

    // Legs
    ctx.strokeStyle = '#92b586';
    ctx.beginPath();
    ctx.moveTo(-10 - cycle * 12, 26 + drop * 0.55);
    ctx.lineTo(14 + kneeFwd, 58 + drop * 0.25);
    ctx.lineTo(-6, 94);
    ctx.moveTo(-10 - cycle * 12, 26 + drop * 0.55);
    ctx.lineTo(-28, 60 + drop * 0.25);
    ctx.lineTo(-34, 94);
    ctx.stroke();

    // Barbell or Thruster press
    const pressUp = pattern === 'thruster' ? (1 - cycle) * 44 : 0;
    ctx.fillStyle = '#e7e5e6';
    ctx.fillRect(-38, -32 + drop * 0.85 - pressUp, 76, 8);
    ctx.fillRect(-42, -39 + drop * 0.85 - pressUp, 8, 22);
    ctx.fillRect(34, -39 + drop * 0.85 - pressUp, 8, 22);
  } else if (pattern === 'deadlift' || pattern === 'bent_row') {
    const hinge = pattern === 'bent_row' ? 0.72 : cycle * 0.8;
    const pull = pattern === 'bent_row' ? cycle * 28 : 0;
    const shoulderX = -6 + hinge * 38;
    const shoulderY = -28 + hinge * 34;

    ctx.strokeStyle = '#f7f7f7';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(shoulderX + 12, shoulderY - 18, 14, 0, Math.PI * 2);
    ctx.stroke();

    // Spine & Legs
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY);
    ctx.lineTo(-22, 26);
    ctx.lineTo(-10, 60);
    ctx.lineTo(-18, 94);
    ctx.stroke();

    // Pulling arms & Barbell
    const handY = shoulderY + 46 - pull;
    ctx.strokeStyle = '#92b586';
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY);
    ctx.lineTo(shoulderX + 4, handY);
    ctx.stroke();

    ctx.fillStyle = '#e7e5e6';
    ctx.fillRect(shoulderX - 18, handY - 4, 44, 8);
    ctx.beginPath();
    ctx.arc(shoulderX + 26, handY, 12, 0, Math.PI * 2);
    ctx.fill();
  } else if (pattern === 'curl') {
    ctx.strokeStyle = '#f7f7f7';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(0, -48, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -30);
    ctx.lineTo(0, 32);
    ctx.lineTo(-18, 94);
    ctx.moveTo(0, 32);
    ctx.lineTo(18, 94);
    ctx.stroke();

    const angle = -0.3 + cycle * 2.1;
    const elbowX = 16;
    const elbowY = 4;
    const handX = elbowX + Math.cos(angle) * 34;
    const handY = elbowY - Math.sin(angle) * 34;

    ctx.strokeStyle = '#92b586';
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(handX, handY);
    ctx.stroke();

    ctx.fillStyle = '#e7e5e6';
    ctx.fillRect(handX - 10, handY - 5, 20, 10);
  } else {
    // Overhead press (default)
    ctx.strokeStyle = '#f7f7f7';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(0, -42, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(0, 36);
    ctx.moveTo(0, 36);
    ctx.lineTo(-26, 92);
    ctx.moveTo(0, 36);
    ctx.lineTo(26, 92);
    ctx.stroke();

    const shoulderY = -12;
    const elbowY = shoulderY + 12 - cycle * 38;
    const handY = shoulderY - 14 - cycle * 66;
    const handXOffset = 46 - cycle * 12;

    ctx.strokeStyle = '#92b586';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(-20, shoulderY);
    ctx.lineTo(-52, elbowY);
    ctx.lineTo(-handXOffset, handY);
    ctx.moveTo(20, shoulderY);
    ctx.lineTo(52, elbowY);
    ctx.lineTo(handXOffset, handY);
    ctx.stroke();

    ctx.fillStyle = '#e7e5e6';
    ctx.fillRect(-handXOffset - 14, handY - 5, 28, 10);
    ctx.fillRect(handXOffset - 14, handY - 5, 28, 10);
  }

  ctx.restore();
}

export function MovementCanvas({ pattern, active, label }: MovementCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef(0);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    let raf = 0;
    const tick = () => {
      phaseRef.current += 0.04;
      drawMovementPatternFrame(
        ctx,
        canvas.clientWidth,
        canvas.clientHeight,
        pattern,
        phaseRef.current,
      );
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [active, pattern]);

  return (
    <div
      className={`demo-canvas-wrap ${active ? 'active' : ''}`}
      role="img"
      aria-label={`Animated looping movement guide for ${label}`}
    >
      <canvas ref={canvasRef} className="demo-canvas-el" />
    </div>
  );
}
