// field types that only show something and hold no value
const VALUELESS = ['section', 'button']

/** Whether the sidebar shows a field from `app.configure()`, given the app's current props. */
export function isFieldVisible(field, props) {
  if (field.hidden) return false
  if (Array.isArray(field.when)) {
    for (const rule of field.when) {
      if (rule.op === 'eq' && props[rule.key] !== rule.value) return false
    }
  }
  return true
}

function isRequired(field) {
  return !!field.required && !VALUELESS.includes(field.type)
}

function isMissing(field, value) {
  if (value === undefined || value === null || Number.isNaN(value)) return true
  if (typeof value === 'string') return !value.trim()
  if (field.type === 'file') return !value.url
  return false
}

export function hasChecks(fields, requiredNodes) {
  return requiredNodes.length > 0 || fields.some(isRequired)
}

/**
 * Check an app's setup. Issues name the field or node, and never include a prop's value.
 * `nodeIds` is a Set of the node ids in the app's model.
 */
export function findIssues({ fields, props, requiredNodes, nodeIds }) {
  const issues = []
  for (const field of fields) {
    if (!isRequired(field) || !isFieldVisible(field, props) || !isMissing(field, props[field.key])) continue
    issues.push({
      code: 'required-field',
      severity: 'warning',
      message: `${field.label || field.key} is required.`,
      field: field.key,
    })
  }
  for (const node of requiredNodes) {
    if (nodeIds.has(node)) continue
    issues.push({
      code: 'missing-node',
      severity: 'warning',
      message: `This model has no node named ${node}. Rename the mesh to ${node} or choose a compatible model.`,
      node,
    })
  }
  return issues
}
