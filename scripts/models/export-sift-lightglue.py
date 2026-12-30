# Part of WebSfM, https://github.com/fdahle/websfm
# Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

"""Export cvg's SIFT LightGlue to ONNX for websfm's LightGlue runner.

  lightglue_sift_v1.onnx  kpts0 [1,N0,4], kpts1 [1,N1,4] float: x, y normalised as
                          (kpt - [w/2, h/2]) / (max(w, h) / 2), then the keypoint's scale
                          and orientation (upstream's `add_scale_ori`); desc0 [1,N0,128],
                          desc1 RootSIFT (L2-normalised)
                          -> matches0 [M,2] int64, mscores0 [M] float
                             (core/features/lightglue.js)

The network is cvg/LightGlue's own (features='sift', the v0.1_arxiv sift_lightglue
weights, Apache-2.0), re-stated for export exactly as scripts/models/export-aliked.py
does for ALIKED's: all 9 layers, no early stop or point pruning, mutual matches above
0.1, fused attention. Only the positional encoding's input is 4 wide instead of 2.

Upstream trains on OpenCV SIFT at 1,024 px, whose keypoint size is twice the blob
sigma: the app feeds scale = 2 * sigma * 1024 / long side (sigma in full-resolution
pixels), which matched best on our own SIFT. The app stores no orientation and feeds
0; it changes few matches (upstream's posenc sees it as one more coordinate).

Usage (the env of export-aliked.py):

  git clone https://github.com/cvg/LightGlue <checkout>
  python -I scripts/models/export-sift-lightglue.py --lightglue <checkout> --out public/models \\
      --verify <image> [<image> ...]

`--verify` detects OpenCV SIFT on the images (as upstream's SIFT extractor does) and
compares the ONNX graph on ONNX Runtime CPU with upstream PyTorch on each neighbouring
pair.
"""

import argparse
import importlib.util
import sys
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location('export_aliked', HERE / 'export-aliked.py')
ea = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ea)

FILE = 'lightglue_sift_v1.onnx'


def load_matcher(repo):
    sys.path.insert(0, str(Path(repo).resolve()))
    from lightglue.lightglue import LightGlue  # noqa: E402
    return LightGlue(features='sift', depth_confidence=-1, width_confidence=-1,
                     filter_threshold=ea.FILTER_THRESHOLD, flash=False).eval()


def export_matcher(matcher, path):
    wrapper = ea.LightGlueOnnx(matcher).eval()
    n0, n1 = 512, 600

    def kp(n):
        xy = torch.rand(1, n, 2) * 2 - 1
        return torch.cat([xy, torch.rand(1, n, 1) * 20, torch.rand(1, n, 1) * 6.28], -1)

    args = (kp(n0), kp(n1), F.normalize(torch.rand(1, n0, 128), dim=-1),
            F.normalize(torch.rand(1, n1, 128), dim=-1))
    torch.onnx.export(
        wrapper, args, str(path), dynamo=False, opset_version=ea.OPSET,
        custom_opsets={'com.microsoft': 1},
        input_names=['kpts0', 'kpts1', 'desc0', 'desc1'], output_names=['matches0', 'mscores0'],
        dynamic_axes={'kpts0': {1: 'num_keypoints0'}, 'kpts1': {1: 'num_keypoints1'},
                      'desc0': {1: 'num_keypoints0'}, 'desc1': {1: 'num_keypoints1'},
                      'matches0': {0: 'num_matches'}, 'mscores0': {0: 'num_matches'}},
    )
    ea.finalize(path, {'matches0': {1: 2}})


def sift_features(path, max_kp):
    """OpenCV SIFT at full size, RootSIFT, the max_kp strongest (score-sorted, as the app
    stores them); scales as the app feeds them."""
    import cv2
    img = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
    h, w = img.shape
    kps, desc = cv2.SIFT_create().detectAndCompute(img, None)
    order = np.argsort([-k.response for k in kps])[:max_kp]
    kps = [kps[i] for i in order]
    desc = desc[order].astype(np.float32)
    desc /= np.abs(desc).sum(1, keepdims=True) + 1e-8
    desc = np.sqrt(desc)  # RootSIFT, unit L2 norm
    xy = np.array([k.pt for k in kps], np.float32)
    sigma = np.array([k.size / 2 for k in kps], np.float32)
    scales = 2 * sigma * 1024 / max(w, h)
    oris = np.zeros_like(scales)
    return w, h, xy, scales, oris, desc


def verify(matcher, m_path, images, max_kp):
    import onnxruntime as ort
    ms = ort.InferenceSession(str(m_path), providers=['CPUExecutionProvider'])
    feats = [sift_features(p, max_kp) for p in images]
    print(f'matcher: upstream SIFT LightGlue (full depth) vs {m_path.name} on ONNX Runtime {ort.__version__} CPU')
    for a in range(len(feats) - 1):
        (wa, ha, ka, sa, oa, da), (wb, hb, kb, sb, ob, db) = feats[a], feats[a + 1]
        t = torch.from_numpy
        with torch.no_grad():
            ref = matcher({
                'image0': {'keypoints': t(ka)[None], 'scales': t(sa)[None], 'oris': t(oa)[None],
                           'descriptors': t(da)[None], 'image_size': torch.tensor([[wa, ha]])},
                'image1': {'keypoints': t(kb)[None], 'scales': t(sb)[None], 'oris': t(ob)[None],
                           'descriptors': t(db)[None], 'image_size': torch.tensor([[wb, hb]])},
            })
        m0 = ref['matches0'][0].numpy()
        s0 = ref['matching_scores0'][0].numpy()

        def k4(k, s, o, w, h):
            xy = ea.normalize_kpts(t(k), w, h).numpy()
            return np.concatenate([xy, s[:, None], o[:, None]], 1)[None].astype(np.float32)

        mo, so_ = ms.run(None, {'kpts0': k4(ka, sa, oa, wa, ha), 'kpts1': k4(kb, sb, ob, wb, hb),
                                'desc0': da[None], 'desc1': db[None]})
        ref_pairs = {(i, int(j)) for i, j in enumerate(m0) if j >= 0}
        onnx_pairs = {(int(i), int(j)) for i, j in mo}
        ref_s = {(i, int(j)): s0[i] for i, j in enumerate(m0) if j >= 0}
        dsc = max((abs(ref_s[(int(i), int(j))] - s) for (i, j), s in zip(mo, so_) if (int(i), int(j)) in ref_s),
                  default=float('nan'))
        print(f'  pair {a}-{a + 1} ({len(ka)}, {len(kb)} kpts): upstream {len(ref_pairs)} matches, '
              f'onnx {len(onnx_pairs)}, common {len(ref_pairs & onnx_pairs)}; max |dscore| {dsc:.2e}')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--lightglue', required=True, help='a cvg/LightGlue checkout')
    ap.add_argument('--out', required=True, help='output directory (e.g. public/models)')
    ap.add_argument('--verify', nargs='*', default=[], help='images to compare ONNX against PyTorch on')
    ap.add_argument('--verify-max-kp', type=int, default=2048)
    a = ap.parse_args()

    torch.set_grad_enabled(False)
    matcher = load_matcher(a.lightglue)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    m_path = out / FILE
    export_matcher(matcher, m_path)
    print(f'{m_path}: {m_path.stat().st_size} bytes, sha256 {ea.sha256(m_path)}')
    if a.verify:
        verify(matcher, m_path, a.verify, a.verify_max_kp)


if __name__ == '__main__':
    main()
