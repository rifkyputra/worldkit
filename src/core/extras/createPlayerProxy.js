import { getRef } from '../nodes/Node'
import { uuid } from '../utils'
import * as THREE from './three'
import { normalizeExit } from './anchorExit'
import { HEALTH_MAX, nextHealth } from './playerHealth'
import { warn } from './warn'
import { isMultiplier } from './effectMovement'
import { clearEffect } from './playerEffect'

const SERVER_ONLY_HEALTH =
  'player.damage(), player.heal() and player.respawn() only work on the server; health is server-owned'

export function createPlayerProxy(entity, player) {
  const world = player.world
  const position = new THREE.Vector3()
  const rotation = new THREE.Euler()
  const quaternion = new THREE.Quaternion()
  let activeEffectConfig = null
  let voiceMod
  // health is server-owned: clients may not change it (see docs/design/2026-12-23-player-gameplay-calls.md)
  function setHealth(health) {
    if (!world.network.isServer) return warn(SERVER_ONLY_HEALTH)
    if (player.data.health === health) return
    world.network.send('entityModified', { id: player.data.id, health })
    player.modify({ health })
  }
  return {
    get networkId() {
      return player.data.owner
    },
    get id() {
      return player.data.id
    },
    get userId() {
      return player.data.userId
    },
    get local() {
      return player.data.id === world.network.id
    },
    get admin() {
      return player.isAdmin()
    },
    get builder() {
      return player.isBuilder()
    },
    get isAdmin() {
      return player.isAdmin() // deprecated, use .admin
    },
    get name() {
      return player.data.name
    },
    get health() {
      return player.data.health
    },
    get position() {
      return position.copy(player.base.position)
    },
    get rotation() {
      return rotation.copy(player.base.rotation)
    },
    get quaternion() {
      return quaternion.copy(player.base.quaternion)
    },
    get height() {
      return player.avatar?.getHeight()
    },
    get headToHeight() {
      return player.avatar?.getHeadToHeight()
    },
    get destroyed() {
      return !!player.destroyed
    },
    teleport(position, rotationY) {
      if (player.data.owner === world.network.id) {
        // if player is local we can set directly
        world.network.enqueue('onPlayerTeleport', { position: position.toArray(), rotationY })
      } else if (world.network.isClient) {
        // if we're a client we need to notify server
        world.network.send('playerTeleport', { networkId: player.data.owner, position: position.toArray(), rotationY })
      } else {
        // if we're the server we need to notify the player
        world.network.sendTo(player.data.owner, 'playerTeleport', { position: position.toArray(), rotationY })
      }
    },
    getBoneTransform(boneName) {
      return player.avatar?.getBoneTransform?.(boneName)
    },
    setSessionAvatar(url) {
      const avatar = url
      if (player.data.owner === world.network.id) {
        // if player is local we can set directly
        world.network.enqueue('onPlayerSessionAvatar', { avatar })
      } else if (world.network.isClient) {
        // if we're a client we need to notify server
        world.network.send('playerSessionAvatar', { networkId: player.data.owner, avatar })
      } else {
        // if we're the server we need to notify the player
        world.network.sendTo(player.data.owner, 'playerSessionAvatar', { avatar })
      }
    },
    damage(amount) {
      setHealth(nextHealth(player.data.health, -amount))
    },
    heal(amount = HEALTH_MAX) {
      setHealth(nextHealth(player.data.health, amount))
    },
    respawn() {
      if (!world.network.isServer) return warn(SERVER_ONLY_HEALTH)
      clearEffect(world, player) // come back free of any freeze, snare or seat
      setHealth(HEALTH_MAX)
      const spawn = world.network.spawn
      const rotationY = new THREE.Euler().setFromQuaternion(quaternion.fromArray(spawn.quaternion), 'YXZ').y
      world.network.sendTo(player.data.owner, 'playerTeleport', { position: spawn.position.slice(), rotationY })
    },
    hasEffect() {
      return !!player.data.effect
    },
    applyEffect(opts) {
      if (!opts) return
      const isServer = world.network.isServer
      const effect = {}
      // effect.id = uuid()
      if (opts.anchor) effect.anchorId = opts.anchor.anchorId
      if (opts.emote) effect.emote = opts.emote
      if (opts.snare) effect.snare = opts.snare
      if (opts.freeze) effect.freeze = opts.freeze
      if (opts.turn) effect.turn = opts.turn
      if (isMultiplier(opts.speed)) effect.speed = opts.speed
      if (isMultiplier(opts.jump)) effect.jump = opts.jump
      // the server counts its own effects' duration, so a client can't end them early
      if (opts.duration && !isServer) effect.duration = opts.duration
      const exit = normalizeExit(opts.exit)
      if (exit) effect.exit = exit
      if (opts.cancellable) {
        effect.cancellable = opts.cancellable
        delete effect.freeze // overrides
      }
      const config = {
        effect,
        onEnd: () => {
          clearTimeout(config.timer)
          if (activeEffectConfig !== config) return
          activeEffectConfig = null
          player.setEffect(null)
          if (isServer && player.serverEffect === effect) {
            player.serverEffect = null
            world.network.send('entityModified', { id: player.data.id, ef: null })
          }
          opts.onEnd?.()
        },
      }
      activeEffectConfig = config
      player.setEffect(config.effect, config.onEnd)
      if (isServer) {
        // mark it server-owned so the client can't clear or replace it (src/server/authz.js)
        player.serverEffect = effect
        if (opts.duration) config.timer = setTimeout(config.onEnd, opts.duration * 1000)
        world.network.send('entityModified', { id: player.data.id, ef: config.effect })
      }
      return {
        get active() {
          return activeEffectConfig === config
        },
        cancel: () => {
          config.onEnd()
        },
      }
    },
    cancelEffect() {
      activeEffectConfig?.onEnd()
    },
    push(force) {
      force = force.toArray()
      // player.applyForce(force)
      if (player.data.owner === world.network.id) {
        // if player is local we can set directly
        player.push(force)
      } else if (world.network.isClient) {
        // if we're a client we need to notify server
        world.network.send('playerPush', { networkId: player.data.owner, force })
      } else {
        // if we're the server we need to notify the player
        world.network.sendTo(player.data.owner, 'playerPush', { force })
      }
    },
    screenshare(targetId) {
      if (!targetId) {
        return console.error(`screenshare has invalid targetId: ${targetId}`)
      }
      if (player.data.owner !== world.network.id) {
        return console.error('screenshare can only be called on local player')
      }
      world.livekit.setScreenShareTarget(targetId)
    },
    setVoiceLevel(level) {
      if (!world.network.isServer) {
        return console.error(`[setVoiceLevel] must be applied on the server`)
      }
      if (!level && !voiceMod) {
        return // no modifiers to remove, this is a noop
      }
      if (!level && voiceMod) {
        voiceMod = world.livekit.removeModifier(voiceMod)
        return
      }
      if (level && !voiceMod) {
        voiceMod = world.livekit.addModifier(player.data.id, level)
        return
      }
      if (level && voiceMod) {
        voiceMod = world.livekit.updateModifier(voiceMod, level)
        return
      }
    },
    $cleanup() {
      activeEffectConfig?.onEnd()
      if (voiceMod) {
        voiceMod = world.livekit.removeModifier(voiceMod)
      }
    },
  }
}
