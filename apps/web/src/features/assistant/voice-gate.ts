export class VoiceGate {
  private frames = 0;
  private lastVoice = -1;
  sample(samples: Float32Array, now: number) {
    let energy = 0;
    for (const value of samples) energy += value * value;
    if (Math.sqrt(energy / samples.length) > 0.015) {
      if (++this.frames >= 3) this.lastVoice = now;
    } else this.frames = 0;
    return this.lastVoice >= 0 && now - this.lastVoice >= 950;
  }
  get heard() { return this.lastVoice >= 0; }
}
