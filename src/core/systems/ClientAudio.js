import * as THREE from '../extras/three'

import { System } from './System'
import { createSoundLimiter } from '../extras/sound'

const up = new THREE.Vector3(0, 1, 0)
const v1 = new THREE.Vector3()

export class ClientAudio extends System {
  constructor(world) {
    super(world)
    this.handles = new Set()
    this.ctx = new AudioContext() // new (window.AudioContext || window.webkitAudioContext)();
    this.masterGain = this.ctx.createGain()
    this.masterGain.connect(this.ctx.destination)
    this.groupGains = {
      music: this.ctx.createGain(),
      sfx: this.ctx.createGain(),
      voice: this.ctx.createGain(),
    }
    this.groupGains.music.gain.value = world.prefs.music
    this.groupGains.sfx.gain.value = world.prefs.sfx
    this.groupGains.voice.gain.value = world.prefs.voice
    this.groupGains.music.connect(this.masterGain)
    this.groupGains.sfx.connect(this.masterGain)
    this.groupGains.voice.connect(this.masterGain)
    this.listener = this.ctx.listener
    this.listener.positionX.value = 0
    this.listener.positionY.value = 0
    this.listener.positionZ.value = 0
    this.listener.forwardX.value = 0
    this.listener.forwardY.value = 0
    this.listener.forwardZ.value = -1
    this.listener.upX.value = 0
    this.listener.upY.value = 1
    this.listener.upZ.value = 0
    this.lastDelta = 0
    this.oneShots = createSoundLimiter()

    this.queue = []
    this.unlocked = this.ctx.state !== 'suspended'
    if (!this.unlocked) {
      this.setupUnlockListener()
    }
  }

  ready(fn) {
    if (this.unlocked) return fn()
    this.queue.push(fn)
  }

  // load a sound into the loader cache without playing it
  preload(src) {
    const loader = this.world.loader
    const buffer = loader.get('audio', src)
    if (buffer) return Promise.resolve(buffer)
    return loader.load('audio', src)
  }

  /**
   * Fire-and-forget sound with its own source, so overlapping calls never cut each other off.
   * `options` must come from normalizeSoundOptions(). `isDead` stops a sound whose app died while it loaded.
   * At the cap the oldest one-shot is stopped silently so this one always plays.
   */
  async playSound(src, options, isDead) {
    // before the first gesture the context is suspended: skip instead of queueing stale sounds
    if (!this.unlocked) return
    let stolen = false
    let source = null
    let gain = null
    let panner = null
    const cleanup = () => {
      if (source) {
        source.onended = null
        source.stop()
        source.disconnect()
      }
      gain?.disconnect()
      panner?.disconnect()
    }
    const release = this.oneShots.acquire(() => {
      stolen = true // still loading: never starts; playing: stopped now
      cleanup()
    })
    let buffer
    try {
      buffer = await this.preload(src)
    } catch (err) {
      release()
      console.error(err)
      return
    }
    if (stolen || isDead?.() || this.ctx.state === 'closed') return release()
    gain = this.ctx.createGain()
    gain.gain.value = options.volume
    if (options.spatial) {
      const [x, y, z] = options.position
      panner = this.ctx.createPanner()
      panner.panningModel = 'HRTF'
      panner.distanceModel = 'inverse'
      panner.refDistance = 1
      panner.maxDistance = 40
      panner.rolloffFactor = 3
      if (panner.positionX) {
        panner.positionX.value = x
        panner.positionY.value = y
        panner.positionZ.value = z
      } else {
        panner.setPosition(x, y, z)
      }
      gain.connect(panner)
      panner.connect(this.groupGains[options.group])
    } else {
      gain.connect(this.groupGains[options.group])
    }
    source = this.ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = options.playbackRate
    source.connect(gain)
    source.onended = () => {
      source.onended = null
      source.disconnect()
      gain.disconnect()
      panner?.disconnect()
      release()
    }
    source.start()
  }

  setupUnlockListener() {
    const complete = () => {
      this.unlocked = true
      document.removeEventListener('click', unlock)
      document.removeEventListener('touchstart', unlock)
      document.removeEventListener('keydown', unlock)
      while (this.queue.length) {
        this.queue.pop()()
      }
      console.log('[audio] unlocked')
    }
    const unlock = async () => {
      try {
        await this.ctx.resume()
        if (this.ctx.state !== 'running') throw new Error('Audio still suspended')
        const video = document.createElement('video')
        video.playsInline = true
        video.muted = true
        video.src = './tiny.mp4'
        video
          .play()
          .then(() => {
            video.pause()
            video.remove()
            console.log('[audio] video played')
          })
          .catch(err => {
            console.log('[audio] video failed')
          })
      } catch (err) {
        console.error(err)
      } finally {
        // either way, mark the system as unlocked
        complete()
      }
    }
    document.addEventListener('click', unlock)
    document.addEventListener('touchstart', unlock)
    document.addEventListener('keydown', unlock)
    console.log('[audio] suspended, waiting for interact...')
  }

  async init() {
    this.world.prefs.on('change', this.onPrefsChange)
  }

  start() {
    // ...
  }

  lateUpdate(delta) {
    const target = this.world.rig
    const dir = v1.set(0, 0, -1).applyQuaternion(target.quaternion)
    if (this.listener.positionX) {
      // https://github.com/mrdoob/three.js/blob/master/src/audio/AudioListener.js
      // code path for Chrome (see three#14393)
      const endTime = this.ctx.currentTime + delta * 2
      this.listener.positionX.linearRampToValueAtTime(target.position.x, endTime)
      this.listener.positionY.linearRampToValueAtTime(target.position.y, endTime)
      this.listener.positionZ.linearRampToValueAtTime(target.position.z, endTime)
      this.listener.forwardX.linearRampToValueAtTime(dir.x, endTime)
      this.listener.forwardY.linearRampToValueAtTime(dir.y, endTime)
      this.listener.forwardZ.linearRampToValueAtTime(dir.z, endTime)
      this.listener.upX.linearRampToValueAtTime(up.x, endTime)
      this.listener.upY.linearRampToValueAtTime(up.y, endTime)
      this.listener.upZ.linearRampToValueAtTime(up.z, endTime)
    } else {
      this.listener.setPosition(target.position.x, target.position.y, target.position.z)
      this.listener.setOrientation(dir.x, dir.y, dir.z, up.x, up.y, up.z)
    }
    this.lastDelta = delta * 2
  }

  onPrefsChange = changes => {
    if (changes.music) {
      this.groupGains.music.gain.value = changes.music.value
    }
    if (changes.sfx) {
      this.groupGains.sfx.gain.value = changes.sfx.value
    }
    if (changes.voice) {
      this.groupGains.voice.gain.value = changes.voice.value
    }
  }

  destroy() {
    this.groupGains.music.disconnect()
    this.groupGains.sfx.disconnect()
    this.groupGains.voice.disconnect()
    this.masterGain.disconnect()
    this.ctx.close()
    this.handles.clear()
    this.queue = []
  }
}
