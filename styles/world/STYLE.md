# Style: WORLD

A story style for a subject bigger than you: a movement, a team, a place, a thing that grew
from one room into something huge. You build **one 3D world** out of that subject's own real
things, and the camera keeps coming back to it under different light as the story moves from
dawn to night. Your face appears between the scenes for the lines that are your opinion. Every
visual event gets a sound.

![World style preview](preview.png)

**Format:** vertical reel, 1080 x 1920, 30 fps (captured at 60 fps, blended down).
**You need:** a locked script with a source for every fact, a voiceover with word timestamps,
a talking-head take for your opinion lines, a music track you have the rights to, a small set of
sound effects, and an agent (or you) who can write a Three.js page.

**How to build it:** each 3D stage is a web page that you (or your agent) build with Three.js,
pinned to an exact version (this spec assumes r160, for example `three@0.160.0`). Render or
snapshot each stage, then bring the clips into ravyn with your face takes, captions and sound,
and build the edit there. The kit ships this spec, not 3D starter code: the world is yours to build.

## The one-line read

A story about something bigger than you, told through one 3D world made of that thing's own
real stuff, with your face between the scenes and a sound on every visual event.

## The five laws

1. **The subject is the hero. You are one beat.** Your part sits in the back half of the reel,
   said quietly, never the spine. The hook is about the subject, not about you.
2. **Everything 3D is built from the topic's real things.** The real kind of building, the
   real objects of each era (an old monitor, a hall, a departures board), the real years on
   real-looking objects. No stock clips. Facts on screen come only from the script's sources.
   If a number is not in a source, it does not go on screen.
3. **One world, payoffs that rhyme.** The camera keeps returning to the same place under
   different light: **dawn** for the intro, **midday** for growth, **golden** for today,
   **night** for the celebration, **sunset** for the close. Later beats pay off earlier frames:
   the crowd from the hook turns out to form the mark, the last wall holds everything under
   the same sign.
4. **A designed 3D intro, no face.** 10 to 12 s. One continuous camera that is **already moving
   on frame 0**. A big change every 2 to 3 s. The hook line huge enough to read with the sound
   off. The brand mark arrives **on its word**. A sound on every event (air, a riser, the
   break, the crowd, sparks, a hit on the name, a whoosh into the next scene).
5. **Music is chosen for its shape, sound effects for every event.** See Sound below.

## The three scene types

| Type | What is on screen | Use it for |
|---|---|---|
| **FULL 3D** | The 3D world fills the frame. No face. | The intro, every place-and-scale beat (growth, crowds, fireworks), the subject's main idea shown in 3D, the outro |
| **3D CARD** | The 3D scene in a card in the top half, your face below | Object beats: the old machine, the board, the tiles. Keeps your face in the reel |
| **FACE** | Your face fills the frame | Opinion and turn lines ("But that's not really why it matters") |

- Long stretches without your face are fine when the story needs them. Decide them on purpose.
- **Kinetic type stays rare:** one big word behind you once a reel, and the call to action
  lockup. The captions carry the rest.

## The world

- **One place, many lights.** Build the world once and reuse it. A new beat changes the light,
  the crowd and the objects, not the place.
- **Low-poly and readable.** Simple boxes and extrusions with flat colours, lit well. Detail
  goes into light and shadow, not into polygons.
- **Crowds are instanced low-poly capsules.** One body capsule plus one head sphere per person,
  drawn with `InstancedMesh` so hundreds cost almost nothing. Capsules can walk into a shape
  (a letter, a mark, a number from the script).
- **People are never tinted.** If you need a coloured person, use a faceless low-poly figure,
  never a recoloured realistic character.
- **Rigged characters, if you use them,** start their animation from the rest pose. Sample a
  clip a few seconds in (about 3 s), never from its first frame.
- **Logos.** Trace a real logo into geometry only if you have permission to use that logo.
  Otherwise build a generic mark (a gem, a letter, a simple shape) in its place.

## Look

| Token | Value | Use |
|---|---|---|
| Engine | Three.js r160, pinned exactly | every stage |
| Tone mapping | AgX, exposure about 1.0 | filmic colour, no blown skies |
| Shadows | soft PCF (`PCFSoftShadowMap`), one sun, map 2048 | every outdoor scene |
| Ambient occlusion | GTAO, radius about **1.6 outdoors**, **0.35 indoors** | contact shadow in corners |
| AO under open sky | **OFF** | GTAO draws a dark box over the sky |
| Bloom | light: strength 0.25 to 0.45, threshold 0.85 | windows, sparks, the mark |
| Grain + vignette | grain about 0.04, vignette darkening 0.25 to 0.35 at the corners | holds it together as film |
| Capture | 60 fps, blended to 30 | real motion blur on every move |
| Caption font | Inter 800, about 76 px | everything you say |
| Hook font | Inter 900, 150 to 190 px, letter spacing -0.03em | the intro line, sound-off readable |
| Label font | JetBrains Mono 600, 30 px, letter spacing 0.16em | a year, a place label, a small eyebrow |

