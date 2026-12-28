import { System } from './System'

/**
 * Groups System
 *
 * - Runs on both the server and client.
 * - Tracks which running apps are in which group, and delivers local messages to them.
 * - Nothing here touches the network.
 *
 */
export class Groups extends System {
  constructor(world) {
    super(world)
    this.members = new Map() // name -> Set of apps
  }

  join(app, name) {
    let apps = this.members.get(name)
    if (!apps) {
      apps = new Set()
      this.members.set(name, apps)
    }
    apps.add(app)
  }

  leave(app, name) {
    const apps = this.members.get(name)
    if (!apps) return
    apps.delete(app)
    if (!apps.size) this.members.delete(name)
  }

  getIds(name) {
    return Object.freeze(Array.from(this.members.get(name) || [], app => app.data.id))
  }

  emit(sender, names, event, data) {
    // snapshot who gets the message before any handler runs, so handlers can freely join, leave or destroy
    const deliveries = new Map() // app -> { groups, callbacks }
    for (const name of new Set(names)) {
      for (const app of this.members.get(name) || []) {
        const callbacks = app.groupListeners.get(event)
        if (!callbacks?.size) continue
        const delivery = deliveries.get(app)
        if (delivery) delivery.groups.push(name)
        else deliveries.set(app, { groups: [name], callbacks: [...callbacks] })
      }
    }
    const senderId = sender.data.id
    // copy up front: data that can't be copied is the sender's error, not a recipient's
    for (const delivery of deliveries.values()) {
      delivery.data = structuredClone(data)
    }
    for (const [app, { groups, callbacks, data }] of deliveries) {
      for (const callback of callbacks) {
        // removed since the snapshot, eg the app was destroyed or rebuilt
        if (!app.groupListeners.get(event)?.has(callback)) continue
        try {
          callback(data, { senderId, groups: [...groups] })
        } catch (err) {
          console.error(err)
        }
      }
    }
  }

  destroy() {
    this.members.clear()
  }
}
