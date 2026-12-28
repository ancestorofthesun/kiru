# Kiru release notes

## 1.4.2

- Two new languages, fully translated: 中文 and 한국어. Pick one in the installer or in Settings.
- Fixed: some YouTube downloads ended with "Conversion failed". Kiru now joins the picture and the sound itself when that happens, and tries a simpler version if a piece is really missing.
- Fixed: the maximized window covered the Windows taskbar.

## 1.4.1

- Kiru rests when nothing on the screen changes. Templates, Beat Sync, the Timeline, Image, Puppet and Animation used to redraw all the time, which made fans loud and drained laptop batteries.
- Linux: when the FFmpeg inside Kiru cannot run on a system, Kiru uses the one installed there.
- Linux: downloads, links and "Open folder" use the system's own libraries, so they also work outside Ubuntu.
- Tidier code.

## 1.4.0

### Templates

- Fifty finished edits with empty spots, in Beat Sync. Pick one, put your clips in, change the words, export.
- Every spot takes a video, a picture or a GIF. Spots with the same number show the same clip; change it everywhere or only in one place.
- Add the song the template was made to and Kiru finds the right part, also when yours is faster, slower or the full version. Or pick free music that anyone may use; it starts where its beats fit the cuts best.
- Your clips are silent until you say so, per clip or all at once.
- Replace the pictures that come with a template, or look for the exact ones on the web.
- A video or GIF can stand still on the frame you choose, and you can pick the person to cut out yourself.
- Every spot tells you how long a clip it needs. A shorter one plays again, a longer one lets you drag to the part you want.
- Turn, resize, move and brighten a clip, or change the font, colour and style of a text, without leaving the template. One click takes it back.
- Save your own edit as a template, from the Timeline or from a template you changed.
- Open any template in the Timeline to change every layer.

### Watermarks

- In Beat Sync and in the Timeline: 26 looks with your name on your own clip. See-through ones that take their colour from the video behind them, glows, neon, chrome, gold, glass, and one that covers the whole frame.
- Each one can stand still, shine, breathe, wave, type itself out, flicker, go from corner to corner or float.

### A new look

- The whole app was redrawn: calmer, with more room for the picture, one set of icons, and a hint on everything you point at.
- Themes, and colours for red-green and blue-yellow colour blindness.
- The guide is shorter and shows you the real button for every step.

### Timeline

- Shapes, masks, groups that move together, tilt in depth, lens bend, glass, tears, colour split and light streaks, all with keyframes.
- Motion blur that follows the movement, movement that flows through its keyframes, page curl, melting edges, an old TV screen, fewer shades, 3D depth and glitches in one band.
- Texts can be only an outline, bend, blur, and sit in front of or behind the cut-out of a clip.
- Eleven ready-made moves from the templates, one click each. They are normal keyframes, so you can change them afterwards.
- The export draws exactly what you see in the preview.

### Downloads

- A sixth tool: paste a link and get the video, only the sound, or the pictures. YouTube, TikTok, Instagram, X, Reddit, Pinterest and hundreds of other sites.
- Whole playlists, channels and profiles, each in a folder of its own. Run one again and it only fetches what is new.
- Choose the quality (up to 4K), MP4, MKV, WebM or MOV, MP3, M4A, WAV, FLAC or Opus, only the newest ones, or one part of a video.
- Everything you download can go straight to Beat Sync or the Timeline.

### Find clips

- Search anime clips, character pictures and YouTube scene packs from inside Beat Sync and the Timeline. Rest the pointer on a clip to play it, click it to watch it large, and add it with one click.
- **Find pictures** in the Image Editor, Puppet and Animation: character art with a tag system (combine tags, leave tags out, see what the results have in common), by shape and size, and a library of free sprites and game art.
- Browse by anime (with the year it came out), by animator, or by what is popular this week, this month or this year.

### Clips

- Rotate a clip in a cut, also each clip of a Duo, Triptych or Split on its own.
- Position, zoom and rotation of a cut are now in one place, Effect Controls. There were two sets that behaved differently.
- Fixed: a pane that was both mirrored and moved showed another part of the video in the export than in the preview.
- Fixed: colours could shift a little in the export for clips that were moved, turned or on a card, for SD clips and for photos.
- Fixed: the Recent projects box stayed open over the panel after you loaded a song.
- Longer words in other languages no longer get cut off in the left rail and the Image tools.

## 1.3.3

Cleaner exports.

- Fixed: with several texts on screen, a text could blink off for a few frames in the export. The same could happen to Sparkle Burst.
- GIFs no longer look grainy, also with 4K crisp on, and their edges are smooth instead of stepped. See-through GIFs lose the thin light outline.
- Texts in Beat Sync are exported at twice the resolution and scaled down, like in the Timeline: finer edges, steadier when they move.
- Tilted and turning overlays have smooth borders.
- Slam, Rise and the other letter animations no longer cut letters off at the top, and no longer leave a faint bar under a text.

## 1.3.2

