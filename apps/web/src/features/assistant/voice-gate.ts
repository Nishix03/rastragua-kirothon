export class VoiceGate {
  level = 0;
  private frames = 0;
  private lastVoice = -1;
  sample(samples: Float32Array, now: number) {
    let energy = 0;
    for (const value of samples) energy += value * value;
    const rms = Math.sqrt(energy / samples.length);
    this.level = Math.min(1,rms*9);
    if (rms > 0.015) {
      if (++this.frames >= 3) this.lastVoice = now;
    } else this.frames = 0;
    return this.lastVoice >= 0 && now - this.lastVoice >= 700;
  }
  get heard() { return this.lastVoice >= 0; }
}
