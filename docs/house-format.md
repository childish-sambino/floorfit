# The house file

A house file is one JSON document: the floors, a furniture catalog, the rules a layout has to meet, and the layout options. `schema/house.schema.json` is its JSON Schema, and `examples/sample-house/house.json` is a small working one.

```json
{
  "floorfit": 1,
  "id": "sample-house",
  "version": 1,
  "title": "123 Main St: layout options",
  "units": "in",
  "headClear": 80,
  "kneeOverhang": 12,
  "activities": {},
  "together": [],
  "defaultRules": {},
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

`headClear` is the lowest overhead people can stand or walk under (80 in or 203 cm by default), and `kneeOverhang` is the least counter overhang a counter seat needs for knees (12 in or 30 cm).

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
    "doors": [ { "id": "bedroomDoor", "a": [312, 156], "b": [344, 156], "hinge": "b", "opensInto": "bedroom" } ],
    "fixtures": [ { "rect": [0, 288, 180, 312], "label": "counter" } ],
    "openings": [ { "a": [60, 168], "b": [168, 168], "label": "open to kitchen" } ],
    "fans": [ { "room": "bedroom" } ],
    "jacks": [ { "x": 356.5, "y": 100, "kind": "outlet", "label": "Bedroom outlet, east wall", "source": "photo 12" } ],
    "grilles": [ { "a": [201.5, 120], "b": [201.5, 140], "normal": [-1, 0], "label": "Low return grille" } ],
    "overheads": [ { "a": [0, 300], "b": [0, 340], "depth": 12, "bottom": 54, "label": "wall cabinet" } ]
  }
}
```

