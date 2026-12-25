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

Meshopt is the one supported geometry compression, because it works in the browser and on the server, where
colliders and app scripts need the geometry.

### Draco is refused

Draco geometry compression (`KHR_draco_mesh_compression`) is not supported. When you upload a `.glb`, `.gltf` or
`.vrm` that uses Draco, the world refuses it and shows this message in chat:

```
Draco-compressed models are not supported. Convert the model to meshopt with: npx @gltf-transform/cli meshopt in.glb out.glb
```

Convert the file with that command (glTF Transform reads Draco and writes meshopt) and upload `out.glb`:

```bash
npx @gltf-transform/cli meshopt model-draco.glb model.glb
```

From Blender, export again with the glTF exporter's **Data > Compression** option turned off, then run the same
`meshopt` command on the export (see [Optimizing models](#optimizing-models)).

A `.vrm` avatar cannot go through glTF Transform, because it drops the VRM data. Export it again from your VRM tool
with Draco turned off.

A Draco model that a world stored before this change shows the crash block, and the server and browser consoles log
the same message. Replace it with a converted model.

The KTX2 decoder is served by the world server itself from `decoders/` next to the world page, and a browser only
downloads it when a model in the world uses KTX2. The meshopt decoder is part of the client.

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
