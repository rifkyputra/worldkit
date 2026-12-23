# Audio

Represents a single audio clip that can be played in the world.

## Properties

### `.src`: String

An absolute url to an audio file, or an asset url from an audio file embedded in the app.

Currently only `mp3` files are supported.

On the client the file starts loading as soon as the node is added to the world, and again whenever `src` changes, so the first `play()` starts quickly.

### `.volume`: Number

The audio volume. Defaults to `1`.

### `.loop`: Boolean

Whether the audio should loop. Defaults to `false`.

### `.group`: Enum('music', 'sfx')

The type of audio being played. Choose `music` for ambient sounds or live event music etc. Choose `sfx` for short sound effects that happen throughout the world.

Users are able to adjust the global audio volume for these groups independently.

Defaults to `music`.

### `.spatial`: Boolean

Whether music should be played spatially and heard by people nearby. Defaults to `true`.

### `.distanceModel`: Enum('linear', 'inverse', 'expontential')

When spatial is enabled, the distance model to use. Defaults to `inverse`.

### `.refDistance`: Number

When spatial is enabled, the reference distance to use. Defaults to `1`.

### `.maxDistance`: Number

When spatial is enabled, the max distance to use. Defaults to `40`.

### `.rolloffFactor`: Number

When spatial is enabled, the rolloff factor to use. Defaults to `3`.

### `.coneInnerAngle`: Number

When spatial is enabled, the cone inner angle to use. Defaults to `360`.

### `.coneOuterAngle`: Number

When spatial is enabled, the cone inner angle to use. Defaults to `360`.

### `.coneOuterGain`: Number

When spatial is enabled, the cone inner angle to use. Defaults to `0`.

### `.currentTime`: Number

Gets and sets the current playback time, in seconds.

### `.onEnd`: Function

Called once when a non-looping sound reaches its end by itself. It is not called after `stop()` or `pause()`, or for a play that a newer `play(true)` replaced. Defaults to `null`.

```js
const intro = app.create('audio', { src: props.intro?.url, group: 'music', spatial: false })
const theme = app.create('audio', { src: props.theme?.url, group: 'music', spatial: false, loop: true })
app.add(intro)
app.add(theme)
intro.onEnd = () => theme.play()
intro.play()
```

### `.{...Node}`

Inherits all [Node](/docs/scripting/nodes/Node.md) properties

## Methods

### `.play()`

Plays the audio. 

NOTE: If no click gesture has ever happened within the world, playback won't begin until it has.

### `.pause()`

Pauses the audio, retaining the current time.

### `.stop()`

Stops the audio and resets the time back to zero.

### `.fade(volume: Number, seconds: Number)`

Ramps the volume smoothly from where it is now to `volume` over `seconds`. `.volume` reads the target value straight away and keeps it once the fade is done. Setting `.volume` cancels a running fade. A fade started right after `play()`, while the file is still loading, carries on from the point it has reached when playback begins. `volume` and `seconds` must be numbers `>= 0`; `0` seconds sets the volume at once.

The fade only changes the volume. To stop the music after fading out, call `stop()` yourself.

```js
music.volume = 0
music.play()
music.fade(1, 2) // fade in over two seconds

// later
music.fade(0, 3)
setTimeout(() => music.stop(), 3000)
```
