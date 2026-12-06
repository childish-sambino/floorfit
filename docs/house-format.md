# The house file

A house file is one JSON document: the floors, a furniture catalog, the rules a layout has to meet, and the layout options. `schema/house.schema.json` is its JSON Schema, and `examples/sample-house/house.json` is a small working one.

```json
{
  "floorfit": 1,
  "id": "sample-house",
  "version": 1,
  "title": "123 Main St: layout options",
  "units": "in",
  "toggles": [],
  "labels": {},
  "uses": {},
  "jackKinds": {},
  "catalog": {},
  "rules": [],
  "options": {},
  "floors": {}
}
```

## Units and coordinates

`units` is `"in"` (the default) or `"cm"`. Every size and distance in the file is in that unit, and messages use it ("30\"", "4 ft", "76 cm").

North is up: x grows to the east and y grows to the south. Each floor has its own origin.

Two kinds of coordinates appear on a floor:

- **Traced coordinates**, for things read off a floor plan image: room outlines, walls, windows, doors, fixtures, openings, and room label points. These are pixels of the plan. A floor's `trace` converts them: house = (traced - `origin`) x `scale`. With no `trace`, they're already in house units.
- **House units**, for things you measure in the house: outlets and other jacks, grilles, fan positions, and furniture placements.

So you can trace a plan in pixels, then add outlets in inches from the same origin as you find them.

## Floors

```json
"floors": {
  "main": {
    "title": "Main floor",
    "trace": { "scale": 0.625, "origin": [8, -23] },
    "image": { "path": "plan.png", "width": 1400, "height": 1000, "opacity": 0.35 },
    "rooms": [ { "id": "bedroom", "name": "Bedroom", "dims": "13' x 13'", "use": "bedroom", "entry": "bedroomDoor",
                 "poly": [[204, 0], [360, 0], [360, 156], [204, 156]], "label": [262, 100] } ],
    "walls": { "exterior": [[0, 0, 360, 0]], "interior": [[204, 0, 204, 200]] },
    "windows": [[240, 0, 330, 0]],
    "doors": [ { "id": "bedroomDoor", "a": [312, 156], "b": [344, 156], "swing": -1, "kind": "single" } ],
    "fixtures": [ { "rect": [0, 288, 180, 312], "label": "counter" } ],
    "openings": [ { "a": [60, 168], "b": [168, 168], "label": "open to kitchen" } ],
    "fans": [ { "room": "bedroom" } ],
    "jacks": [ { "x": 356.5, "y": 100, "kind": "outlet", "label": "Bedroom outlet, east wall", "source": "photo 12" } ],
    "grilles": [ { "a": [201.5, 120], "b": [201.5, 140], "normal": [-1, 0], "label": "Low return grille" } ]
  }
}
```

- **rooms**: `poly` is the outline. The first room containing a point owns it. `use` names an entry in `uses` (the fill color), and an option can change it. `label` places the name, `small` uses a smaller font, and `vertical` turns it. `entry` names the door people come in through, which the placer's door preferences use. Without it, the first door on the room's edge counts.
- **walls**: segments `[x1, y1, x2, y2]`, exterior or interior. Leave a gap where a door is. Thickness comes from `wallThickness` (default 6 and 4.5 in, or 15 and 11 cm).
- **windows**: segments drawn over the wall line.
- **doors**: `a` is the hinge side, `b` the other jamb. `swing` is +1 or -1: which side of the door line the leaf swings into (+y for a door along x, +x for a door along y). `kind` is `single`, `double` (two leaves from the middle), `overhead` (a garage door, no swing), or `opening`.
- **fixtures**: built-ins furniture can't overlap: counters, stairs (`"stairs": "h"` or `"v"` draws treads), a hearth (`"style": "hearth"`). `rect` is `[x1, y1, x2, y2]`.
- **openings**: drawn as dashed lines, no wall.
- **fans**: a ceiling fan at the room's center, or `at` a point. Drawn only.
- **jacks**: fixed utility points: outlets, water, gas, vents, controls. `kind` names an entry in `jackKinds`. `inUse` marks one something is plugged into. `id` and `name` let a rule point at one ("washer box").
- **grilles**: low return-air grilles: the wall line from `a` to `b`, and `normal`, the direction into the room.
- **image**: an optional plan image for tracing, in the same pixels as the traced coordinates. `floorfit build` inlines it, and a toggle with `"layer": "image"` shows or hides it.
- **width**, **compareWidth**: the floor's drawing width in the viewer and in the Compare view, in screen pixels. Without them, the widest floor is 900 and 440 and the rest scale to match.

