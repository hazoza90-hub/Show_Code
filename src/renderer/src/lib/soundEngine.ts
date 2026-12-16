let audioCtx: AudioContext | null = null;
let lastClickAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;

  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

export function playKeyClick(volume: number, isHacker: boolean): void {
  if (volume <= 0) return;
  const nowMs = performance.now();
  if (nowMs - lastClickAt < 42) return;
  lastClickAt = nowMs;

  const ctx = getAudioContext();
  if (!ctx) return;

  const gainLevel = Math.min(1, Math.max(0, volume / 100)) * 0.14;
  const t = ctx.currentTime;

  // Short crisp mechanical / cyber oscillator tick
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = isHacker ? 'square' : 'triangle';
  const baseFreq = isHacker ? 920 + Math.random() * 240 : 420 + Math.random() * 140;
  osc.frequency.setValueAtTime(baseFreq, t);
  osc.frequency.exponentialRampToValueAtTime(140, t + 0.025);

  gain.gain.setValueAtTime(gainLevel, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.028);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.03);
}

export function playFileOpen(volume: number): void {
  if (volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const gainLevel = Math.min(1, Math.max(0, volume / 100)) * 0.12;
  const t = ctx.currentTime;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(520, t);
  osc.frequency.exponentialRampToValueAtTime(780, t + 0.065);

  gain.gain.setValueAtTime(gainLevel, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.08);
}

export function playTaskComplete(volume: number): void {
  if (volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const gainLevel = Math.min(1, Math.max(0, volume / 100)) * 0.13;
  const t = ctx.currentTime;

  const notes = [523.25, 659.25];
  notes.forEach((freq, idx) => {
    const start = t + idx * 0.075;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);

    gain.gain.setValueAtTime(gainLevel, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.15);
  });
}