- Fixed: an export with overlays or cut-outs that had their background removed could stop part of the way and never finish.
- Exports need far less memory. Kiru now always comes with FFmpeg 6.1.1; 1.3.1 came with a newer one that needed two to three times as much.
- The Look (4K crisp and the others) is drawn by the graphics card in the preview, so it no longer slows playback down.
- A piece of an export that gets stuck is noticed and redone sooner.

## 1.3.1

Fewer walls, a cut-out you can correct, and a long list of fixes.

### Background removal

- Kiru now finds the subject once per shot and follows it through the clip, so arms and legs stay on instead of coming and going.
- **Fix the cut-out**: step to any frame and click a part to keep it or remove it, or paint it back with a brush. Kiru follows your correction through the rest of the clip. Works in Beat Sync, on overlays and in the Timeline.
- Fixed: "waiting... 0%" that never ended when you changed what to look for while it was working. Switching it off now stops the work.
- Fixed: in a project you opened again, the cut-outs in Beat Sync did not start by themselves, and the export refused with "isn't ready yet".

### Cards

- **Free cards**: up to 10 cards on one cut, each with its own video, place, size, tilt, frame, shadow, moment and length. Drag them in the preview, or place them as a row, grid, fan, pile or scatter. No longer tied to the split-screen layouts.

### Velocity

- One button turns all of it off again. Every slow-down shows on its cut and can be removed there.
- Slowed clips play smoothly in the preview, and the preview shows the same frames as the export.
- Choose how slow parts are made: real frames only (cleanest for anime), new frames in between, or mixed.
- Fixed: exporting while the smooth frames were still being made could damage them, and that cut then stayed broken.

### Beat Sync

- Pick several cuts with Ctrl or Shift + click, then paste a look onto all of them, make them like the one you are editing, or clear their videos.
- Zoom a cut out as well as in (20% to 300%).
- The preview keeps its picture while you scrub, instead of flashing "loading".
- Text has letter spacing, weight and line spacing.
- Fixed: Tap to Sync and Tap to Cut could freeze the preview.
- Tap to Beat effects keep playing past the cut until you stop.

### Timeline

- Up to 40 video and 12 audio tracks, and the rows scroll instead of being squeezed.
- Fixed: a timeline with more than 400 clips lost the rest in the export.
- Text has letter spacing and weight.
- Long timelines are far lighter: only the clips near the playhead are loaded, and the next ones wait on their first frame, so cuts play through more smoothly.

### Everywhere

- Fixed: exports with many effects could fail on laptops and PCs with little memory. Kiru measures what is free, works in smaller pieces, and tries again in smaller ones when it has to. An export that stops moving is restarted instead of hanging.
- The preview quality is picked better on laptops, and steps down by itself if it stutters.
- Fixed: Duplicate Tab showed a black tab.
- Fixed: the bold and other weights of a font installed on your PC were drawn from its regular style.
- Photos are ready about three times faster, and several at once.
- The program is now split into readable parts: `engine/` (what runs on your PC) and `web/` (the page you see).

## 1.3.0

Two new tools, Puppet and Animation, a new Slam effect, and a sweep through the whole app.

### Animation (new tab)

- Make whole animations and music videos from your own pictures. Everything runs on the beat: characters bounce, flowers pulse, the ground rolls by under a walking character.
- A film is a row of scenes, each some beats long, with its own background, camera move and transition (cut, circle, wipe, slide, flash).
- Layers: everything in a scene has its own row, the front one on top. Drag to reorder, lock, hide, rename or copy. Each row has a bar for when it is on screen and diamonds for the points it travels to.
- New things land where they belong: skies, houses and ground behind the characters, letters in front. A full picture becomes the background by itself, and "Mirror every second one" makes any picture roll by without a seam.
- Put in pictures, a character from Puppet, text, or one of 30 drawn props (road, hills, fence, flowers, moon, lamps...). Repeat a thing in a row, or as things coming towards you down a road.
- **Sprites**, like in an old game: drop in a sprite sheet (even or uneven, with or without a colour behind it), a moving GIF or a set of frames, and Kiru cuts it into frames. Group them into actions such as idle, run, jump and hit, and switch between them along the scene. Each action runs in frames a second or to the beat, can play once and hold, and a sprite can turn around.
- Crisp pixels: pixel art stays sharp however big you make it.
- Ten moves on the beat (bop, hop, sway, step, pulse, float, spin, shake, flip, blink) that can be stacked, every half beat up to once a bar. Points let a thing travel from place to place.
- Wide, vertical or square. Save it as a video with the song, or send it to Beat Sync or the Timeline.

### Loudness

- A song you load no longer blasts at full volume before the volume slider is reached, and loud and quiet songs play at about the same level. This is for listening only; the export keeps the song as it is.

### Fixed in the sweep

- The section list in Beat Sync was empty in every language except English.
- Words drawn inside the timeline and previews, section names, tooltips and hints in text boxes stayed in English in the other languages.
- The left bar ran out of a small window, the Timeline's Export button and the song's name could be cut off.
- Puppet: drawings with pale colours on white paper are no longer hollowed out by Remove background, and an arm in front of the body leaves no hole behind it. Cutting out a leg no longer paints a block of colour or black where it stood.
- The background-removal model is let go of when you leave Puppet or Animation (about 2 GB of memory).
- Saving a puppet, a background or a film no longer crawls on a busy PC (each frame could wait seconds for its turn).
- Save Project now keeps your puppet and your animation too.