## Jack kinds and uses

```json
"jackKinds": {
  "outlet": { "noun": "outlet", "shape": "square", "fill": "#ffb300", "stroke": "#7a5200", "legend": "Outlet" },
  "water": { "noun": "water hookup", "shape": "circle", "fill": "#2e86de", "stroke": "#174a7c", "legend": "Water and drain" }
},
"uses": { "bedroom": { "label": "Bedroom", "color": "#dfe4ea" }, "open": { "label": "Open to below", "hatch": true } }
```

`noun` goes into messages ("more than 4 ft from an outlet"). `shape` is `square`, `small-square`, `circle`, `ring`, or `diamond`, and `dot` adds a center dot. Kinds with a `legend` show in the legend.

## Catalog

Each piece of furniture is a catalog entry, keyed by its type:

```json
"bike": {
  "label": "Exercise bike", "w": 24, "d": 48, "height": 44, "front": "north",
  "tags": ["exercise", "needs-outlet"],
  "clear": { "back": 24, "side": 10, "name": "clearance", "label": "Bike clearance", "allowOverlap": { "tags": ["mat"] } },
  "note": "measured", "est": false
}
```

- `w` and `d` are width and depth as the piece sits unrotated.
- `front` is the way the piece faces at rot 0: the screen side of a TV, the seat side of a sofa, the foot of a bed, the console end of a treadmill. Rotation turns it clockwise. The default is north.
- `tags` are what rules select on. Placements can add more.
- `zone: true` marks open floor (a workout mat, a play rug), drawn dashed. Zones don't block doorways or open footprints.
- `screen: true` marks a TV or monitor: drawn black with a viewing cone. `stand: true` is a screen on a floor stand.
- `clear` adds clearance zones: `back` deep behind, `front` deep in front, and `side` wide along both sides (back and front zones widen by `side` too). A `side` of 0 still checks the two side edges.
- `opens` is a footprint the piece takes when opened (a sofa bed): `depth` from the back toward the front.
- `chairs` puts chairs around a table: one at each end and one per `every` along each long side. The first `owned` are chairs you have.
- `variants` change the size while a toggle is on: `{ "leaf": { "w": 78, "name": "with the leaf" } }`. The piece grows around its center.
- `onlyWith` names a toggle: the piece exists only while it's on.
- Display only: `height`, `folded` (a dashed inner outline), `toBuy`, `est`, `note`, `fill`.

## Options

```json
"options": {
  "A": {
    "title": "A. Workout in the bedroom",
    "summary": "...", "works": "...", "doesnt": "...", "warnings": ["..."],
    "uses": { "bedroom": "workout" },
    "useNotes": { "bedroom": "Sleep + workouts" },
    "placements": [
      { "id": "bike", "type": "bike", "floor": "main", "x": 15, "y": 4, "rot": 0 },
      { "id": "tv", "type": "tv", "floor": "main", "x": 198.5, "y": 54, "rot": 90, "activities": ["family"] }
    ]
  },
  "B": { "extends": "A", "title": "B. ...", "remove": ["bike"], "add": [ { "id": "mat", "type": "mat", "floor": "main", "x": 152, "y": 46.5, "rot": 90 } ] }
}
```

A placement's `x` and `y` are its top-left corner at the catalog size, and `rot` is 0, 90, 180, or 270. Optional fields:

