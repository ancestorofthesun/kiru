# Kiru release notes

## Local build: Six languages

- Kiru is fully translated into Svenska, Français, Español, 日本語 and Português (new), next to English: every window, tab, button, tooltip, guide step and message. Anything that is a name (fonts, keys, file names) stays as it is. German and Korean are gone.
- The Windows installer starts by asking for your language (it picks the language of the PC first) and shows every page in it. Kiru then starts in that language; Settings > Language still changes it any time. On macOS and Linux Kiru starts in the computer's language when it has it.
- Tooltips made from a button's text keep its parts apart ("Every beat · 1 cut per beat"), so each part is translated; numbers inside messages (cut counts, speeds, times) are kept while the words around them are translated.
- Fixed: the Timeline's Project panel header cut off its buttons when the words got longer (also "Import" in English on narrow windows). The buttons go to a second row instead.
- Download site: a language picker on the first visit (and behind the globe in the top bar) and the whole site, with screenshots taken in each language, in all six languages.

## Local build: Three modes, smaller installer

- Kiru is now three modes: Beat Sync, Timeline and Image Editor. The separate Manga and Voice tabs are gone; voice-overs are still made inside Beat Sync (Clips) and the Timeline (Voice tab).
- The model folders are named for what they hold: background_removal (the cut-out models and the GPU test notes) and voices. Folders from older versions are moved over by themselves the first time Kiru or Start_Tool.bat runs, so nothing is downloaded again.
- Smaller Windows installer: the NVIDIA GPU libraries were packed twice (once by PyInstaller next to the app, once in the nvidia folder Kiru actually loads them from). Only one copy is packed now, and the installer is compressed harder. No feature was removed.
- The Windows build now runs the GPU test inside the finished Kiru.exe (on PCs with an NVIDIA card) before it makes the installer.
- Releases name their files the same every time (Kiru-Windows-Setup.exe, Kiru-macOS.dmg, Kiru-Linux.AppImage, Kiru-Linux.tar.gz), so the download site always links to the newest one.
- New short README and a new download site.

## Local build: First-edit guide + My styles

- New users get a short welcome after the tour: "You can do this. Really." Pick "Guide me through it" and a small guide in the corner walks you through a whole first edit in seven small steps: choose a song, let Kiru find the beat, add clips, fill every cut, watch it, make it yours (optional), export it.
- Each step says what to do, why it matters, and has a "Stuck?" tip. Buttons in the guide do the step for you where they can (Fill them for me, Play from the start, Open Clips / Export...). "Show me where" lights up the right button. Every step ticks itself the moment it is done, with a short word of encouragement and a progress bar.
- The first finished export celebrates: the number of cuts, the song, the length, and a short note that you just did it. Later exports count your edits.
- My styles (Project > My styles, or right after your first export): save the look and feel of an edit - transitions, flash, Pulse, Velocity, the grade and polish, export settings and the shape - and put it on the edit on screen or on your next edit (it goes on by itself after the next Analyze). Ctrl+Z takes a style off again. Song and clips are never part of a style.
- Next steps: after the first edit, the guide switches to small things to learn one at a time (own transition for one cut, Pulse, a title, a camera move, a speed ramp, overlays, saving your style, a look at the Timeline), each ticked by doing it.
- "Tutorial" is now called the guide everywhere (Help, Settings).
- The app, the start-up scripts, the translations and the README now name every feature for what it does (background removal, Select Subject, cut-out models).
- Fixed: a Window / Shape wipe with no picture chosen yet cut one frame early in the export (now a plain cut on the same frame as the preview).
- Fixed: the Timeline cut-out matte follows a video's playback speed again exactly as before (it was rewritten when pictures got cut-outs).

## Local build: Motion blur + finishing touches

