# Kiru release notes

## 1.2.3

- Keep video background-removal preview masks synchronized with accelerated, slowed and variable-speed playback.
- Preserve source alpha when applying Kiru's existing background-removal matte during timeline rendering.
- Keep snapshots and Freeze Frames on the shared, source-resolution extraction path, including the existing removal matte.
- Preserve the existing CUDA-first RVM inference and CPU fallback.
- Gate release publication on successful Windows, macOS and Linux build jobs.

## 1.2.1

- Add Posterize Time as a temporal effect independent of clip speed and audio.
- Add transparent PNG frame snapshots using Kiru's existing background-removal matte.
