/**
 * Returns an attribute's XYZ values as a tightly packed Float32Array, for PhysX cooking.
 *
 * Plain float attributes are returned as they are. Quantized (KHR_mesh_quantization, used by meshopt files),
 * normalized and interleaved attributes are read through getX/getY/getZ, which dequantizes them.
 */
export function float32Positions(attribute) {
  const plain =
    !attribute.isInterleavedBufferAttribute &&
    !attribute.normalized &&
    attribute.itemSize === 3 &&
    attribute.array instanceof Float32Array
  if (plain) return attribute.array
  const out = new Float32Array(attribute.count * 3)
  for (let i = 0; i < attribute.count; i++) {
    out[i * 3] = attribute.getX(i)
    out[i * 3 + 1] = attribute.getY(i)
    out[i * 3 + 2] = attribute.getZ(i)
  }
  return out
}