### Puppet: poses

- **Poses**: animate a cut-up picture your own way. Drag the parts into a pose, press + Pose, drag them to the next one, and Kiru makes the movement in between. Pull a hand or a foot and the elbow or knee follows.
- Every pose has its own time, hold and feel (Flow, Soft, Snappy, Bouncy, Jump), and its own front and back order, hidden parts and second drawings. Loop, there and back, or stop at the end.
- Feet stay on the ground while the hips move. A faint ghost shows the pose before.
- New Groove preset: one smooth swing that never stops.
- Cut: round joints at elbows and knees, clean shoulders and hips, eyes and mouths come out of a face whole, and no rim of the old background.
- Puppet clips are saved at 60 frames a second. The old Animate mode is now called Keyframes.

### Slam, and exports that don't give up

- Slam, a new thump: a hard zoom, a tilt, a jolt, a colour split and a zoom blur in one hit; heavy beats flash too. In Beat Sync it is the fourth thump style (Pulse, a single thump, or Tap to Beat). In the Timeline, "Slam on markers" puts it on every marker as one Adjustment Layer and one flash layer, so it can be trimmed, faded or deleted.
- Fixed: a dense Timeline (about 15 layers or more, film grain or a keyframed Adjustment Layer over the whole edit) could run out of memory and fail with "FFmpeg failed". Exports are now cut into small pieces wherever there is a lot going on, also under effects and moving Adjustment Layers.
- Pictures and text are prepared once instead of again for every frame, and motion blur uses one warp instead of twelve: less memory and less waiting, above all for edits made of pictures.
- Fixed: effects that belong to a few frames only were on for the whole clip.
- Fixed: the outline on a cut-out clip looked right in the preview but was exported as a rectangle round the frame.
- Fixed: text in one of the PC's own fonts could be drawn, and exported, in a stand-in font until something was changed. Texts redraw when their font arrives and an export waits for it.
- Puppet > Cut: dark clothes and soft shading no longer tear. When a limb and the body share their colours the loop you draw decides, the joint of an arm that hangs along the body is its shoulder (not its elbow), and no loose dots are left behind.
- Fixed: Mosaic looked noisy in the Timeline preview (one pixel per block) while the export averaged each block. Both average now.
- Layout: the help line under the timeline is readable in every step (it was cut off after a few words), the play bar no longer squashes or wraps, the cut list has its columns back, thin Timeline tracks have readable labels, the Image Editor's tool line wraps instead of running out of view.

### Puppet (new tab)

- New fourth tab, Puppet: cut-out characters that bounce to the beat, the Flash-tween music-video style. A character is a stack of parts (head, ears, eyes, mouth, body, arms, legs); every part hangs on another one and turns, moves and squashes round its own joint.
- Parts come from PNGs (layers exported from one canvas keep their places), from the Image Editor's layers, or the built-in sample character. Roles are guessed from the names; Auto-attach links them (head and arms to the body, eyes, mouth and ears to the head; legs stay on the ground). Drag a part onto another in the list to attach it; Joint (P) sets the point it turns round.
- Bounce: eight presets (Head bob, Sway, Leg kick, Laugh, Flail, Ride, Shock, Dance) with Bounciness, Follow-through (each part lags the one it hangs on, ears and hair the most), Swing and Squash, every half beat / beat / 2 beats / bar, at the song's tempo, a typed one or tapped.
- Face: eyes blink once a loop, the mouth opens on the hits; a second drawing (closed eye, open mouth) is swapped in instead of squashing.
- Animate: turn (R) or move a part at the playhead and a keyframe is made there (Smooth, Pop or Hold to the next one; the wheel squashes / grows); the bounce plays on top. The loop strip shows the keyframes.
- The loop becomes a clip (see-through .mov or on a colour, with an optional circle / cloud / burst that pops on the beat) in Beat Sync's bin, the Timeline's Project panel, or saved as a file. Undo / Redo in the top bar, and the puppet is kept between sessions.
- One whole drawing works too: Remove background, then Cut (C) — draw a loop round an arm, a leg, the head. The limb is lifted along the drawing's own shapes and outline, the body behind it is filled in with its flat colours, the joint is found where the loop crossed it, and the limb keeps a round end so no seam shows when it swings.
- Motion: each move snaps out on the beat and drifts smoothly back (no more shaking); Flail and Ride swing continuously instead of popping.
- Pick several parts: Ctrl+click (or Shift+click in the list), Ctrl+A for all, Esc to let go. Dragging moves or turns them all together, each round its own joint, as one undo step.
- Smoothness (0–100) for every preset: from snappy hits on the beat to one long smooth swing from beat to beat.
- Cutting a whole drawing: Remove background now leaves a clean edge (no halo of the old background); legs go under the body with a hidden top so a skirt or coat never shows a gap; long arms and legs get a smaller swing so they don't fly about (Moves, per part); roles (head, arms, legs) are guessed from which way the piece hangs off its joint.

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