- **rooms**: `poly` is the outline. When outlines nest (a closet traced inside the garage), the smallest one containing a point owns it. `use` names an entry in `uses` (the fill color), and an option can change it. `label` places the name, `small` uses a smaller font, and `vertical` turns it. `entry` names the door people come in through, which the placer's door preferences and the `routes` and `visible-from-door` rules use. Without it, the first door on the room's edge counts. `aliases` lists other names for the room, which `floorfit audit` matches notes against. `unseen: true` marks a room nobody filmed or photographed: trace its outline from the plan or sketch, leave it empty, and the viewer hatches it and labels it "not filmed".
- **walls**: segments `[x1, y1, x2, y2]`, exterior or interior. Leave a gap where a door is. Thickness comes from `wallThickness` (default 6 and 4.5 in, or 15 and 11 cm). A wall may run at an angle (a corner cut across at 45 degrees). It's checked as a chain of small squares along its line, so a piece in the corner beside it stays clear, and doors and windows on it work. The zones in front of a door or window on an angled wall are the rectangles around them, which block a little more floor than the real shape.
- **windows**: segments drawn over the wall line.
- **doors**: `a` and `b` are the two jambs. Say which way a door opens with `opensInto` (the id of the room the leaf swings into, or `"outside"` for a door that opens to the side with no room) and either `hinge` (`"a"` or `"b"`, the jamb the leaf hangs from) or `hand`. The older form still works: `a` is the hinge and `swing` is +1 or -1, the side of the door line the leaf swings into (+y for a door along x, +x for a door along y).
  - `hand` is `"left"` or `"right"`, the US handing: stand on the side the door pushes away from you, and a right-hand door has its hinges on your right. So a right-hand door that opens into the bedroom is hinged on your right as you stand in the hall and push it open. When someone says a door is "left-hand" or "right-hand", that's what they mean; write `hand` with `opensInto` and let the engine pick the jamb. Give `hand` or `hinge`, not both.
  - `kind` is `single`, `double` (a leaf on each jamb, meeting in the middle), `bifold`, `slider` or `pocket` (no swing), `overhead` (a garage door), or `opening` (no door). An unknown kind fails to load.
  - A swinging leaf sweeps a quarter circle from its hinge, and when it's open it rests flat along the wall on its hinge side, up to the room's corner. `door-swings-clear` keeps both clear.
  - A `bifold` (an accordion door, common on closets) folds as it opens. One set of two panels pivots at its hinge jamb (`hinge` or `hand`, `a` by default) and sweeps about half the opening's width out from the door line. With `"pair": true`, two sets meet in the middle, and each sweeps about half its own width, a quarter of the opening. Folded, each set stacks 3 in (8 cm) wide at its jamb. `door-swings-clear` keeps the sweep and the stack clear, which is less floor than a swinging door of the same width takes. `opensInto` names the room the panels fold into.
  - A glass `slider` is glazing too: the window rule and `bedroom-has-window` count it as a window.
  - Every door zone (the sweep, a bifold's folds, and the `door-approach` zones) stays in the room on its side of the door, the innermost room just past the door line. A zone deeper than a shallow closet ends at the closet's back wall instead of reaching into the room behind it. The resting strip ends where that room does along the wall, at its corner or where a closet traced inside it begins. Zones on an angled wall aren't trimmed.
- **fixtures**: built-ins furniture can't overlap: counters, stairs (`"stairs": "h"` or `"v"` draws treads), a hearth (`"style": "hearth"`), and plumbing, drawn with the usual plan symbols: `"style"` `toilet` (tank and bowl), `tub` (rim and basin), `shower` (an X), or `sink` (a counter with `basins` bowls, 1 by default, for a vanity or a kitchen sink). `back` names the wall a plumbing fixture backs onto (`north` by default), where a toilet's tank goes and toward which a sink's bowls sit. `rect` is `[x1, y1, x2, y2]`. A counter people sit at (a peninsula or island with an overhang) takes `counter: { "side": "west", "overhang": 10, "bottom": 34.5 }`: `rect` is the whole top, `side` is the compass side where the top runs past the cabinet, `overhang` is how far (house units), and `bottom` is the top's underside (34.5 in or 88 cm by default). Only the cabinet blocks furniture. The strip under the overhang counts as an overhead, so a stool tucks under it and a chair can't push back into it, and `counter-seats` seats stools at its edge. Tape the overhang: a photo or video can't tell a 2 in lip from a 10 in overhang.
- **openings**: drawn as dashed lines, no wall.
- **fans**: a ceiling fan at the room's center, or `at` a point. Drawn only.
- **jacks**: fixed utility points: outlets, water, gas, vents, controls. `kind` names an entry in `jackKinds`. `inUse` marks one something is plugged into. `id` and `name` let a rule point at one ("washer box").
- **grilles**: low return-air grilles: the wall line from `a` to `b` (house units, along the wall face), and `normal`, the direction into the room. The default grille rule keeps furniture out of the strip in front of each one, so trace every low return grille, not just the big ones. Ceiling and high-wall supply registers don't go here.
- **levels**: a step, a sunken room's edge, or a ramp's lip, as `{ "a": [x, y], "b": [x, y], "label": "step down" }` (traced coordinates). People walk over it, so it doesn't block routes, but `inside-walls` flags a piece standing across it. The viewer draws it dashed with its label.
- **overheads**: wall cabinets, shelves, and anything else that hangs over the floor: the wall line from `a` to `b` (traced coordinates), `depth` out from the wall, and `bottom`, its height above the floor. `normal` points into the room; without it, the side a room is on counts. The `overheads` rule uses them, and the viewer draws them as hatched strips.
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

Four kinds come built in, for what a photo audit finds besides outlets: `switch`, `control` (a keypad, intercom, or alarm panel), `thermostat`, and `grille` (a wall or floor register). A house's own `jackKinds` entry with the same key replaces the built-in one. The legend shows a built-in kind only when a jack on the plan uses it.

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
- `chairs` puts chairs around a table: one at each end and one per `every` along each long side, or with `round: true`, one per `every` of the circumference. The first `owned` are chairs you have. With `seats`, the table needs that many open spots and leaves the rest empty; without it, every spot needs room.
- `round: true` draws the piece as a circle (or an ellipse).
- `activities` names what the piece is used for (`["dinner"]`, `["lifting"]`). See [Activities](#activities).
- `access` keeps the floor in front of the piece clear for reaching into it: `true` for the house default depth (30 in or 76 cm), a number for a depth, or `{ "depth": 36, "name": "access" }`. The `access` rule checks it.
- `movable: true` marks a piece that gets pushed aside (an ottoman, a pouf). It may sit on open floor or in an access zone used at other times.
- `allowUnderWindow: true` lets the piece stand in front of a window.
- `mounted: { "bottom": 34 }` hangs the piece above the floor (a wall-mounted TV, a floating shelf, a bar top, a wall desk): a piece with a `height` under `bottom` may sit beneath it, it never blocks an `access` zone, and the `overheads` rule checks what stands under it. A wall-mounted TV with no `mounted` stands on the floor as far as the rules know, so give it one (with `bottom` at its lower edge) when the floor under it is used.
- `counter: { "overhang": 12 }` makes the piece's front edge a counter to sit at, with that much overhang for knees.
- `seat: "counter"` marks a stool that pulls up to a counter.
- `variants` change the size while a toggle is on: `{ "leaf": { "w": 78, "name": "with the leaf" } }`. The piece grows around its center.
- `onlyWith` names a toggle: the piece exists only while it's on.
- `height` is how tall the piece stands. The `overheads` and `door-swings-clear` rules use it, and the viewer shows it.
- Display only: `folded` (a dashed inner outline), `toBuy`, `est`, `note`, `fill`.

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

Options show as tabs in file order, labeled "Option A" and so on. Set `tab` to label one differently (`"tab": "Plan"`).

`mode` is `"plan"` (the default) or `"as-is"`. A plan is a layout someone might choose, and every rule's conflicts fail it. An as-is option is a record of the house as it stands (filmed, photographed, or walked): reality can't break physics, so a `physical` conflict there is a trace error ("physically impossible; the trace or a measurement is wrong"), and it still fails the option. Every other result becomes a finding: where the house falls short of the rules. Findings are drawn in a neutral outline, listed under "Findings" in `check`, and never fail the option. The viewer says the option is a record and that red means a trace error. `mode` isn't inherited through `extends`, so a plan that starts from a record is a plan. The placer always checks in plan mode.

A placement's `x` and `y` are its top-left corner at the catalog size, and `rot` is a multiple of 45. At 45, 135, 225, or 315, the piece is turned in the viewer, but the rules and the placer use the square around it (as wide as (w + d) / sqrt 2), and it faces the next quarter turn clockwise (45 faces as 90 would). That square blocks more floor than the piece does, so check a tight angled piece by eye. The placer tries only quarter turns. Optional fields:

- `label` overrides the catalog label for this piece.
- `tags` adds tags.
- `share` names a group of pieces used at different times (a mat and the rig that slides off it), so they may overlap.
- `activities` adds to the catalog's activities: what a screen is kept for ("family"), for the `distinct-screens` and `exists` rules, and when the piece is in use.
- `chairsOwned` overrides the catalog's owned chair count for this table, and `seats` its seat count.
- `height`, `allowUnderWindow`, `access`, and `movable` override the catalog's.
- `hidesWall: true` marks a piece that stood against a wall nobody could see behind (a bookcase in the photos, a bed against the wall). The viewer hatches that wall, `floorfit check` prints a note that the wall wasn't seen, and a `needs-outlet` warning for a piece on that wall adds "(the wall behind the X wasn't seen)", since an outlet may be there.

`uses` changes a room's use in this option, and `useNotes` adds a line under the room's name.

An option with `extends` starts from another option. It takes the base's text, then its own fields. `uses` and `useNotes` merge. Its placements are the base's, minus the ids in `remove` and in `add`, followed by `add` in order.

## Activities

```json
"activities": { "yoga": { "label": "Yoga" }, "lifting": { "label": "Dumbbells" }, "kidsGaming": { "label": "Kids gaming" }, "breakfast": {} },
"together": [ ["kidsGaming", "yoga"], ["kidsGaming", "lifting"] ]
```

Pieces and zones carry `activities`. `together` lists groups of activities that can happen at the same time. An activity always goes with itself, and two activities in no group together never happen at once.

Rules use this to let things share floor that are never used at the same time: open floor zones may overlap each other, and a `movable` piece may sit on a zone or in an access zone, when none of their activities happen together. A piece or zone with no activities counts as in use all the time. Furniture bodies never overlap.

## Toggles

```json
"toggles": [
  { "id": "leaf", "label": "Table leaf in" },
  { "id": "showJacks", "label": "Outlets", "default": true, "layer": "jacks" }
]
```

A toggle shows as a checkbox in the viewer. Without `layer`, it changes the layout through catalog `variants` and `onlyWith`, and `floorfit check --toggle ID` turns it on. With `layer`, it only shows or hides the jacks or the plan image. A URL like `layout.html?leaf` turns a toggle on.

## Rules

Every rule has a `kind`, and may have an `id`, a `severity` (`conflict`, `warning`, or `preference`), a `class`, and a `reason` that replaces the generated text. An option fails when any rule finds a conflict. `needs-outlet` and `chairs` are warnings unless set otherwise. The placer counts warnings and preferences against a spot, preferences less.

Three rules are on unless the house turns them off with `"defaultRules": { "windows": false, "access": false, "grilles": false }` or lists its own rule of that kind: `not-in-front-of-window` for every piece, `access`, and `fixture-clear` with `grilles: true`, which keeps every piece 12 in (30 cm) off each low return grille (a house's own `fixture-clear` rule with `grilles` replaces it).

Most rules pick pieces with a **selector**: `{ "tags": [...], "notTags": [...], "ids": [...], "types": [...], "activities": [...] }`. Every listed part must hold, and `tags` and `activities` match when the piece has any of them. A missing `pieces` selector means every piece. A missing `except`, `ignore`, or `allowOverlap` means none.

Results read `<piece label>: <reason>`, with the reason built from the house's own names and units.

Each rule kind has a class, which says what breaking it means. A rule's own `class` overrides its kind's.

- `physical`: something reality can't do. `inside-walls` (a piece through a wall or fixture, or across a step) and `no-overlap` (two solid pieces in one spot). A `no-overlap` result where one piece is open floor (a zone) is `fit` instead, and an `overheads` result for a piece taller than the cabinet it stands under is `physical`.
- `fit`: the room doesn't work well, though it can stand that way. `door-swings-clear` (a real door can be partly blocked), `door-approach`, `not-in-front-of-window`, `access`, `bedroom-has-window`, `clearance`, `open-footprint`, `near-fixture`, `on-fixture`, `fixture-clear`, `needs-outlet`, `reachable`, `routes`, `overheads`, `counter-seats`, `walkway`, and `chairs`.
- `preference`: the household's own rules. `faces`, `between`, `same-room`, `floor-only`, `room-allows`, `room-forbids`, `open-sides`, `in-room`, `one-per-room`, `distinct-screens`, `spread`, `exists`, `visible-from-door`, `same-across-options`, and `cluster`.

In a plan, every class blocks the same way. The classes matter in an option with `"mode": "as-is"` (see [Options](#options)).

### Fitting

| Kind | Parameters | Finds |
|---|---|---|
| `inside-walls` | `pieces`, `except` | A piece overlapping a wall or fixture, or standing across a level change. |
| `door-swings-clear` | `pieces`, `except`, `rests` (true), `doorstop` (4) | A piece in a door leaf's sweep or a bifold's folds, or standing where an open leaf rests against the wall, unless it's `doorstop` tall or less. `"rests": false` skips the resting spots. |
| `door-approach` | `depth` (36), `doors`, `pieces`, `except` | A piece within `depth` of either side of a doorway, in the room on that side. Zones don't count. |
| `not-in-front-of-window` | `pieces`, `except`, `depth` (24), `allowUnderWindow`, `sliders` (true) | A piece within `depth` of a window or a glass slider. Zones don't count, nor do pieces marked `allowUnderWindow` or selected by the rule's `allowUnderWindow`. `"sliders": false` leaves sliders out. |
| `no-overlap` | `pieces`, `except` | Two pieces overlapping, unless they share a `share` group, one fits under the other, or they're zones (or a zone and a movable piece) never used at the same time. |
| `clearance` | `pieces`, `ignore` | A piece's `clear` zones hitting a wall, a door swing, or another piece (except `ignore`, the catalog's `allowOverlap`, and zones never used at the same time). |
| `open-footprint` | `pieces`, `ignore` | A piece's `opens` footprint hitting a wall or a piece (zones, shared pieces, and `allowOverlap` are fine). |
| `walkway` | `pieces`, `width` | A band `width` wide around a piece crossing a wall, a door swing, or furniture. |
| `chairs` | `pieces` | A table's chair with no room (a warning), or a table with a seat count and fewer open spots. An open spot needs head room to stand up in and has to stay out of a counter seat's floor while both are in use. |
| `access` | `pieces`, `except`, `ignore` | Furniture standing in the floor in front of a piece with `access`, or that floor hitting a wall. People, walkways, open floor, and movable pieces used at other times may cross it. |
| `reachable` | `from`, `to`, `width` (28), `area`, `floor`, `ignore` | No path `width` wide from `from` to each of `to` (points as `{ "at": [x, y], "name": "..." }`) around walls, fixtures, low overheads, and furniture inside `area` ([x0, y0, x1, y1], default the whole floor). Zones are walked over. The pieces that alone close a path carry the conflict. |
| `routes` | `width` (30), `rooms` or `uses`, `ignore`, `reach`, `step` (3), `beds`, `seats` | No way `width` wide from each room's entry door to the room's other doors, both sides of each bed, each table, the front of each piece with `access`, and each seat. Tables count with their chairs, and low overheads count as walls. The walk has to come within `reach` (its width) of each one. The pieces that alone close a way carry the conflict. |
| `overheads` | `pieces`, `except`, `headClear`, `standUp` (12), `seats`, `zones`, `standOn` | A piece under an overhead (or a `mounted` piece) that isn't shorter than the overhead's bottom, and any place people stand up, sit, walk, or work out under an overhead lower than `headClear`: the room to stand up from a seat, chairs at tables and the room behind them, walkways, zones, clearance zones, and pieces `standOn` selects (a treadmill deck). Under a counter's overhang the message says it's too low to stand up or push a chair back under, since a counter top is no head strike. |
| `counter-seats` | `pieces`, `counters`, `reach` (4), `seated` (36), `every` (24), `kneeOverhang` | A counter seat not pulled up to a counter's edge, at a counter with less than `kneeOverhang` overhang, or with less than `seated` clear behind the edge (walls, door swings, furniture, and chairs at a table used at the same time). Counters are pieces with `counter` plus the floor's built-in `counter` fixtures (left out when `counters` picks by tag). |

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
| `bedroom-has-window` | `uses` (["bedroom"]) | A room of that use with no window on its edge: one is probably missing from the tracing. |
| `visible-from-door` | `pieces`, `except`, `min`, `max`, `door`, `rooms` or `uses` | A piece less than `min` (0 to 1) or more than `max` in view from its room's entry door (or `door`). |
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
| `fixture-clear` | `pieces`, `except`, `grilles: true` with `depth` (12), or `jacks` with `box` (12) | A piece within `depth` of a low return grille, or over a matching jack (`{ "inUse": true }`). Open floor zones and `mounted` pieces don't block a grille. |
| `needs-outlet` | `pieces`, `outlets`, `reach` (72), `standoff` (18), `wallMounted`, `via` | A warning when no outlet serves the piece. Pieces `wallMounted` selects need one on their own wall within `reach` of their edges. With `"via": "faces"`, a piece uses the wall of the screen it faces. Anything else needs one within `standoff` of an edge and `reach` along it. Only outlets in the piece's own room count. |

A jack selector is `{ "id": ..., "kinds": [...], "inUse": true }`.

### Across the house and the options

| Kind | Parameters | Finds |
|---|---|---|
| `distinct-screens` | `activity`, `notWith` | A screen kept for `activity` that a `faces` rule also uses for one of `notWith`. The reason may use `{with}`. |
| `spread` | `pieces`, `minRooms` | Selected pieces in fewer than `minRooms` rooms, across all floors. |
| `exists` | `select`, `blame` | No piece in the option matches `select`; the `blame` pieces carry the conflict. |
| `same-across-options` | `pieces` | A piece placed differently than in another option that has it. The reason may use `{option}`. |

## Fixture notes for `floorfit audit`

`floorfit audit house.json --fixtures notes.json` compares what you noted in the house against what's traced. A notes file is a JSON list, or an object whose first list value holds the entries (under any key). Each entry is one window, overhead, door, or point (an outlet, switch, control, thermostat, or grille):

```json
[
  { "kind": "window", "room": "Bedroom", "wall": "N", "from": "NW", "start": 40, "end": 100, "sill": 30 },
  { "kind": "overhead", "room": "kitchen", "wall": "W", "from": "NW", "start": 0, "end": 68, "bottom": 61, "depth": 12 },
  { "kind": "outlet", "room": "kitchen", "wall": "N", "from": "NE", "at": 15 },
  { "kind": "outlet", "room": "kitchen", "at": [120, 96], "label": "island, east face" },
  { "kind": "thermostat", "room": "Hall", "wall": "W", "from": "NW", "at": 30 },
  { "kind": "door", "id": "bedroomDoor", "type": "single", "hinge": "N", "opensInto": "Bedroom" },
  { "kind": "door", "room": "Bedroom", "wall": "E", "from": "NE", "start": 6, "end": 36, "type": "pocket" }
]
```

- `room` is a room id, name, or alias. `wall` is N, E, S, or W, and `from` is the corner the distances run from. `start` and `end` are measured along that wall's longest edge.
- A window needs `start` and `end`; `sill` and `head` are kept for reference. An overhead also has `bottom` and `depth`.
- A point is `at` (or `pos`) inches along its wall from `from`. One off the walls (an island outlet, a floor box) gives `at` as an `[x, y]` point in house units instead, and matches the nearest traced one of its kind in the room within 3 ft (90 cm). Each matches the traced `jacks` whose kind names it (a jack kind with "outlet" in it for an outlet; control, keypad, or intercom for a control), and a grille also matches the floor's `grilles` and jacks of a grille or vent kind.
- A free-text `kind` is read by its words, first match wins: duplex, outlet, or receptacle is an outlet; thermostat; switch or dimmer; keypad, intercom, control, or alarm is a control; grille or register. Anything else (a coax or phone jack) is skipped. An entry with no `kind` is a door when it has a door type, hinge, or swing, then a window when it has a `sill`, an overhead when it has a `bottom`, and an outlet otherwise.
- A door names its house-file `id`, or its `room`, `wall`, and span. `type` is `single`, `double`, `bifold` (or `accordion`), `slider`, `pocket`, or `opening`. `hinge` is the compass end the hinge is on, and `opensInto` the room the leaf swings or folds into. A bifold pair's hinge isn't compared. A door with nothing verified to compare is listed as unverified.
- The same fields with an `_in` suffix (`start_in`, `sill_in`, `bottom_in`), `from_corner`, `hinge_end` ("hinged at the north end"), and `swings_into` are read too.

An outlet up to 3 ft from the noted spot counts as the same outlet. Each entry comes back as `ok`, `off` (more than `--tolerance` off, 12 in or 30 cm by default, or a different bottom, depth, door type, hinge, or swing), `missing` (not traced), `unknown-room`, `unverified`, or `skipped` (no position, or one measured from a landmark like a doorway rather than a corner). Traced pieces inside one noted span are joined. One traced window that covers several noted ones is `off`: windows side by side are separate, with wall between them, so trace each one and note each one. `audit` exits 1 when anything is off, missing, or in a room the house file doesn't have.

Only walls running north-south or east-west are matched. A window or outlet on an angled wall comes back `missing` or `off`; check those by eye.

When the notes and the trace both came from the same photos and video, they share the same mistakes, so a match shows they agree, not that they're right. `audit` says so under its results. Pass `--independent` when the notes come from somewhere else (a tape measure, a plan with dimensions, or the person's own review), and the warning goes away.

## Labels

`labels` changes the viewer's wording: `footer` (a line under each plan), `sizes` (the sizes table's heading), `hint`, `legendChairs`, `chairOwned`, `legendFan`, `legendClearance`, `legendOpen`, `legendConflict`, `newOutlet`, `zone`, `grille`, `feedback`, `copied`, `copyByHand`, `notFilmed` (an unseen room's label), `unseen`, `level`, and `hiddenWall` (their legend entries), and for a record, `record` (the line under its title), `traceError`, and `finding`.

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
