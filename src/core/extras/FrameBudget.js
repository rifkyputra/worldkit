/**
 * Per-app frame-time budget for script hooks.
 *
 * Collects the time an app's per-frame hooks take in each frame and keeps the
 * totals of the last `windowFrames` frames. An app is over budget only when the
 * window is full, its average is above `budgetMs` and at least `minOverRatio`
 * of its frames are above `budgetMs`, so one slow frame never trips it.
 *
 * See docs/design/2026-12-25-script-frame-budget.md for the numbers.
 */

// ~3 s at 60 fps; a 60 fps frame is 16.7 ms including rendering.
export const CLIENT_FRAME_BUDGET = { budgetMs: 10, windowFrames: 180 }
// ~3 s at the default 30 Hz tick; a tick is 33 ms shared by every app.
export const SERVER_FRAME_BUDGET = { budgetMs: 15, windowFrames: 90 }

const MIN_OVER_RATIO = 0.25

export class FrameBudget {
  constructor({ budgetMs, windowFrames, minOverRatio = MIN_OVER_RATIO }) {
    this.budgetMs = budgetMs
    this.windowFrames = windowFrames
    this.minOverFrames = Math.max(1, Math.ceil(windowFrames * minOverRatio))
    this.samples = new Float64Array(windowFrames)
    this.reset()
  }

  reset() {
    this.samples.fill(0)
    this.index = 0
    this.count = 0
    this.sum = 0
    this.over = 0
    this.current = 0
  }

  add(ms) {
    this.current += ms
  }

  endFrame() {
    const budget = this.budgetMs
    const ms = this.current
    const i = this.index
    const old = this.samples[i]
    if (old > budget) this.over--
    if (ms > budget) this.over++
    this.samples[i] = ms
    this.sum += ms - old
    this.current = 0
    if (this.count < this.windowFrames) this.count++
    this.index = i + 1
    if (this.index === this.windowFrames) {
      this.index = 0
      // recompute once per window so float drift never builds up
      let sum = 0
      for (let j = 0; j < this.windowFrames; j++) sum += this.samples[j]
      this.sum = sum
    }
    return this.count === this.windowFrames && this.over >= this.minOverFrames && this.sum > budget * this.windowFrames
  }

  get average() {
    return this.count ? this.sum / this.count : 0
  }
}
