---
id: flexglue
title: FlexGlue
aliases: FlexGlue
summary: A learned matcher that looks at the whole of both photos, not only their keypoints, so it can tell apart look-alike structures and match across large changes of view; it works with any detector.
refs: lindenberger2026
---
**FlexGlue** is a learned matcher. Where [brute-force](help:lowe-ratio-test) matching
compares one [descriptor](help:descriptor) with another, and LightGlue compares the
[keypoints](help:keypoint) of two images with each other, FlexGlue first describes each
photo as a whole: a grid of features from a large pretrained vision network (DINOv3),
computed once per photo. A transformer then compares the two grids, so every part of
one photo is seen in the context of all of the other. Only at the end does it read off
a match for each keypoint, at the point where its own feature grid says the keypoint
lands in the other photo.

That order is what makes it strong where other matchers fail:

- **Repeated structure** (windows on a façade, crop rows, tiles): a window looks like
  every other window, but FlexGlue sees which part of the building it belongs to.
- **Large changes of view** (opposite sides of an object, oblique against nadir,
  different seasons): the network's features describe what a surface is, not only how
  it looks from one angle.
- **Pairs that do not overlap** get few or no matches, instead of many wrong ones.

It takes the keypoints of any detector (SIFT, ALIKED, DISK, SuperPoint), because it
matches positions, not descriptors.

The cost is time: comparing the two grids takes about a second a pair on a mid-range
GPU, whatever the number of keypoints, against a fraction of that for brute-force or
LightGlue. It runs on WebGPU only. Use it on blocks where the usual matchers leave
photos out or bend the model with false matches, and where the number of pairs is
in the hundreds or low thousands rather than the tens of thousands. On a block the
usual matchers already align well, its extra matches do not make the cameras more
accurate. Its **depth**
(Full, nine layers; Fast, five) trades a few percent of the correct matches for a
third of the time.

[Geometric verification](help:ransac) still checks every pair: FlexGlue's matches are
better, not exempt.
