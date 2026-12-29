#!/bin/bash
# Makes the Mode Tableau's backup voice, lib/voice/backup/{fr,en}.wasm: the
# SVOX Pico speech engine (Apache License 2.0, public/licenses/svox-pico.txt)
# with one voice inside each file. Only needed to build them again: the two
# files are in the repository, and nothing runs this during a deployment.
#
#   scripts/backup-voice/build.sh <pico/lib> <voices> <wasi> <work folder> <out folder>
#
# <pico/lib>  the engine's sources, svox_1.0+git20130326.orig.tar.gz
#             (sha256 337b25e6ccb3764f0df1e176470b883c90e40e98840d4133340fcc89eb3cea0c)
#             with these patches of the Debian package 1.0+git20130326-14.1:
#             git-1-fix-memset-overflow-of-wcep_pI, git-fix, 0010-platform, volume, fix-undefined
# <voices>    the .bin files of the package libttspico-data, same version
# <wasi>      the usr folder of wasi-libc and libclang-rt-18-dev-wasm32
#
# Needs clang and wasm-ld 18. -mcpu=mvp and mem.c keep to the instructions an
# iPad of 2020 knows.
set -euo pipefail
PICO=$1 VOICES=$2 WASI=$3 WORK=$4 OUT=$5
HERE=$(cd "$(dirname "$0")" && pwd)
RUNTIME=$(find "$WASI" -name libclang_rt.builtins-wasm32.a | head -1)
FLAGS=(--target=wasm32-wasi -mcpu=mvp -isystem "$WASI/include/wasm32-wasi" -O2 -ffunction-sections -fdata-sections -fwrapv -fno-strict-aliasing -DNDEBUG -w -I"$PICO" -I"$HERE")
mkdir -p "$WORK" "$OUT"

voice() { # <lang> <text analysis> <sound>
  python3 -I - "$2" "$3" "$WORK/data-$1.c" <<'PY'
import sys
ta, sg, out = sys.argv[1:]
with open(out, "w") as f:
    for name, path in (("ta", ta), ("sg", sg)):
        data = open(path, "rb").read()
        f.write("const int voice_%s_size = %d;\n__attribute__((aligned(16))) const unsigned char voice_%s[] = {" % (name, len(data), name))
        f.write(",".join(map(str, data)))
        f.write("};\n")
PY
  clang "${FLAGS[@]}" -c "$WORK/data-$1.c" -o "$WORK/data-$1.o"
  wasm-ld --no-entry --gc-sections --strip-all -O2 -z stack-size=262144 \
    --export=voice_room --export=voice_free --export=voice_open --export=voice_put --export=voice_get --export=voice_reset \
    -L "$WASI/lib/wasm32-wasi" "$WORK"/pico*.o "$WORK/voice.o" "$WORK/mem.o" "$WORK/data-$1.o" -lc "$RUNTIME" -o "$OUT/$1.wasm"
}

for file in "$PICO"/pico*.c; do
  name=$(basename "$file" .c)
  extra=()
  # The one module that opens files is given the voice in memory.
  if [ "$name" = picopal ]; then extra=(-DMEDART_USE_MEMFILE -include "$HERE/memfile.h"); fi
  clang "${FLAGS[@]}" "${extra[@]}" -c "$file" -o "$WORK/$name.o" &
done
clang "${FLAGS[@]}" -c "$HERE/voice.c" -o "$WORK/voice.o" &
clang "${FLAGS[@]}" -fno-builtin -c "$HERE/mem.c" -o "$WORK/mem.o" &
wait
voice fr "$VOICES/fr-FR_ta.bin" "$VOICES/fr-FR_nk0_sg.bin"
voice en "$VOICES/en-US_ta.bin" "$VOICES/en-US_lh0_sg.bin"
sha256sum "$OUT"/*.wasm
