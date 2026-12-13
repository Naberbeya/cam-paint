/** Kesilebilir yay animasyonu: hedef değişince mevcut hızdan devam eder. */
export class Spring {
  value: number;
  target: number;
  velocity = 0;
  private raf = 0;
  private last = 0;

  constructor(initial: number, private onUpdate: (v: number) => void, private stiffness = 420, private damping = 32) {
    this.value = this.target = initial;
    onUpdate(initial);
  }

  set(target: number, immediate = false) {
    this.target = target;
    if (immediate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.value = target;
      this.velocity = 0;
      this.onUpdate(target);
      return;
    }
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.step);
    }
  }

  private step = (now: number) => {
    const dt = Math.min(0.032, (now - this.last) / 1000);
    this.last = now;
    const f = this.stiffness * (this.target - this.value) - this.damping * this.velocity;
    this.velocity += f * dt;
    this.value += this.velocity * dt;
    if (Math.abs(this.target - this.value) < 0.05 && Math.abs(this.velocity) < 0.05) {
      this.value = this.target;
      this.velocity = 0;
      this.raf = 0;
      this.onUpdate(this.value);
      return;
    }
    this.onUpdate(this.value);
    this.raf = requestAnimationFrame(this.step);
  };
}
