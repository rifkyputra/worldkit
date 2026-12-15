import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { anchorExitPose, normalizeExit } from '../src/core/extras/anchorExit.js'

const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`)

// reference in three.js. The rotation must come from decompose(): setFromRotationMatrix() assumes no scale and
// gave the wrong yaw for scaled anchors (the first version of this feature did that).
function reference(matrix, offset) {
  const position = new THREE.Vector3().fromArray(offset).applyMatrix4(matrix)
  const q = new THREE.Quaternion()
  matrix.decompose(new THREE.Vector3(), q, new THREE.Vector3())
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(q)
  return { position: position.toArray(), rotationY: Math.atan2(-forward.x, -forward.z) }
}

test('identity anchor: offset as-is, facing -Z (yaw 0)', () => {
  const pose = anchorExitPose(new THREE.Matrix4().elements, [0, -0.4, -0.8])
  assert.deepEqual(pose.position, [0, -0.4, -0.8])
  close(pose.rotationY, 0, 'yaw')
})

test('seat turned half way round: forward step lands behind world -Z, yaw is pi', () => {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(4, 1, 6), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), new THREE.Vector3(1, 1, 1))
  const pose = anchorExitPose(m.elements, [0, 0, -0.8])
  close(pose.position[0], 4, 'x')
  close(pose.position[2], 6.8, 'z')
  close(Math.abs(pose.rotationY), Math.PI, 'yaw')
})

test('matches three.js for rotated and scaled anchors', () => {
  for (const [yaw, scale] of [[0.3, 1], [-2.1, 2], [1.57, 0.5], [3, 1.3]]) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(1, 2, 3),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(scale, scale, scale)
    )
    const offset = [0.2, -0.4, -0.8]
    const got = anchorExitPose(m.elements, offset)
    const want = reference(m, offset)
    got.position.forEach((v, i) => close(v, want.position[i], `pos[${i}] yaw=${yaw}`))
    close(got.rotationY, want.rotationY, `yaw=${yaw}`)
  }
})

test('normalizeExit accepts restore, arrays and Vector3; rejects the rest', () => {
  assert.equal(normalizeExit(undefined), null)
  assert.equal(normalizeExit(null), null)
  assert.equal(normalizeExit('restore'), 'restore')
  assert.deepEqual(normalizeExit([0, -0.4, -0.8]), [0, -0.4, -0.8])
  assert.deepEqual(normalizeExit(new THREE.Vector3(1, 2, 3)), [1, 2, 3])
  const warn = console.warn
  console.warn = () => {}
  try {
    for (const bad of ['back', 5, [1, 2], [1, 2, NaN], [1, '2', 3], {}]) assert.equal(normalizeExit(bad), null, String(bad))
  } finally {
    console.warn = warn
  }
})

test('scaled anchor: yaw is the anchor yaw (setFromRotationMatrix would be off)', () => {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -2.1), new THREE.Vector3(2, 2, 2))
  close(anchorExitPose(m.elements, [0, 0, -1]).rotationY, -2.1, 'yaw')
  const naive = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(m))
  assert.ok(Math.abs(Math.atan2(-naive.x, -naive.z) - -2.1) > 0.1, 'the old computation really was off')
})
