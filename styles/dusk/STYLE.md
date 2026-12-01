# Style: DUSK

A faceless story style drawn in flat 2D shapes, set at dusk, with real depth. Every spoken line
gets its own small illustrated scene, and each scene is a literal picture of what the line says:
if you say "it failed 40 times", the viewer sees a pile of dead apps and a sign that reads 40.
The shapes are flat, but the world is built in layers that move at different speeds, so it feels
like a camera is looking into a real place. Use it for whole reels, or just for a hook.

![Dusk style preview](preview.png)

**Format:** vertical reel, 1080 x 1920, 30 fps.
**You need:** a voiceover (your own voice), the script split into lines, and a small set of sound
effects (whooshes, clicks, a riser, a pop, a hit). No footage, no photos, no stock.

**How to build it:** say "build it in the dusk style". Each scene is drawn as an HTML/SVG page
(flat shapes, no images) and rendered or snapshotted in ravyn, where you place it on the timeline
under your voice, leave notes on the frame and render.

## The one-line read

A flat vector world at dusk, built in layers at different depths, where one thing is about to
happen and the frame waits for it.

## The seven ingredients

Every scene has all seven. If one is missing, it stops looking like this style.

1. **Flat shapes, no outlines.** Every object is a filled shape with rounded corners. Shade is
   one darker flat tone on one side of the object (for example its right third). Never a
   gradient on an object, never a stroke around it.
2. **One dusk sky does the lighting.** A vertical sky gradient, a soft sun with a wide glow,
   and haze on the horizon. Everything in shade takes the sky's violet.
3. **Depth comes from layers, not from 3D.** Seven layers, back to front: sky, far, ground,
   subject, structure, flying pieces, foreground. The far layer is slightly blurred, the
   foreground is strongly blurred, and each layer moves a different amount when the camera
   pushes.
4. **Warm subject on a cool world.** The thing the eye must follow is red and yellow (a red
   shirt, a yellow lamp, a cardboard box). The world around it is violet.
5. **One accent-colour thing per scene.** Your accent colour appears once in the frame, on the
   one piece that matters. That same piece carries the handoff into the next scene.
6. **Light is drawn.** Lamp glow, beams, trails and haze are soft blurred shapes at low opacity,
   painted on like any other shape.
7. **A film finish.** Grain over everything and a dark vignette in the corners.

## Scenes: one line, one picture

1. **One scene per spoken line.** When the sentence changes, the scene changes.
2. **Show exactly what the line says.** Not a mood, not a metaphor. Read the line out loud and
   draw the nouns in it. "I built an app on a rooftop" is a person, a desk, a rooftop, an app.
3. **Type lives only on real signs.** Signboards on posts, screens, labels on boxes, a ticket.
   Never floating text, never captions laid over the art. Use type for the one number or phrase
   the line hangs on ("40 TIMES", "DAY 41"), not for the whole sentence.
4. **Apps are tiles.** An app is a rounded square tile with a plain glyph: triangle, dot,
   square, bolt, star or ring. Never copy a real logo. Dead or failed apps are the grey tile
   colours; the one that matters is your accent colour.
5. **People are flat faceless silhouettes.** A head circle, a rounded body, rounded limbs, one
   shade tone on one side. Their pose tells the story: arms up for a win, head down for a loss,
   arms forward at a keyboard for work.
6. **The palette can turn with the story.** Dusk is the default. For a story's turn you may
   shift one scene toward dawn (warmer, brighter, a lower sun) or night (deep blue sky, stars,
   lit windows doing the lighting). Keep every other rule the same.

A typical scene, back to front: sky and sun, blurred far hills or skyline, the ground plane,
the subject (a person, a desk, a pile), a structure in shade (a building, a water tank, a sign),
small flying pieces (sparks, dust, debris), and one or two big blurred shapes in the foreground
(a rail post, a box, a tile) at the bottom corners.

## Motion

- **One eased camera push per scene.** The world scales 1.00 to 1.085 around the point that
  matters. Parallax per layer: sky 0.012, far 0.03, world 0.085, foreground 0.22. The
  foreground moves the most, which is what sells the depth.
- **Things approach by perspective, not by sliding.** A subject coming toward the camera scales
  as `scale = 0.36 / (1 - u x 0.64)` about the vanishing point (u goes 0 to 1), so it grows
  faster the closer it gets.
- **Nothing is still.** A small bounce or sway on every living thing: a vehicle bounces about
  2.6 px, a stack sways, each piece in a stack wobbles more the higher it sits, a person
  breathes.
- **The reveal is earned.** The important thing is hidden at first and rises into view on its
  own (it clears the edge of the frame, it comes out of the box). Do not just show it.