- Real motion blur: a moving cut (Camera, Camera velocity, keyframes, Animation with Motion blur) is drawn at several moments inside each frame and averaged, so fast moves smear smoothly - the faster the move, the longer the smear - in the preview and the export alike (it replaces the old 3-frame blend that left ghost copies). Camera velocity has Motion blur on by default (Velocity step).
- The Window / Shape wipe transitions are motion-blurred too as they fly through / grow.
- Fixed: the first and last frame of a motion-blurred cut could go dark.
- The flash on every cut is now full white (it was slightly grey in the export).
- Cut-out & silhouette: Edge - Outline (a clean sticker outline) or Splatter (the edge breaks into ink fragments, the manga look), with colour, size and a shuffle.
- Background builder: Lens flares (hot core, halo, streak and rays; twinkle or drift). Purple warp streaks are the Light streaks layer.

## Local build: Window transitions & shape wipes

- New transition "Window / Shape wipe (your picture)", in Beat Sync and on the Timeline.
- Window: any picture with a hole - the hole shows the next shot while the picture arrives over the old one (rises, drops, slides in from the left or right, pops, spins in or is already there), then the camera flies through the hole until the next shot fills the frame. Size and tilt are yours.
- Shape wipe: the next shot grows inside a shape with an outline - ready-made heart, circle, star, rounded box, diamond and burst, or the silhouette of any picture (a PNG). Spin and tilt as it grows.
- Window & shape maker: pick a picture from the bin or open one, then cut the hole with the magic wand (click an area, with a tolerance), a box or a circle; or use the picture's own transparency; or let Kiru remove the background around the object. Made windows are kept with the project.
- Beat Sync: one Window / Shape setting for every cut that uses it (Transitions step); Timeline: per transition (Effect Controls).
- Preview and export match.

## Local build: Velocity upgrade

- Camera velocity (Velocity step): the camera rockets in, glides slow through the middle of the cut and rockets out again (fast - slow - fast) - the velocity look on stills, manga panels and any shot, which speed alone can't give. Styles: Mixed (a different move each cut), Zoom in, Zoom out, Pan, Spin in; Strength and Slow-down. Whole edit or This cut, like the speed velocity. A cut's own Camera wins over it.
- Flash on every cut: white or black, fading over three frames (whole edit).
- Overlays of a cut: "Rides the camera" - on, it moves with the cut's camera (Camera, Camera velocity, keyframes), stuck to the picture; off (as before), it stays put on the screen. Text layers on top of the edit stay put.

## Local build: See-through video + Camera

- See-through video: Kiru now reads videos with an alpha channel (ProRes 4444, PNG / QuickTime Animation .mov, VP8 / VP9 WebM with alpha). Their own transparency becomes the cut-out automatically, as with see-through GIFs, in Beat Sync overlays and on the Timeline.
- Background builder: a new "See-through" base - only the layers, no background - makes a see-through clip (ProRes 4444) to lay over your footage as an overlay. A full-frame one covers the frame when added as an overlay.
- Camera (in the Animation box: Beat Sync cuts, Timeline clips and anything else with that box): Push in, Pull out, Drift left / right, Rise, Sink, Tilt, Push + tilt, Dutch angle, Handheld and Breathing zoom, with an amount and a feel. It always zooms in enough that no edge shows.
- On the beat (no cutting): zoom punches, shakes or both on every beat inside the shot, with a strength. Beat Sync uses the song's beats; the Timeline uses your markers and detected beats.

## Local build: Background builder

- New Background builder (Beat Sync: the "Background builder" tile in the bin; Timeline: "Background" in the Project panel). Build a background from layers and it is made into a clip that loops seamlessly, at your edit's size, and goes into the bin.
- Base: one colour, a gradient (2 or 3 colours, any angle) or a radial gradient, plus grain and vignette.
- Layers (up to 10, bottom to top): circles, rings, squares, diamonds, triangles, stars, hearts, crosses, plus signs, arrows and sparkles; a tilted band (with halftone dots), a wedge, stripes, halftone, sunburst, speed lines, light streaks, a retro grid and glow orbs.
- Each layer has its own colours, opacity, size, how many, angle, glow, outline-only, layout (scattered, grid, ring, one big) and motion: still, drift (any direction), spin, pulse, orbit, twinkle, fly out and wobble, with speed and amount. Reorder, copy, hide, shuffle.
- Lock to the song's tempo: the loop is a whole number of bars and Pulse layers hit on the beat.
- Use the clip as a cut, behind a cut-out (Background removal > clip from the bin) or as an overlay. The last background you built is kept for next time.

