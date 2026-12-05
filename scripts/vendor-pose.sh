#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
npm pack @mediapipe/tasks-vision@0.10.14 --pack-destination "$tmp"
tar -xzf "$tmp"/mediapipe-tasks-vision-0.10.14.tgz -C "$tmp"
mkdir -p "$tmp/assets/wasm"
cp "$tmp/package/vision_bundle.mjs" "$tmp/assets/"
cp "$tmp/package/wasm/"* "$tmp/assets/wasm/"
curl --fail --location --retry 3 -o "$tmp/assets/pose_landmarker_lite.task" https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task
test -s "$tmp/assets/vision_bundle.mjs"
test -s "$tmp/assets/pose_landmarker_lite.task"
for f in vision_wasm_internal.js vision_wasm_internal.wasm vision_wasm_nosimd_internal.js vision_wasm_nosimd_internal.wasm; do
  test -s "$tmp/assets/wasm/$f"
done
mkdir -p vendor/mediapipe
cp -R "$tmp/assets/." vendor/mediapipe/
echo "Pose runtime packaged in vendor/mediapipe"
