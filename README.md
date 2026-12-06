# floorfit

floorfit lays furniture out on a house's floor plan and checks each layout against rules: walls, door swings, clearance zones, walkways, outlets, and the household's own rules, like "the sofa faces the TV from 6 to 12 ft" or "the kids' screen is never the workout screen".

A house is one JSON file: the traced floor plan, a furniture catalog, the rules, and a few layout options. From it, floorfit

- checks every option and says what fails and why, in plain words,
- searches for spots for a piece that break no rule and rank best by your preferences,
- builds one HTML file you open by double-click to see the options, drag pieces around, compare options side by side, and export your moves.

## Install

floorfit needs Node 20 or later and has no dependencies.

```sh
git clone https://github.com/childish-sambino/floorfit.git
cd floorfit
npm link          # puts `floorfit` on your PATH
```

Or skip `npm link` and run `node cli.js` in place of `floorfit`.

## Quick start

The repo has a small made-up house to try:

```sh
floorfit check examples/sample-house/house.json
floorfit build examples/sample-house/house.json -o sample.html
open sample.html
floorfit place examples/sample-house/house.json --option A --piece bookcase --room living --prefer against-wall far-from-door
```

`check` passes option A and fails option B, whose workout mat sits in front of the family TV.

## Commands

### check

```sh
floorfit check <house.json> [--option ID ...] [--moves export.json] [--toggle ID ...] [--json]
```

For each option and floor: PASS or FAIL, each conflict and warning, how far the nearest outlet is for pieces that need one, and how much room each clearance zone and bed side has. A `note` line marks something nobody could see, like the wall behind a piece marked `hidesWall`. `--moves` applies a file from the viewer's Export feedback button first. `--toggle` turns on a layout toggle, like a table leaf. Exits 1 if any checked option has a conflict. An option with `"mode": "as-is"` is a record of the house as it stands: it fails only on a trace error (something physically impossible, like two pieces in one spot), and lists everything else under "Findings: where the house falls short of the rules".

### place

```sh
floorfit place <house.json> --option ID --piece ID [--piece ID ...] [--room ROOM] [--free ID,ID]
               [--prefer far-from-door|hidden-from-door|near-outlet|against-wall ...] [--top N] [--step N] [--save NEW_ID]
```

Tries every position on a grid (the house's snap, 3 in by default) plus every spot flush against a wall, in all four turns, for each piece. It keeps only layouts that add no conflict under any rule and scores them: a spot that sets off fewer warning and preference rules scores higher, and so does one that does better on each `--prefer`, most important first. `--step` changes the grid. The preferences:

- `far-from-door`: far from the room's entry door.
- `hidden-from-door`: out of sight from outside the doorway with the door open. Sight lines run from points across the opening, 1 to 4 ft outside it, and walls and the open door leaf block them.
- `near-outlet`: close to an outlet in the same room.
- `against-wall`: close to a wall.

`--free` lets other pieces move too, in their own rooms. Several pieces are placed one at a time with a beam search. Each result lists coordinates, the turn, and a line like "east wall (1 ft off it), southeast corner, facing south, 1 ft from an outlet". `--save` writes the best result into the house file as a new option that extends the one you started from. A `--piece` that names a catalog type instead of a placed piece adds a new one (give `--room`).

### audit

```sh
floorfit audit <house.json> --fixtures notes.json [notes.json ...] [--tolerance N] [--independent] [--json]
```

Compares fixture notes taken in the house (windows, overheads, doors, and outlets, switches, controls, thermostats, and grilles, by room, wall, and distance from a corner, or at a point) with what's traced, and lists each as ok, off, missing, or unverified. Run it after tracing and after each round of notes. See [the notes format](docs/house-format.md#fixture-notes-for-floorfit-audit). Exits 1 when anything is off, missing, or in a room the house file doesn't have.

Notes and a trace made from the same photos agree with each other even where both are wrong, so `audit` warns that a match isn't proof. Pass `--independent` when the notes come from a tape measure, a dimensioned plan, or the person's own review.

### frames

```sh
floorfit frames <video> -o <dir> [--fps 6] [--per 0.5] [--no-sheets] [--json]
```

Pulls stills from a walkthrough video for tracing and the fixture audit. It extracts `--fps` frames a second, scores each one's sharpness by edge strength, and keeps the sharpest in each `--per`-second interval as `t<seconds>.jpg` (`t012.50.jpg`), so a frame's name says where it is in the video. It writes `sharpest.csv` (file, seconds, sharpness) and contact sheets of 20 frames labeled with their times (`sheet-001.jpg`). A phone video held upright, or recorded in HDR, comes out upright in ordinary 8-bit JPEGs. It needs ffmpeg, and ImageMagick for the sheets; if one is missing it says which and exits 2 (`--no-sheets` skips ImageMagick).

### build

```sh
floorfit build <house.json> [-o out.html]
```

Writes one self-contained HTML file with the engine, the viewer, and the house inlined. Drag a piece to move it, click it to turn it, hover for its size and any problems. Moves are saved in the browser. Compare all shows every option at once.

### shot

```sh
floorfit shot <house.json> --option ID|compare -o out.png [--toggle ID ...] [--width 1600] [--height 1500]
```

Renders the viewer to a PNG with headless Google Chrome, with any `--toggle` switched on. If Chrome isn't installed (or `FLOORFIT_CHROME` doesn't point at one), it says so and takes no screenshot.

## The house file

See [docs/house-format.md](docs/house-format.md) for the format and every rule kind, and [schema/house.schema.json](schema/house.schema.json) for the schema.

## Using it with Claude

`skills/home-layout/SKILL.md` is a Claude skill for laying out a home with floorfit: gathering the household's needs, tracing the plan, finding the outlets, turning each correction into a rule, and checking and placing.

## Tests

```sh
node --test
```

The privacy test reads deny-listed terms from the file `FLOORFIT_DENYLIST` names and fails if any file git would track contains one. It skips when the variable is unset.

## License

MIT. See [LICENSE](LICENSE).