## Local build: Depth + pro text styling

- Depth (Beat Sync): a text or picture layer can sit "Behind the subject" (Overlays > the layer > Depth). It slips between the shot and the person / character in it. Kiru turns on the cut-out for the cuts under the layer with "The shot" behind it, so the cut looks the same - only now the layer goes in between. New "Behind it: The shot" option in Cut-out & silhouette.
- Depth (Timeline): "Put it behind the subject" in a text clip's Text section copies the shot under it onto a track above, with its background removed (the CapCut way, in one click).
- Timeline: background removal now also previews on pictures (it was export-only on photos).
- Text, in Beat Sync layers and Timeline text alike:
  - Fill: gradient (two or three colours, any angle) and textures (halftone, stripes, grain, brush) inside the letters.
  - More outlines: a 2nd and 3rd outline stacked outside the first (comic / sticker look).
  - 3D extrude: the letters get depth in any direction, with a side colour and shading.
  - Curve (text on an arc, rainbow or smile) and letter jitter (each letter tilts, hops and sizes on its own; shuffle).
  - Bubble & burst behind the words: box, pill, slant, banner, burst, speech bubble and shout, with fill, outline and a hard comic shadow.
- New text animations: Letter Pop, Word Pop (lyrics), Letters Rise and Letter Slam - every letter or word moves on its own, with overshoot.
- Preview and export match (the text is still drawn once and exported as pictures).

## Local build: Motion feel

- New Motion feel picker wherever keyframed moves are tuned (Timeline Effect Controls, and the keyframes of a Beat Sync cut): Linear, Smooth, Glide, Snappy, Whip, Overshoot, Elastic, Bounce and Flow. Each tile plays its feel as a moving dot, with the spacing dots showing where it is fast or slow - no graphs.
- Pick which part is slow (start, end or both) and an amount (sharpness of a Whip, size of an Overshoot, wobble of Elastic, the slow-down of Flow). Apply it to every move of the clip or only the move under the playhead. Right-click a keyframe for a shortcut.
- Flow is the velocity-edit curve: fast, slow in the middle, fast again.
- Beat Sync cut keyframes now follow the chosen feel too (they were always linear before).
- Animations library: new easings Whip, Overshoot and Elastic, and a new loop, Alive (never quite still) - a tiny drift so a layer never sits dead still.
- Preview and export use the same curves.

## Local build: Fonts

- Every font menu (Beat Sync text layers, Timeline text, Image Editor) now lists the fonts installed on this PC, grouped under "On this PC".
- New Font library (the Aa… button next to each font menu): browse and search your PC fonts and Kiru's fonts with a live preview in your own words, and get free Google Fonts by category with one click. A downloaded font goes into Kiru's fonts folder and works offline from then on.
- Picked fonts export exactly as they look in the preview.

## Local build: Tweenslop + Cut-out & Silhouette Animator

