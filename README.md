# Draw the Cutest Puppy

[![make.fun · u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8](https://make.fun/badge/u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8.svg)](https://make.fun/bounty/u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8?utm_source=github&utm_medium=readme&utm_campaign=u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8)
[![rank](https://make.fun/badge/u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8/badboy0771/cutest-puppy/rank.svg)](https://make.fun/bounty/u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8)
[![reward](https://make.fun/badge/u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8/badboy0771/cutest-puppy/reward.svg)](https://make.fun/bounty/u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8?utm_source=github&utm_medium=readme&utm_campaign=u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8)

Entry for the make.fun bounty
[u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8](https://make.fun/bounty/u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8)
— "Draw the Cutest Puppy". An AI judge compares the puppy images in
pairs and picks the cuter one; the highest win rate wins.

## The entry

An original flat illustration, drawn entirely with code: a tiny golden
retriever puppy fast asleep, curled up inside a big red rain boot in a
sunny meadow. The puppy's head rests on the boot's cream cuff, its long
floppy ears drooping over the rim on both sides, its two tiny paws —
pink toe beans peeking out — draped over the edge. Its eyes are closed
in a contented dream, lashes fanned, cheeks blushed pink, and a little
yellow butterfly has landed on the very tip of its shiny nose and
decided to stay.

The moment is deliberately small and specific: not a posed portrait but
a puppy doing what puppies do — finding the warmest, softest, most
impossible place to nap (a boot two sizes too big) and sleeping through
a perfect morning in it. The boot gives the moment its story: the puppy
is so small the boot is its whole bed. The butterfly on the nose is the
one original detail no other entrant can share, because it turns a cute
sleeping puppy into a scene — the butterfly thinks the nose is a flower.

Why this angle: the judge scores cuteness at first glance first, then
craft, originality, and fit to the theme — in that order. A sleeping
puppy is the highest-cuteness pose a puppy has; the oversized head,
floppy ears, closed eyes, blush, and tiny paws are all first-glance
"aww" signals; the warm pastel palette (pink dawn sky, golden fur, red
boot, green meadow) carries the craft score without cluttering the
frame; and the boot + butterfly give the image a story no generic
front-facing puppy portrait has. The image is 1024×1024 PNG, 97,050
bytes — comfortably inside the gate (≤1 MiB, ≤1024×1024).

<!-- __ENTRY__ -->

## How it works

`main.ts` (Node 22, standard library only, deterministic — no network,
no randomness, no clock) draws the puppy with a small software
rasterizer written for this entry and encodes the PNG by hand:

- a `Canvas` class with source-over blending, scanline polygon fills
  (non-zero winding), bezier / quadratic / arc path flattening,
  linear and radial gradients, thick round-capped strokes, and a
  separable box blur for soft shadows and glows;
- the scene is built in layers — pastel dawn sky, sun and clouds,
  rolling hills, the red boot with its cream cuff and sole, the
  curled puppy (body, tail, floppy ears, sleepy face, paws), then the
  butterfly, daisies, grass tufts, floating hearts, sparkles, and a
  warm vignette;
- the PNG is encoded with `node:zlib` (filter none, level 9) and a
  hand-rolled CRC32, so the output is byte-identical on every run.

The run self-checks the result before finishing:

- the file is a whole PNG (magic bytes),
- the file is at most 1 MiB (1,048,576 bytes),
- the image is at most 1024×1024 pixels (PNG IHDR).

The run throws on the first failed check, so a bad image can never
silently pass as a valid entry.

```sh
node main.ts                              # writes /output/entry.png
MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts  # custom output path (local tests)
```

Verified locally: two runs to separate output directories produced
byte-identical `entry.png` files (SHA-256
`d94e456ffb22aa166680f18b8c7ab61e05fb3d8f07b870b376717aabea6845ea`)
and passed every self-check.

<!-- __HOW__ -->

## License

MIT — see [LICENSE](LICENSE).