- `label` overrides the catalog label for this piece.
- `tags` adds tags.
- `share` names a group of pieces used at different times (a mat and the rig that slides off it), so they may overlap.
- `activities` names what a screen is kept for ("family"), for the `distinct-screens` and `exists` rules.
- `chairsOwned` overrides the catalog's owned chair count for this table.

`uses` changes a room's use in this option, and `useNotes` adds a line under the room's name.

An option with `extends` starts from another option. It takes the base's text, then its own fields. `uses` and `useNotes` merge. Its placements are the base's, minus the ids in `remove` and in `add`, followed by `add` in order.

## Toggles

```json
"toggles": [
  { "id": "leaf", "label": "Table leaf in" },
  { "id": "showJacks", "label": "Outlets", "default": true, "layer": "jacks" }
]
```

A toggle shows as a checkbox in the viewer. Without `layer`, it changes the layout through catalog `variants` and `onlyWith`, and `floorfit check --toggle ID` turns it on. With `layer`, it only shows or hides the jacks or the plan image. A URL like `layout.html?leaf` turns a toggle on.

## Rules

Every rule has a `kind`, and may have an `id`, a `severity` (`conflict` or `warning`), and a `reason` that replaces the generated text. An option fails when any rule finds a conflict. `needs-outlet` and `chairs` are warnings unless set otherwise.

Most rules pick pieces with a **selector**: `{ "tags": [...], "notTags": [...], "ids": [...], "types": [...], "activities": [...] }`. Every listed part must hold, and `tags` and `activities` match when the piece has any of them. A missing `pieces` selector means every piece. A missing `except`, `ignore`, or `allowOverlap` means none.

Results read `<piece label>: <reason>`, with the reason built from the house's own names and units.

### Fitting

| Kind | Parameters | Finds |
|---|---|---|
| `inside-walls` | `pieces`, `except` | A piece overlapping a wall or fixture. |
| `door-swings-clear` | `pieces`, `except` | A piece in a door's swing. |
| `door-approach` | `depth` (36), `doors`, `pieces`, `except` | A piece within `depth` of either side of a doorway. Zones don't count. |
| `not-in-front-of-window` | `pieces`, `depth` (10) | A piece within `depth` of a window. |
| `no-overlap` | `pieces`, `except` | Two pieces overlapping, unless they share a `share` group. |
| `clearance` | `pieces`, `ignore` | A piece's `clear` zones hitting a wall, a door swing, or another piece (except `ignore` and the catalog's `allowOverlap`). |
| `open-footprint` | `pieces`, `ignore` | A piece's `opens` footprint hitting a wall or a piece (zones, shared pieces, and `allowOverlap` are fine). |
| `walkway` | `pieces`, `width` | A band `width` wide around a piece crossing a wall, a door swing, or furniture. |
| `chairs` | `pieces` | A table's chair with no room (a warning). |

### Use

| Kind | Parameters | Finds |
|---|---|---|
| `faces` | `pieces`, `target`, `measure`, `min`, `max`, `maxOffCenter`, `maxAngle`, `opposed`, `clearBetween`, `sameRoom`, `onlyIfTarget`, `activity`, `targetName` | A piece not set up to use a target. See below. |
| `between` | `pieces`, `from`, `to`, `gap` [min, max], `maxOffCenter`, `fromName` | A piece not centered in front of a `from` piece, `gap` from its front, with a `to` piece beyond it if given. |
| `same-room` | `pieces`, `with`, `withName` | A piece not in a room with a `with` piece. |
| `floor-only` | `pieces`, `floors` | A piece on another floor. |
| `room-allows` | `rooms` or `uses`, `allow` | A piece in a matching room that `allow` doesn't select. |
| `room-forbids` | `pieces`, `rooms` or `uses` | A selected piece in a matching room. |
| `in-room` | `pieces`, `room` | A piece outside its room. |
| `one-per-room` | `pieces`, `name` | Two selected pieces in one room. |
| `open-sides` | `pieces`, `side`, `front`, `backCoverage`, `backToWall`, `backName`, `frontName`, `ignore` | A bed (or any piece) whose back isn't against a wall, or whose sides or front aren't open. `backCoverage` (0 to 1) asks for that share of the back against walls; without it, any contact counts. |
| `cluster` | `pieces`, `anchor`, `touch`, `forbidRooms`, `forbidUses`, `forbidRoomsWith`, `clearOfWalkways`, `reasons` | A group not in an allowed room, not in its anchor's room, not touching the anchor (within `touch`), or in a walkway. |