- Tweenslop (works on anything with an Animation box: cuts, overlays, cards, cut-outs, text and picture layers, Timeline clips):
  - Squash hits: Squash, Stretch, Hop, Lean or Punch on every hit, with Strength and Bounciness (0 = one firm hit, 100 = a long wobbly rebound). Put them on every beat / every 2nd beat in one click, or press play and tap B where you want them (like Tap to Sync).
  - New loops "To the beat": Beat bounce, Beat lean, Beat hop.
  - Pivot: Centre or Bottom (squashes, scales and turns about its bottom edge, so a character's feet stay on the floor).
- The Timeline gets the full Animations library on clips and text (Animations library box above the keyframe moves).
- Cut-out & silhouette (Beat Sync, Clips > Cut-out & silhouette): the subject is cut out automatically and gets its own layer, which the cut's Animation moves.
  - Show it as a cut-out or a flat silhouette (any colour), with a soft glow (size and colour).
  - Behind it: the same shot blurred or dimmed, black, or a colour.
  - Reveal: on the 1st-4th beat of the cut the real shot comes back, with a flash.
  - Looks: Tweenslop bounce, Silhouette rise + reveal, Glow silhouette, Lean to the beat.

## Local build: Animations library

- Every Animation box (cuts, overlays, cards, text and picture layers, Timeline clips and text) has a bigger library, grouped in its menus:
  - In: Basic (Fade, Slides, Scale up / down, Rotate, Rise, Zoom in), Bouncy (Pop, Elastic, Drop and bounce, Swing in), Squash & stretch (Stretch and squash up / down, Jelly land), Turns (Flip, Spin, Twist, Shake in).
  - Out: the same families (Pop, Fall away, Squash and launch, Flip out, Spin out, Twist out, Shake out...).
  - Loop: Gentle (Float, Drift, Pulse, Sway), Bouncy (Hop, Bounce with a squash on landing, Jelly, Heartbeat, Beat pump), Moves (Pendulum, Wobble, Spin, Shake, Jitter).
- Squash & stretch: the element's width and height move apart (it stretches while it travels and squashes when it lands), in the preview and the export. Timeline text keeps its shape (only clips squash).
- Combos: one click sets an In, a Loop and an Out that go together (Pop & float, Drop & jelly, Stretch slam, Flip & sway, Spin pop, Rise & breathe, Elastic & bounce, Swing & pendulum).
- Moves with their own curve (Pop, Drop, Elastic...) hide the Easing choice.
- Fixed: a card with an Animation also moved the picture inside it; a fading card let its border show through the picture in the preview.

## Local build: 3D Layers

- The cards live in real 3D now (Clips > Card & frame > 3D), seen in perspective:
  - Arrange: Row, Fan (like a hand of cards), Stack (piled up), Carousel (on a curved wall).
  - Turn and Tip: turn the cards round or tip them back in 3D.
  - Camera: Still, Drift (a slow sway in), Swing across, Push in, Card by card (it moves to each card in turn).
  - Cards arrive: all at once, one per beat dropping in, or one per beat flipping in.
- The cut's Animation (in, out, loops) and the tilt work on top. Shadows follow the cards in 3D.
- The preview draws the cards with the graphics card (no seams); the export uses the exact same corners, frame by frame.

## Local build: Cards & Frames

- Beat Sync: any cut can be shown as a card (Clips > Card & frame). Its picture floats on a card over a background made from the same picture.
  - Looks, one click: Photo card, Polaroid, Rounded shadow, Black border, Thin frame, Circle, Heart, Clean.
  - Shape (Card, Polaroid, Circle, Heart), aspect (the picture's own, 1:1, 4:5, 9:16, 16:9), size, tilt, corners.
  - Border (width and colour), shadow or glow (amount, softness, distance, direction, colour).
  - Background: blurred or dimmed copy of the picture, black, or a colour.
  - Up to 3 cards (Cards: 1 / 2 / 3 in the card box), each holding its own clip, side by side with a gap you set.
  - Drag the card in the preview to move it (it snaps to the centre; Shift moves freely).
  - The cut's Animation moves the card: in, out and the loops (Float, Shake, Jitter...).
  - Copy this card to every cut.

## Local build: Transitions library

- 18 new transitions in Beat Sync and the Timeline (also on Adjustment Layers), on four new shelves:
  - Wipes & reveals: Pinwheel, Blinds, Diagonal slices, Mosaic dissolve, Torn wipe, Ink blot.
  - Moves: Split open (the old shot splits, top half up and bottom half down), Card zoom (the next shot arrives as a small white-edged card and grows to fill the frame).
  - Flashes & glitches: Colour flash (pick the colour for the whole edit, or give a cut its own; in the Timeline it is in the transition's settings), Negative flash, Halftone flash, Bloom fade (through a white glow with rays), RGB split, Liquid glitch.
  - Breaks & twists: Glass shatter (a white flash, then the old shot breaks into shards that fly out), Twirl (a whirlpool twist), 3D Swing (the frame swings over around its middle line), Zoom through (the camera flies into a window in the old shot that holds the next one).
- They follow the transition speed (Fast / Normal / Slow), and the preview shows exactly what exports.

## Local build: fixes after testing

- The installer now carries the background-removal models (the sharp picture / any-subject model and the video model), so cutting something out works straight away instead of sitting on a first-use download. The build fetches them once into ai_model/ and ai_models/ and keeps them for later builds.
- Beat Sync: loading a song says "Finding the beats" (the range is one section now); the guide and tooltips no longer talk about finding sections.
- Velocity is its own step, between Clips and Pulse: speed to the beat (whole edit or the selected cut), Hold V and the slow-motion quality. Click a cut on the strip to give it its own.
- Overlays on a cut: Remove background now has the same edge controls as a cut (Find: Auto / People / Any subject, Feather, Expand, Threshold, Edge clean), and the Animation box is open on every overlay.
- New Loop animations in every Animation box (overlays, cuts, text and picture layers, Timeline clips): Float, Drift, Hop, Pulse, Beat pump, Sway, Pendulum, Spin, Shake, Jitter, with Amount and Speed. They stack with Animate in / out.
- Beat Sync panel spacing: a wider side panel, transition buttons on one line each, padded cut lists, shorter layout labels.

## Local build: Effects Library and Looks

- 38 new effects in the Effects tab, on new shelves. They go on any clip, picture or Adjustment Layer (an Adjustment Layer applies them to everything under it), and all of them also work on Beat Sync cuts.
  - Glitch: Slice Shift, Pixel Stretch (sideways or down), Pixel Drip, Wave Smear, Block Glitch (negative / white / bleach), Glitch Squares, RGB Smear.
  - Flicker & Light: Flicker, Strobe, Invert Flash, Exposure Pump, Light Streak, Light Rays (spinning, or beams from the top), Glow Edges.
  - Texture: Scanlines (with Roll), Halftone (black & white or colour), Film Grain, Dust & Scratches.
  - Lens: Swirl, Bulge / Pinch, Kaleidoscope (4-way or top half), Mirror Tile, Depixelate, Defocus (with Pulse), Directional Blur.
  - Looks: Duotone (pick both colours), Keep One Colour, High-key B&W, Noir, Cold Fade, Blue Mono (reds kept), Warm Film, Teal & Orange, Bleach Bypass, Neon Split, Pastel Dream, Night, Threshold.
- Glitch-type effects fire on some frames (Frequency); the pattern is fixed per effect, so the preview and the export glitch on exactly the same frames.
- Effects with a style or a colour show buttons and colour pickers in Effect Controls and in Beat Sync.
- Beat Sync: the cut panel's Looks became the Effects library, on the same shelves (Glitch, Flicker & Light, Texture, Lens, Looks, Picture). Stack any of them on a cut; "Copy these effects to every cut" puts the same stack on the whole edit (each cut glitches on its own frames). Timed effects keep the cut's own clock, also when a long edit is rendered in parts.
- Fixed: effects on a Beat Sync overlay layer could stop an export.

## Local build: Timeline tracking

- Motion tracking in the Timeline (Effect Controls > Tracking). Add a tracker to a video clip, drag its square onto a hand, face or sign in the monitor (a corner resizes it), and press Track ▶ (or ◀ Track back). The playhead rides along while it tracks; it follows position, size and turn, accurate to a fraction of a pixel. Smoothing calms jitter; if it slips, fix the square on that frame and track again from there.
- Follow a tracker: any layer above (text, a picture, another clip) picks a tracker by name and moves with it, with Scale and Rotation as options. It follows from where it sits; its own position, keyframes and animations still work on top. The preview and the export move the same way.
- A clip can carry as many trackers as you like; rename them to tell them apart. Trimming, moving or retiming the tracked clip keeps the tracking.

## Local build: Step 3

- Velocity (Beat Sync, Clips > Speed): the footage races between beats and slams into slow motion on the hit. Styles Slam, Hit stop, Rush in, Wave; Strength; every beat / 2nd / 4th; whole edit or one cut. Each cut keeps using the same amount of footage.
- Hold V while it plays: slow motion where you hold it, easing in and back out (Hold speed sets how slow).
- Optical-flow slow motion in the export (Smooth slow-motion: Optical flow, the new default; Frame blending stays as an option). Timeline clips too (Time Remapping > Optical-flow slow motion).
- Timeline: Velocity to the beat writes a clip's speed graph from the beat markers under it.
- The preview now plays the optical-flow slow motion too (Beat Sync and Timeline): slowed cuts and clips are made smooth in the background in a few seconds, and the stage shows "making smooth slow-mo…" until they're ready. What you see is what exports.

## Local build: Step 2

- Transitions rebuilt on the Zoom Punch Sync engine. Zoom in, Zoom out, the four Slides, Spin and the new Vignette now cut hard on the beat: the outgoing shot accelerates into the move, the incoming one comes out of it, every frame is motion-blurred from sub-frame positions, and mirrored edges replace black. Each has a Punch version (+ Punch toggle).
- Circle, Star and Diamond take + Punch (a snap open, the new shot lands) and + Zoom (pushes through the shape), in any combination.
- New effect: Sharpen (Timeline effects and Beat Sync looks). Chromatic Aberration was already there.
- Removed: the Template Lab (reference-edit analysis, template library, Transition Matcher, custom transitions).
- Renders with many camera moves are split into smaller parts so memory stays low.
- Timeline: the same transitions as Beat Sync (camera moves with + Punch, Zoom Punch, Zoom Punch Sync, Circle / Star / Diamond with + Punch / + Zoom, plus 3D, motion graphics and manga). Drop one on a clip; set its length, Punch and Zoom in Effect Controls.
- Timeline: a camera move dropped on an Adjustment Layer moves everything under it, with the cut at the layer's middle.
- Animate in / out (Timeline clips and text, Beat Sync overlays and text layers): new Punch and Glide easing (the camera moves' curves) and real motion blur, on by default for an animation.
- Motion Blur is now sampled (several positions inside each frame, averaged) instead of a soft smear, in the preview and the export.

## Local build: Step 1 fixes

- Beat Sync: the song is one section; Clear automatic cuts; Tap to Cut cuts can be dragged and deleted like any cut (also when Ripple has no room to push).
- Beat Sync: a moving or keyframed cut moves its whole picture (zoom included), in the preview and the export; dragging a cut whose Position is keyframed sets a keyframe.
- Image Editor: background removal works without Start_Tool.bat (the cut-out model downloads on first use); light checkerboard; Cut to new layer (Ctrl+Shift+J), Ctrl+X, a glow on new pieces.
- Background removal for pictures, GIFs and videos in Beat Sync and the Timeline, with Find: Auto / People / Any subject (anime, objects).
- Send to Timeline can bake the Beat Sync edit into plain clips, one per cut.

## 1.2.3

- Keep video background-removal preview masks synchronized with accelerated, slowed and variable-speed playback.
- Preserve source alpha when applying Kiru's existing background-removal matte during timeline rendering.
- Keep snapshots and Freeze Frames on the shared, source-resolution extraction path, including the existing removal matte.
- Preserve the existing CUDA-first RVM inference and CPU fallback.
- Gate release publication on successful Windows, macOS and Linux build jobs.

## 1.2.1

- Add Posterize Time as a temporal effect independent of clip speed and audio.
- Add transparent PNG frame snapshots using Kiru's existing background-removal matte.
