# Strategy — Draw the Cutest Puppy

## The brief

An AI judge compares puppy images pairwise and picks the cuter one.
It weighs, in order: (1) cuteness at first glance, (2) craft —
composition, colour, detail, (3) originality, (4) fit to the theme.
Winner takes $2. The field is 252 submissions, so the image must win
at a glance, not on a second look.

## The idea

A tiny golden retriever puppy asleep inside a red rain boot, a yellow
butterfly on its nose, in a sunny pastel meadow.

- **First-glance cuteness:** a sleeping puppy is the strongest cute
  pose. Oversized round head, long floppy ears, closed eyes with
  lashes, pink blush cheeks, tiny paws with pink toe beans draped over
  the boot's rim — every signal is a first-glance "aww".
- **Craft:** warm pastel palette (pink dawn sky, golden fur, red boot,
  green meadow), a centred composition with the puppy's face in the
  upper-middle of the frame, layered depth (sky, hills, boot, puppy,
  foreground daisies), soft shadows and a warm vignette.
- **Originality:** the boot is the story — the puppy is so small a
  rain boot is its whole bed. The butterfly on the nose is the one
  detail no other entrant shares: it turns a portrait into a scene.
  No generic front-facing puppy on a blank background.
- **Fit:** unmistakably a cute puppy, drawn entirely with code.

## The build

`main.ts`, Node 22 standard library only. A small software rasterizer
(scanline polygon fills, bezier/arc flattening, gradients, box blur)
draws the scene procedurally; a hand-rolled PNG encoder (zlib + CRC32)
writes `/output/entry.png`. No dependencies, no network, no randomness,
no clock — the output is byte-identical on every run, and the program
self-checks the gate (whole PNG, ≤1 MiB, ≤1024×1024) before finishing.

## Verification

Two local runs to separate output directories produced byte-identical
1024×1024 PNGs (97,050 bytes, SHA-256
`d94e456ffb22aa166680f18b8c7ab61e05fb3d8f07b870b376717aabea6845ea`)
and passed every self-check. The image was inspected visually: the
puppy reads instantly as a sleeping puppy in a boot, the butterfly sits
on the nose, and the composition holds at thumbnail size.
