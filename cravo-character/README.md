# Cravo Dadi

Dadi is a stylized Indian grandmother designed for the Cravo web interface. The turnaround guided her proportions, bun and apron ties. The detailed sheet guided the saffron dupatta, embroidered pocket, jewelry and facial features. The Blender source uses the neutral A-pose shown in the previews.

## Files

| File | Use |
| --- | --- |
| [dadi.blend](source/dadi.blend) | Editable skinned meshes, 40-joint armature, packed textile atlas, facial shape keys, actions and preview cameras |
| [dadi.glb](exports/dadi.glb) | Web character with embedded materials, texture, animations and facial controls |
| [dadi-fallback.webp](exports/dadi-fallback.webp) | Transparent 608 × 688 upper-body portrait from the greeting clip |
| [character-manifest.json](exports/character-manifest.json) | Runtime names, clip durations, bounds, camera settings and asset metadata |

The [turnaround](previews/turnaround.png), [facial expressions](previews/facial-expressions.png), [animation poses](previews/animation-previews.png) and [transparent portrait](previews/portrait-transparent.png) are in the previews folder. The two supplied sheets are in the references folder.

## Web integration

- Serve the three files in the exports folder together. Load the GLB with Three.js GLTFLoader or React Three Fiber's Drei loader. The asset uses standard glTF mesh quantization and embedded JPEG. It needs no separate decoder or texture request.
- Keep the model at unit scale. Dadi stands 1.574 m tall, with +Y up, +Z forward and the origin between her feet at floor level. Start with the full-body camera in the manifest for navigation gestures.
- Create the animation mixer on the loaded scene. Play idle by default. Repeat idle, listening and speaking. Play other clips once, then crossfade back to idle. A 0.18–0.25 s blend is a starting point. The point directions are screen-relative when Dadi faces the camera.
- Resolve Dadi_Face and read its morphTargetDictionary. Expression and viseme weights run from 0 to 1. For live speech, write the mouth weights after the mixer update so the sampled speaking clip does not overwrite them. Blend between visemes and ease the previous mouth weight back down as the next one rises.
- The material response depends on scene lighting. The browser check used a hemisphere light and soft directional fill.

| Clip | Playback | Duration |
| --- | --- | ---: |
| idle | Loop | 4.04 s |
| greeting | One shot | 3.12 s |
| listening | Loop | 4.04 s |
| thinking | One shot | 3.54 s |
| speaking | Loop | 4.04 s |
| point_left | One shot | 2.71 s |
| point_right | One shot | 2.71 s |
| approve | One shot | 2.46 s |
| concern | One shot | 3.21 s |
| celebrate | One shot | 2.88 s |
| cooking_guide | One shot | 3.96 s |
| goodbye | One shot | 3.12 s |

Facial shape keys are **blink_left**, **blink_right**, **smile**, **brow_up**, **brow_down**, **jaw_open**, **viseme_AA**, **viseme_EE**, **viseme_OH**, **viseme_OO**, **viseme_MBP** and **viseme_FV**.

## Blender editing

Open the source in Blender 5.2.3 LTS. The file opens on the idle action at frame 1. Each action has an object slot for Dadi_Rig and a shape-key slot for Dadi_Face. Assign the same action to both slots to edit body and face together. The matching muted NLA tracks keep each clip available for export. Enable one matching strip pair and clear the active actions on both data blocks if you prefer to preview through NLA. Keep the preview camera and lighting collection out of the GLB export.

## Verification and limits

- The delivered GLB is **2,148,728 bytes** with 72,204 rendered triangles, seven skinned draw calls and one embedded 1,024 × 1,024 textile atlas. The transparent WebP is **37,736 bytes**.
- Khronos glTF Validator reported zero errors and zero warnings. The delivered GLB also re-imported into Blender with one armature, seven skinned meshes, 12 actions and 12 shape keys.
- Chrome WebGL 2 with Three.js r187 loaded and rendered the asset, sampled all 12 clips, exercised every morph target and checked loop and one-shot endpoints, planted feet, pointing directions and fallback alpha. The browser check used software rendering. Device-specific performance remains unmeasured.
- The face, cloth folds and hair are simplified from the reference artwork. Hair and the dupatta follow the rig with fixed geometry. The cooking guide is a stirring mime. The mouth shapes support approximate lip sync and require timing from the application for actual speech.

The character meshes, textile artwork and animation were made for Cravo from the supplied references. The supplied design sheets and the Cravo marks retain their existing ownership and terms.