- **A pulse points at the thing that matters.** Twice, scale 1.34, with a glow in its colour.
- **Time slows before a hit.** In the last stretch before impact, run the action at about 38%
  speed. The wait is the tension.
- **The hit:** a white flash for 0.11 s, a decaying shake of about 30 px, a 3.5% zoom punch,
  and debris. The knocked pieces jump to the foreground layer and grow as they fly at the lens.
- **The handoff into the next scene:** the one accent-colour piece flies to the centre and grows
  until it covers the whole frame, then an iris opens on the next scene (about 0.35 s). This is
  how every scene change should feel: the accent thing carries you across.
- **Real motion blur.** Render at 60 fps and blend down to 30, or blend 6 sub-frames per frame.
  Fast things smear, slow things stay sharp.

## Look

| Token | Value |
|---|---|
| Sky gradient, top to horizon | `#2a1f63` at 0, `#8b3f8f` at 38%, `#f0637a` at 56%, `#ffb46b` at 66% |
| Sun | `#fff0bd`, radius 150, glow radius 430 fading to `#ffb46b` |
| Far hills | `#7a4a86`, `#5b3a78` |
| Far poles | `#3b2a5e` |
| Ground | sand `#c8724a` · road `#2a2147` · road lines `#f8e6bf` |
| Structure in shade | `#3f3266` dark · `#55467f` edge · `#66568f` face · `#8676ad` top light · `#7a6aa3` rail · `#1c1638` underside |
| Subject (warm) | red `#f4493d` · red shade `#c5322f` · yellow `#ffcf3d` · glass `#1c2148` · tyre `#15122b` · lamp `#fff6cf` |
| Cardboard | `#f0bd7c` · shade `#e3ad6c` · tape `#d79a58` |
| App tiles | `#19b37a` `#2f9bff` `#ff5a4f` `#ffb020` `#1b1838`, glyph `#fffaf0` |
| Your accent colour | default `#9b5cff` (pick your own), used once per scene |
| Hazard | `#ffcf3d` on `#1b1838` |
| Blur | far 2.2 px · dust 5 px · foreground 8 px · light beams 16 px |
| Grain | fractal noise 0.9, overlay blend, 22% opacity |
| Vignette | `#0c0828`, 75% at the corners, clear inside the middle half |
| Sign type | Inter 900, only on real signs inside the scene |

- Corners are always rounded. A tile is a 100 px square with a 22 px radius at scale 1.
- Shade is always on the same side across a scene (pick the side away from the sun).
- Signs are a dark board (`#2c2752` inside a `#15122b` frame) with white or warm type. One sign
  per scene is plenty.
- The accent colour also lights its own glow: a soft radial glow behind the accent piece,
  violet at the centre, fading to nothing.

## Captions

This style has no caption track by default. The sign in each scene carries the key word or
number, and your voice carries the rest. If you want captions anyway, keep them small, above
y 1700, and never on top of the sign.

## Facecam (optional)

The style is faceless. For opinion lines where your face helps, pair it with the Window style:
drop your camera into a STACK or BUBBLE window over a dusk scene, then go back to full-frame
scenes for the story.

## Sound

- **Your voice leads.** It is the loudest thing, always.
- **One sound per visual event, placed on its event.** A click on each pulse, a whoosh on each
  flying piece, a riser that peaks on the hit, a low slam plus bass on the hit, an airy whoosh
  as the accent piece fills the frame, a pop when the iris opens.
- When time slows, drop the pitch of whatever bed is playing.
- **Music is optional and low.** For a short hook you can skip music and let the sound effects
  carry the rhythm. For a whole reel, a quiet bed under your voice is fine.

## Safe zone

Nothing important below **y 1700**. Instagram and TikTok put their buttons and caption there.
The blurred foreground can sit there (it is meant to be out of focus), but signs, the subject
and the accent piece stay above it.

## Checklist before you render

- [ ] One scene per spoken line, and each scene shows exactly what its line says
- [ ] Every shape is flat with rounded corners: no outlines, no gradients on objects
- [ ] Shade is one darker flat tone on one side
- [ ] All seven layers are there, far slightly blurred, foreground strongly blurred
- [ ] The subject is warm, the world is violet
- [ ] Exactly one accent-colour thing per scene, and it carries the handoff
- [ ] Type only on real signs, screens or labels, never floating
- [ ] App tiles use plain glyphs, no real logos; people are faceless silhouettes
- [ ] One camera push per scene, each layer moving its own amount
- [ ] Nothing is fully still
- [ ] Grain and vignette on every frame
- [ ] Rendered with real motion blur (60 to 30, or 6 sub-frames)
- [ ] Every sound sits on its event, and your voice is the loudest thing
- [ ] Nothing important below y 1700
