import { System } from './System'

const DEFAULT_TICK_HZ = 30

/**
 * Server System
 *
 * - Runs on the server
 * - Ticks!
 *
 */
export class Server extends System {
  constructor(world) {
    super(world)
    this.timerId = null
    this.tickInterval = 1000 / DEFAULT_TICK_HZ
  }

  init(options = {}) {
    const hz = options?.config?.tickHz
    if (hz && Number.isFinite(hz) && hz > 0) {
      this.tickInterval = 1000 / hz
    }
  }

  start() {
    this.tick()
  }

  tick = () => {
    const time = performance.now()
    this.world.tick(time)
    this.timerId = setTimeout(this.tick, this.tickInterval)
  }

  destroy() {
    clearTimeout(this.timerId)
  }
}
