# Teeth-segmenter weights — attribution

File: `segformer_b0_fp_224.onnx` (15 MB)
SHA-256: `d0ebb5446148fe3b836a479df5168100c8d78939261c1377ef242dfa596c4fb3`

- What it is: EasyPortrait SegFormer-B0 face-parsing weights (8 classes,
  teeth = 7, lips = 6), exported to ONNX.
- Source: https://huggingface.co/sadzip/EasyPortrait-ONNX
  (weights from https://github.com/hukenovs/easyportrait,
  paper: https://arxiv.org/abs/2304.13509)
- License: CC BY-SA 4.0 variant (a reworking of CC BY-SA 4.0, not the
  canonical text — see the repo's `license/` folder). Commercial use is
  allowed, with attribution and share-alike on ADAPTED weights.
- Use in this repo: the weights are used AS-IS, with no fine-tuning, so
  no adapted weights exist and the share-alike clause triggers nothing
  new. If a fine-tuned replacement ever drops in at this same path, the
  adapted weights MUST be shared under the same license — see
  `src/lib/tryon/teethFit.ts` (TEETH_MODEL.license) and BUILD_PLAN.md §1.
- Verified: the file's SHA-256 matches the weights PROOF4 ran on
  (teeth-model/PROOF4.md). If this file is ever replaced, re-verify the
  hash and the PROOF4 stills before shipping.
