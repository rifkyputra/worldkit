# App

The global `app` variable is always available within the app scripting runtime.

## Properties

### `.instanceId`: String

The instance ID of the current app.
Every app has its own unique ID that is shared across all clients and the server.

### `.version`: String

The version of the app instance.
This number is incremented whenever the app is modified which includes but is not limited to updating scripts and models.

### `.state`: Object

A plain old javascript object that you can use to store state in.
The servers state object is sent to all new clients that connect in their initial snapshot, allowing clients to initialize correctly, eg in the right position/mode.

### `.groups`: [String]

The names of the groups this app is in: the ones a builder added in the sidebar, plus any added with `app.addToGroup()`. Read only.

### `.{...Node}`

Inherits all [Node](/docs/scripting/nodes/Node.md) properties

## Methods

### `.on(name, callback)`

Subscribes to custom networked app events and engine update events like `update`, `fixedUpdate` and `lateUpdate`.

Custom networked events are received when a different client/server sends an event with `app.send(event, data)`. 

IMPORTANT: Only subscribe to update events when they are needed. The engine is optimized to completely skip over large amounts of apps that don't need to receive update events.

### `.off(name, callback)`

Unsubscribes from custom events and update events.

IMPORTANT: Be sure to unsubscribe from update events when they are not needed. The engine is optimized to completely skip over large amounts of apps that don't need to receive update events.

### `.send(name, data, skipNetworkId)`

Sends an event across the network.
If the caller is on the client, the event is sent to the server. The third argument `skipNetworkId` is a no-op here.
If the caller is on the server, the event is sent to all clients, with the `skipNetworkId` argument allowing you to skip sending to one specific client.

### `.emit(name, data)`

Emits a local event to the world that other apps can listen for (using `world.on(name, callback)`).
Emitted events are not networked and only "local" apps (on the same client or server) can receive/listen for them.

NOTE: you cannot emit built-in events such as `enter` or `leave` as these are internal and emitted when players enter or leave the world.

### `.onGroup(name, callback)`

Subscribes to messages sent to any group this app is in, using [`world.emitGroup()`](/docs/scripting/world/World.md).

The callback is called with `(data, { senderId, groups })`: a copy of the data, the `instanceId` of the app that sent it, and the group names that matched. See [Groups](/docs/scripting/Networking.md#groups).

### `.offGroup(name, callback)`

Unsubscribes from group messages. This also happens by itself when the app is rebuilt or removed.

### `.addToGroup(name)`

Adds this app to a group until it is next rebuilt. A name is 1 to 32 characters and can't start with `$`.

### `.removeFromGroup(name)`

Removes this app from a group its script added. Groups added by a builder can only be removed in the sidebar.

### `.get(nodeId)`: Node

Finds and returns any node with the matching ID from the model the app is using.
If your model is made with blender, this is the object "name".

NOTE: Blender GLTF exporter renames objects in some cases, eg by removing spaces. Best practice is to simply name everything in UpperCamelCase with no other characters.

### `.create(nodeName)`: Node

Creates and returns a node of the specified name.

### `.control(options)`

Gives you control to listen for inputs and modify things like camera position. See [Control(/docs/scripting/app/Control.md) for more info.

#### `.configure(fields)`

Configures custom UI for your app. See [Props](/docs/scripting/app/Props.md) for more info.

### `.validate({ requiredNodes })`

Lists the names of nodes the app's model must have. If one is missing, builders see a warning in the sidebar that names it. Call it at the top of your script.

```js
app.validate({ requiredNodes: ['Bulb'] })
```

Names must match exactly, as with `app.get()`. The check is a warning for builders only: it returns nothing, and the script still runs. See also [required fields](/docs/scripting/app/Props.md#required-fields).
