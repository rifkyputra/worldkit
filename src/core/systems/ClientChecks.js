import { findIssues, hasChecks } from '../extras/appChecks'
import { System } from './System'

/**
 * Client Checks System
 *
 * - Runs on the client.
 * - Keeps the last setup report of every app, for the builder sidebar.
 * - Reports are made when an app finishes building or changes what it declares. Reading one runs nothing.
 * - Not available to app scripts.
 *
 */
export class ClientChecks extends System {
  constructor(world) {
    super(world)
    this.reports = new Map() // app id -> report
  }

  /** One of: loading, crashed, unchecked (nothing to check, or the script did not run), issues, passed. */
  check(app, status) {
    if (app.destroyed) return
    const id = app.data.id
    const blueprint = app.blueprint
    let issues = []
    if (!status) {
      const { fields, requiredNodes } = app
      if (hasChecks(fields, requiredNodes)) {
        issues = findIssues({ fields, props: blueprint.props, requiredNodes, nodeIds: this.getNodeIds(app) })
        status = issues.length ? 'issues' : 'passed'
      } else {
        status = 'unchecked'
      }
    }
    this.reports.set(id, {
      instanceId: id,
      blueprintId: app.data.blueprint,
      version: blueprint?.version ?? null,
      status,
      issues,
    })
    this.emit('change', id)
  }

  remove(app) {
    if (this.reports.delete(app.data.id)) this.emit('change', app.data.id)
  }

  // from the model itself, as the script may have moved or removed nodes in the running app
  getNodeIds(app) {
    const ids = new Set()
    if (app.requiredNodes.length) app.getNodes()?.traverse(node => ids.add(node.id))
    return ids
  }

  /** Builders only: null for everyone else. */
  getReport(id) {
    if (!this.world.builder.canBuild()) return null
    return this.reports.get(id) || null
  }

  destroy() {
    this.reports.clear()
  }
}