`faces` measures one of two ways:

- `"measure": "edge"`: the piece's nearest corner must be `min` to `max` out from the target's back plane, with its center within `maxOffCenter` of the target's center line. `opposed` also requires the piece to face back at the target (a rig facing its screen). `clearBetween` requires nothing between them except `clearBetween.ignore`, unless the piece is flush against the target's front.
- `"measure": "center"`: center to center, `min` to `max` apart, with the target within `maxAngle` degrees of the piece's front. `sameRoom` looks only at targets in the piece's room, and `onlyIfTarget` skips pieces whose room has none.

When it passes, the target is what the piece faces. With `activity`, the target counts as used for that activity.

### Fixtures and outlets

| Kind | Parameters | Finds |
|---|---|---|
| `near-fixture` | `pieces`, `fixtures` (a jack selector), `within` | No matching jack within `within` of the piece. |
| `on-fixture` | `pieces`, `fixture`, `depthSlack`, `widthSlack` | A piece not over its jack. Slack is measured along the piece's facing (depth) and across it (width); negative slack insets. |
| `fixture-clear` | `pieces`, `grilles: true` with `depth`, or `jacks` with `box` | A piece in front of a low grille, or over a matching jack (`{ "inUse": true }`). |
| `needs-outlet` | `pieces`, `outlets`, `reach` (72), `standoff` (18), `wallMounted`, `via` | A warning when no outlet serves the piece. Pieces `wallMounted` selects need one on their own wall within `reach` of their edges. With `"via": "faces"`, a piece uses the wall of the screen it faces. Anything else needs one within `standoff` of an edge and `reach` along it. Only outlets in the piece's own room count. |

A jack selector is `{ "id": ..., "kinds": [...], "inUse": true }`.

### Across the house and the options

| Kind | Parameters | Finds |
|---|---|---|
| `distinct-screens` | `activity`, `notWith` | A screen kept for `activity` that a `faces` rule also uses for one of `notWith`. The reason may use `{with}`. |
| `spread` | `pieces`, `minRooms` | Selected pieces in fewer than `minRooms` rooms, across all floors. |
| `exists` | `select`, `blame` | No piece in the option matches `select`; the `blame` pieces carry the conflict. |
| `same-across-options` | `pieces` | A piece placed differently than in another option that has it. The reason may use `{option}`. |

## Labels

`labels` changes the viewer's wording: `footer` (a line under each plan), `sizes` (the sizes table's heading), `hint`, `legendChairs`, `chairOwned`, `legendFan`, `legendClearance`, `legendOpen`, `legendConflict`, `newOutlet`, `zone`, `grille`, `feedback`, `copied`, and `copyByHand`.

## Viewer state and exports

The viewer saves moves in the browser's localStorage under `<id>-layout-v<version>`. Bump `version` when the authored layouts change enough that old moves no longer make sense.

**Export feedback** copies JSON like this, which `floorfit check --moves` reads:

```json
{
  "house": "sample-house", "units": "in", "toggles": { "leaf": false, "showJacks": true },
  "options": { "A": { "title": "...", "feedback": "the bike blocks the window", "moved": [ { "id": "bike", "piece": "Exercise bike", "floor": "main", "left": 30, "top": 4, "rot": 90 } ] } }
}
```

`left` and `top` are the moved piece's top-left corner at its size under the exported toggles.
