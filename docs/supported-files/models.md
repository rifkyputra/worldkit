# Models

Dragging and dropping a `glb` model directly into a world will convert it into an "App" with no script or config attached to it.

For the purposes of these docs, we will assume you are using Blender to author 3D models and export them to GLTF-Binary (glb) files to use in your world.

## Naming Conventions

The names of your objects will be used as the ID's for nodes when using the scripting API.

It's recommended to use UpperCamelCase for all blender object names, as the GLTF exporter will replace things like spaces with other characters, making it harder to find your meshes/nodes when writing scripts in-world.

## Duplicate Linked

When using the same mesh multiple times inside a single model, be sure to use the Duplicate Linked (Option + D) option so that the objects share the same underlying mesh.

This not only reduces the file size of your model, but our engine is able to better optimize and automatically instance those meshes together in a single draw-call for huge performance.

## LODs

- TODO: lod node
- TODO: inserting lod children

## Collision

- TODO: rigidbody node
- TODO: collider node
- TODO: wireframe display
## Compressed models

Upload compressed models as ordinary `.glb` files. worldkit loads these glTF compression extensions:

| Extension | What it compresses | Browser | Server |
| --- | --- | --- | --- |
| `EXT_meshopt_compression` with `KHR_mesh_quantization` (meshopt) | geometry, morph targets, animation | yes | yes, colliders build from it |
| `KHR_texture_basisu` (KTX2, Basis Universal) | textures, in the download and in GPU memory | yes | ignored, the server never draws textures |
| `KHR_draco_mesh_compression` (Draco) | geometry | yes | no |

Meshopt is the recommended geometry format. The server cannot decode Draco, so on the server a Draco model fails to load
like a broken file: the server logs `Draco-compressed geometry cannot be decoded on the server`, the app has no
server colliders and its script does not run on the server, while visitors still see the model. Use meshopt instead.

The decoders are served by the world server itself from `decoders/` next to the world page, and a browser only
downloads the KTX2 or Draco decoder when a model in the world uses it. The meshopt decoder is part of the client.

## Optimizing models

These two commands use [glTF Transform](https://gltf-transform.dev) through `npx`, so nothing needs to be installed in
the project. The texture command also needs [KTX-Software](https://github.com/KhronosGroup/KTX-Software/releases) on
your `PATH`.

```bash
# 1. textures to KTX2 (skip this for a model without textures)
npx @gltf-transform/cli etc1s model.glb model-ktx2.glb
# 2. geometry and animation with meshopt
npx @gltf-transform/cli meshopt model-ktx2.glb model-small.glb
```

Run them in this order. Running `etc1s` on a meshopt file writes the geometry back out uncompressed. For the default
`base-environment.glb` these two commands give 1.46 MB to 120 KB. `uastc` instead of `etc1s` keeps more texture
detail (useful for normal maps) but gives larger files.

Check the result in a world before you replace the original:

- Avoid `gltf-transform optimize` with its default options. It deletes empty nodes (snap points, markers), joins
  meshes, merges materials that only differ by name and simplifies geometry, so `app.get('Name')` and material
  names in scripts stop finding what they look for.
- Meshopt stores vertex positions as small integers and moves part of each mesh's size and offset into its node.
  A mesh node without children gets a different `scale` and `position`; it looks the same in the world, but a
  script that sets that node's scale or position to a fixed value will now get a different result, so change them
  relative to their starting value. A mesh node with children keeps its transform, but its mesh moves into a new
  unnamed child node, so custom properties such as `node: collider` on it no longer reach the mesh. Keep colliders
  and other meshes with custom properties as nodes without children.
