"""Render the burn reel: frames (4 processes) → H.264, synthesized audio → loudness-normalised AAC, muxed.

  python3 -I src/render.py [output.mp4]
"""
import json
import os
import subprocess
import sys
import time
from multiprocessing import Pool

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from engine import FPS, FW, FH, ROOT  # noqa: E402
import timeline  # noqa: E402
import audio  # noqa: E402

OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "..", "reels-output", "medart-reel-02-brulure.mp4"))
CACHE = os.path.join(ROOT, "cache")
FRAMES = int(round(timeline.DURATION * FPS))


def frame(i):
    return timeline.render_frame(i / FPS).tobytes()


def main():
    os.makedirs(CACHE, exist_ok=True)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    video = os.path.join(CACHE, "video.mp4")
    wav = os.path.join(CACHE, "audio.wav")
    t0 = time.time()
    enc = subprocess.Popen([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{FW}x{FH}", "-r", str(FPS), "-i", "-",
        "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
        "-c:v", "libx264", "-preset", "slow", "-crf", "15", "-tune", "animation", "-profile:v", "high", "-level:v", "4.2",
        "-g", str(FPS * 2), "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv",
        video], stdin=subprocess.PIPE)
    with Pool(4) as pool:
        for i, buf in enumerate(pool.imap(frame, range(FRAMES), chunksize=4)):
            enc.stdin.write(buf)
            if i % 60 == 0:
                print(f"frame {i}/{FRAMES}  {time.time() - t0:.0f}s", flush=True)
    enc.stdin.close()
    if enc.wait() != 0:
        sys.exit("video encoding failed")
    audio.build(wav, timeline.DURATION)
    # two-pass loudness normalisation to -14 LUFS, true peak -1.5 dBTP
    m = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", wav, "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
                       capture_output=True, text=True).stderr
    L = json.loads(m[m.rindex("{"):m.rindex("}") + 1])
    norm = (f"loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={L['input_i']}:measured_TP={L['input_tp']}:"
            f"measured_LRA={L['input_lra']}:measured_thresh={L['input_thresh']}:offset={L['target_offset']}:linear=true,aresample=48000")
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", video, "-i", wav, "-map", "0:v", "-map", "1:a",
                    "-c:v", "copy", "-af", norm, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
                    "-shortest", "-movflags", "+faststart", OUT], check=True)
    print(f"done in {time.time() - t0:.0f}s → {OUT}")


if __name__ == "__main__":
    main()
