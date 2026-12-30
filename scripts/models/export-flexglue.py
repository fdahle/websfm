# Part of WebSfM, https://github.com/fdahle/websfm
# Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

"""Export FlexGlue's sparse matcher to ONNX for websfm (Match Features ▸ Matcher ▸ FlexGlue).

FlexGlue (cvg/FlexGlue, MIT) matches two photos through dense features that a frozen
DINOv3 backbone computes once per photo. The per-photo descriptor is cvg's own release
file (flexglue_descriptor.onnx), which the user saves: it holds Meta's DINOv3 weights,
which websfm does not distribute (core/models/registry.js). This script exports only the
matcher, whose weights are MIT, at the two depths the dialog offers:

  flexglue_matcher_l9_v1.onnx   all 9 transformer layers (Full)
  flexglue_matcher_l5_v1.onnx   the first 5, read out by the head trained for 5 (Fast)

Both have the I/O of cvg's onnx/export.py (core/features/flexglue.js):
  features0, features1  [1, 256, 64, 64] float32, from the descriptor
  kpts0, kpts1          [1, N, 2] float32, pixels, the image's top-left corner at 0
  image_size0/1         [1, 2] float32, (w, h) of the photo
  filter_threshold, max_distance_px, min_covisibility  scalar float32
  -> matches0 [1, N0] int64 (index into kpts1 or -1), mscores0 [1, N0], covisibility_score [1]

They differ from cvg's matcher in one place: the 1.5-entmax readout takes its threshold
from the top 64 cells of each keypoint's row instead of the top 512. The threshold is
exact while at most 64 cells carry weight, which holds for the trained heads: on ETH3D
courtyard and office the matches were identical at 9 and 5 layers, and the readout was
~40 ms a pair faster on WebGPU (the sorted top-512 is the slowest op outside the layers).

Usage (an env with CPU torch >= 2.4, onnx, onnxscript; FlexGlue's own requirements):

  git clone https://github.com/cvg/FlexGlue <checkout>   # tested at 99920296
  python scripts/models/export-flexglue.py --flexglue <checkout> \\
      --weights <flexglue.pth from the v0.1 release> --out public/models

The weights file is cvg's release asset; the script reads only its matcher entries
(FlexGlue(describe=False)), never the DINOv3 backbone stored beside them.
"""

import argparse
import hashlib
import sys
import time
from pathlib import Path

DEPTHS = {9: 'flexglue_matcher_l9_v1.onnx', 5: 'flexglue_matcher_l5_v1.onnx'}
READOUT_TOP_K = 64


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--flexglue', required=True, type=Path, help='a clone of cvg/FlexGlue')
    ap.add_argument('--weights', required=True, help='flexglue.pth (v0.1 release asset)')
    ap.add_argument('--out', required=True, type=Path)
    ap.add_argument('--depths', default='9,5', help='comma-separated layer counts')
    args = ap.parse_args()

    sys.path.insert(0, str(args.flexglue))
    sys.path.insert(0, str(args.flexglue / 'onnx'))
    import export as ex  # cvg's onnx/export.py
    from flexglue import FlexGlue
    from flexglue.utils import ops

    readout = ops.entmax15_window_readout

    def readout_top_k(logits, grid, hw, radius: int = 1, k: int = READOUT_TOP_K):
        return readout(logits, grid, hw, radius, min(k, READOUT_TOP_K))

    # MatchHead calls ops.entmax15_window_readout(logits, grid, hw), so the module
    # attribute is what the traced graph uses.
    ops.entmax15_window_readout = readout_top_k

    args.out.mkdir(parents=True, exist_ok=True)
    for n in (int(d) for d in args.depths.split(',')):
        name = DEPTHS.get(n, f'flexglue_matcher_l{n}.onnx')
        matcher = FlexGlue(weights=args.weights, describe=False, mp=None, n_layers=n).eval()
        path, t = args.out / name, time.time()
        ex.export_matcher(matcher, path, (512, 512), 18, fp16=False, fused=True)
        print(f'{path}: {n} layers, {path.stat().st_size:,} bytes, sha256 {sha256(path)}, {time.time() - t:.0f} s')


if __name__ == '__main__':
    main()
