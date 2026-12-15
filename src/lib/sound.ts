let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      audioCtx = new Ctx();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

export function playTone(
  kind: 'demo' | 'work' | 'rest' | 'tick' | 'complete',
  enabled: boolean,
): void {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime;
  const playBeep = (freq: number, start: number, duration: number, gainPeak = 0.12) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now + start);
    gain.gain.setValueAtTime(0.0001, now + start);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + start);
    osc.stop(now + start + duration + 0.02);
  };

  if (kind === 'tick') {
    playBeep(660, 0, 0.09, 0.08);
  } else if (kind === 'demo') {
    playBeep(440, 0, 0.12, 0.1);
    playBeep(554.37, 0.12, 0.16, 0.11);
  } else if (kind === 'work') {
    playBeep(523.25, 0, 0.14, 0.13);
    playBeep(783.99, 0.14, 0.22, 0.15);
  } else if (kind === 'rest') {
    playBeep(659.25, 0, 0.16, 0.12);
    playBeep(440, 0.16, 0.28, 0.12);
  } else {
    playBeep(523.25, 0, 0.14, 0.14);
    playBeep(659.25, 0.12, 0.14, 0.14);
    playBeep(783.99, 0.24, 0.3, 0.16);
  }
}

export function speakCoach(text: string, enabled: boolean): void {
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.96;
    utterance.pitch = 1.0;
    utterance.volume = 0.95;
    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => v.lang.startsWith('en') && v.localService) ??
      voices.find((v) => v.lang.startsWith('en'));
    if (preferred) {
      utterance.voice = preferred;
    }
    window.speechSynthesis.speak(utterance);
  } catch {
    // ignore speech synthesis restrictions
  }
}

export function stopCoachSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}
