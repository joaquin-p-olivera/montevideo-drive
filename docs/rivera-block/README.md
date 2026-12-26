# Rivera and Solano

This comparison covers one playable Showcase block. Use the same graphics settings and append `&block=0` to see the control. Other profiles keep the district meshes. The shell around the deep room is El Ceibo. Only the café dressing was reviewed in the street. The optional `interior=market`, `interior=bakery` and `interior=pharmacy` queries test the furnishing kits behind the same sign.

## Reproduce

Run the following from `web/` with the project's browser test environment, Chromium, Pillow and FFmpeg with H.264 and drawtext. Use an empty output directory. The capture script opens a fresh WebGPU session per pass to bound memory on software adapters.

```sh
npm run build
export PYTHONPATH="$PWD/tools:$PWD/tools/babylon"
python tools/babylon/block_capture.py /tmp/rivera before
python tools/babylon/block_capture.py /tmp/rivera after
python tools/babylon/block_pairs.py /tmp/rivera /tmp/rivera-review --elevations
```

Use `--pass route`, `--pass elevations` or `--pass wet` on the capture command for one pass. The route renders 40 GT frames and 36 walking frames at 1280 × 720. The camera moves at eye level along the pavement in a scripted 5.4 m walk. The GT steers right between ticks 104 and 188. Each clip samples 12 frames per simulated second. The comparison plays the original pass, updated pass and split in sequence. The GIF only previews the split. The stills are native 1920 × 1080 JPEGs.

## What the counters mean

The route and nine dry views hold the pedestrian build at #375. The control used 22bc8d3 and the candidate used 35825b8. Both include the same capture hooks. The wet shot and the extended views of the brick elevation and ticks 305 and 460 use 3d6d17f with both block settings after the #456 integration and texture cleanup. A device loss during the original night-to-wet transition invalidated the last shot. Both wet images were taken again with a fresh device. The long continuous weather transition still needs a hardware check.

Each entry in [frames.json](frames.json) records the two source JPEG digests, the camera, lighting, submitted indices and texture object counts. Clip digests describe the input frames before compression. The earlier captures predate the texture cleanup. Use the wet and extended shots for current texture object counts. They do not measure GPU memory.

The fitted set contains 19 placements. Its 42,786 resident triangles count each source mesh once across all three tiers. Active triangles count the selected instances. Batches count enabled mesh primitives before frustum culling and additional passes. These counters exclude the separate shop. Three old district batches are replaced. The comparison checks loaded sector counts and distant coverage separately from those batch counts.

## Hardware validation

Open `play.html?test=1&route=rivera&benchmark=1080&minutes=15&renderer=webgpu&quality=ultra&rivera=showcase&temporal=1&vehicle=gt&hour=16&weather=clear&exposure=fixed`. Select **Medir recorrido** and keep the page visible. Download the JSON at the end. Repeat with `&block=0` under comparable thermal conditions.

Check `meetsTarget`, per-minute FPS and p95 frame times. The existing endurance target requires at least 29.5 FPS and at most 35 ms p95 both overall and for each minute. The integrated run also verifies that the block and selected room loaded. The software captures establish visual behavior only.
