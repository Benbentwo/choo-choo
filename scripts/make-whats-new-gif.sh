#!/usr/bin/env bash
# Turns a screen recording into a What's new GIF (docs/prd/whats-new.md, "Recording a GIF").
#
#   scripts/make-whats-new-gif.sh <recording.mov> <name> [start-seconds] [duration-seconds]
#
# Writes src/renderer/src/assets/whats-new/<name>.gif: 800 px wide (a 2x recording of a 400 pt region
# stays sharp), 12 fps, a palette built from the clip, looping forever. Aim for under 2 MB; if it's bigger,
# trim it (start and duration) or record a smaller region.
set -euo pipefail

if [ $# -lt 2 ]; then
  echo "usage: $0 <recording.mov> <name> [start-seconds] [duration-seconds]" >&2
  exit 2
fi
command -v ffmpeg >/dev/null || { echo "ffmpeg not found (brew install ffmpeg)" >&2; exit 1; }

in=$1
name=${2%.gif}
start=${3:-0}
dur=${4:-}
out="$(cd "$(dirname "$0")/.." && pwd)/src/renderer/src/assets/whats-new/$name.gif"
width=${WIDTH:-800}
fps=${FPS:-12}

trim=(-ss "$start")
[ -n "$dur" ] && trim+=(-t "$dur")

# One pass: scale, build a palette from this clip, then dither with it.
ffmpeg -hide_banner -loglevel error -y "${trim[@]}" -i "$in" \
  -vf "fps=$fps,scale='min($width,iw)':-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" \
  -loop 0 "$out"

size=$(wc -c <"$out" | tr -d ' ')
echo "$out ($((size / 1024)) KB)"
if [ "$size" -gt $((2 * 1024 * 1024)) ]; then
  echo "Over 2 MB: trim it, lower FPS=8, or record a smaller region." >&2
  exit 1
fi