**Sky presets** (starting values, tune per world):

| Light | Sky top | Horizon | Sun | Mood |
|---|---|---|---|---|
| Dawn | `#2A3A66` | `#F2A37A` | `#FFD2A8`, low, warm | the intro, the start |
| Midday | `#4C86D8` | `#CFE3F2` | `#FFFFFF`, high | growth, scale |
| Golden | `#3E5C8C` | `#FFB45E` | `#FFC27A`, low, long shadows | today |
| Night | `#060A1A` | `#1B2340` | moon `#9DB4FF`, windows warm | celebration, fireworks |
| Sunset | `#2B1E4A` | `#FF7A4D` | `#FF9A6A`, very low | the close |

## Camera and motion

- **Calm, eased cameras.** Put a few keys per shot and move through them on a Catmull-Rom curve
  (`CatmullRomCurve3`), then smooth the speed so it eases in and out. No jitter, no snaps.
- **Already moving.** No shot starts still. The intro camera is in motion on frame 0.
- **One focus per frame.** One thing the eye should land on. Everything else is set dressing.
- **A big change every 2 to 3 s** in the intro: light, scale, a crowd arriving, the mark rising.
- **Cue the camera from the voice.** Each stage's camera keys hang off words in its own
  sentence. Search for a cue word **from the stage's own sentence on**, never from the top of
  the script: a word that appears twice will otherwise grab the wrong moment and freeze the camera.
- **Key one frame inside a clip.** A keyframe placed exactly at a clip's end is dropped. Put the
  last key one frame before the end.

## Captions

- Every word you say, in order, timed to your voice. Two lines maximum, 4 to 7 words.
- On FULL 3D, white Inter 800 with a soft dark shadow so it reads over a bright sky.
- On FACE and 3D CARD, the same caption, sitting under the chin or on the seam of the card.
- Facts and years on screen are copied from the script's sources, never typed from memory.

## Sound

- **Pick the music for its shape.** Measure each candidate's loudness every 10 s and choose the
  one whose quiet open, break and outro land on the story's turns (the break on the "but this
  time was different" line, the outro on the closing question).
- **Start the track on its first sound,** never on its silent head.
- **Stretch it at most about 3%** to fit. More than that and it sounds wrong.
- **Duck it under the voice** (sidechain or a volume dip on every line). The voice always wins.
- **One sound effect per visual event,** placed on the frame the event happens: whoosh on a
  camera move, a crowd swell when capsules arrive, crackle on sparks, a hit when the name lands.
- **No generic sound past 8 uses** in one reel. After that, find a different one.
- Use only music and effects you have the right to use, and avoid tracks registered for
  automatic copyright claims.

## Safe zone

Nothing important below **y 1700**. Instagram and TikTok put their buttons and caption there.
In FULL 3D, keep the hook line, the mark and the focus of the shot above it.

## Traps (each one looks fine until the render)

- **A repeated cue word** freezes a camera. Search from the stage's own sentence on.
- **A key at a clip's end** is dropped. Key one frame inside.
- **The camera inside a wall.** A curve between good keys can pass through a wall, a lamp or a
  hedge. Check a still at **0.65 of every span** before rendering.
- **AO under open sky** draws a dark box. Turn GTAO off for shots that look up at the sky.
- **Tinted people** look ill. Never tint people.
- **Rest-pose arms.** Rigged animations fade in from the rest pose. Sample a few seconds in.
- **A stopped render can leave many GB** in `%TEMP%\hf-render-*`. Delete those folders after you
  stop a render, or your drive fills up.
- **A cut 1 to 4 frames after a scene boundary flashes.** Move the boundary onto your cut.

## Checklist before you render

- [ ] The hook is about the subject; your part is one beat in the back half
- [ ] Every 3D scene is built from the topic's real things
- [ ] Every fact and year on screen comes from the script's sources
- [ ] The same world returns under at least three different lights
- [ ] At least one later beat pays off an earlier frame
- [ ] The intro is 10 to 12 s, faceless, moving on frame 0, a big change every 2 to 3 s
- [ ] The hook reads with the sound off; the mark lands on its word
- [ ] All three scene types are used; kinetic type appears at most twice
- [ ] A still at 0.65 of every span shows no camera inside walls or props
- [ ] GTAO is off in every open-sky shot
- [ ] The music's quiet open, break and outro land on the story's turns
- [ ] The track starts on its first sound, stretched no more than about 3%, ducked under the voice
- [ ] Every visual event has a sound; no single sound used more than 8 times
- [ ] Any traced logo is one you have permission to use
- [ ] Nothing important below y 1700
- [ ] Zero long dashes anywhere on screen
- [ ] Frames pulled from the final render look right (the preview is not the render)
