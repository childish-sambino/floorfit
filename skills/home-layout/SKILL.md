---
name: home-layout
description: Lay out furniture in a home with floorfit. Gathers how the household uses each room, traces the floor plan into a house file, finds outlets, water, grilles, overheads, and door hinges in photos and video, turns every correction into a rule, then checks options, searches for spots with the placer, and builds a viewer to review. Use when someone is moving, rearranging rooms, deciding which room does what, or asks where a piece of furniture should go.
---

# Laying out a home with floorfit

The house lives in one JSON file (see floorfit's `docs/house-format.md`). Keep that file, the plan image, the photos, and the notes with the person's own records, never in floorfit's repo.

When running unattended (a background agent, an overnight run), don't stop to ask. Make the best call, mark it as a guess, keep going, and collect every open question in a "Questions" list at the end of the report.

## 1. Ask first, and ask a lot

A layout fails on the questions nobody asked. Before drawing anything, ask, in batches, and ask every member of the household, kids included:

- **Who and when.** Everyone in the home, their ages, and what each does in which room.
- **What happens at once.** Which activities happen at the same time, and with whom (a workout while the kids game, breakfast at the table and the counter, calls during school hours). Encode them as `activities` and `together` groups.
- **Work.** Where each adult works and takes calls now, and whether that's changing.
- **Walking in.** What each person wants to see when they walk into each room (the bed from the bedroom door, not the treadmill).
- **Wishes.** Spaces nobody has yet but someone wants: a reading nook, a craft corner, a place for homework.
- **Seasons.** Setups that come and go (a holiday tree, guests' air mattress, a summer project). Model each as a toggle.
- **Screens.** Every TV and monitor, and what each is for. Which activities can never share a screen because they happen at once.
- **Noise and privacy.** Calls, music practice, early risers, light sleepers. Which rooms need a door that closes.
- **Furniture.** Everything that's moving, measured: width, depth, height, and anything that opens, folds, or needs clearance (a sofa bed, a treadmill's zone behind it, a washer's door, the floor in front of drawers). Mark guesses as estimates and ask for a tape measure on the important ones.
- **Guests, pets, storage, and what's being bought.**
- **Fixed needs.** Heavy or jumping activities, a washer's hookups, a fridge's outlet.

Restate the answers as rules and read them back.

### As-is mode: recording a home as it stands

Sometimes the job is to record how a home is furnished now (someone else's place, a rental before move-out, the current home before a move), not to plan it. Then:

- Give the option `"mode": "as-is"`. Reality can't break physics, so in a record a `physical` conflict (two solid pieces in one spot, a piece through a wall or fixture or across a step, a piece taller than the cabinet over it) shows red as a trace error, and every other rule's result is a finding, drawn in a neutral outline.
- Keep the physical rules (`inside-walls`, `no-overlap`, `overheads`) and the fit rules and defaults (`door-swings-clear`, `door-approach`, `clearance`, `open-footprint`, `access`, the window and grille rules, and `routes`). Fit findings are facts about the room (the dresser does block the closet door).
- Drop the household's preferences: what faces what, which room may hold what, what should be hidden from a door. Nobody chose this layout against them.
- Title the option as a record, with the date it was filmed ("As filmed (Mar 3)").
- Place each piece where the video shows it. A piece standing against a wall nobody could see behind (a bookcase, a bed, a stacked dresser) gets `hidesWall: true`, so the viewer marks that wall and `check` says the wall wasn't seen instead of implying there's no outlet there.
- The record isn't done until `floorfit check` shows zero trace errors. Each one is a bug or a measurement error: re-measure from the frames, re-trace the wall or the piece, or ask the person. Never move a piece to a spot the video contradicts just to clear the red, and never leave red knowingly. If the engine itself is wrong, say so in the report.
- Findings are information for the person: where the house falls short of the rules as it stands. Report them; don't "fix" them by moving furniture away from where it really stands.

In plan mode (the default), nothing changes: every class of rule blocks.

## 2. Trace the plan

- Render the floor plan at a known scale and trace in its pixels: rooms, walls (leave gaps at doors), windows, doors, built-ins, stairs. Set each floor's `trace` scale and origin, and check one known room dimension against the plan's printed size.
- The plan's room sizes are interior dimensions. Walls on the plan are thick; trace their centerlines.
- Trace only the plan's thick lines as walls. A thin line across a gap is a curb, glass, or a threshold, so leave the gap open and write it as a door with `"kind": "opening"` (a doorless shower, a cased opening). Zoom in before closing any gap, since thin lines look like wall at full-plan scale.
- Every bedroom needs a window. If one has none, a window is missing from the trace.
- Write a glass slider as a door with `"kind": "slider"`. It counts as glazing, so the window rule keeps furniture out from in front of it; give that rule `"sliders": false` only when the person says it's fine to block it.
- A step or a sunken room's edge is a `levels` segment: walked over, drawn and labeled, and nothing may stand across it.
- A wall cut across a corner may be traced at its angle. Pieces can stand at 45 degrees (`rot` 45, 135, and so on), but the rules treat them as the square around them, so check those by eye.
- A wall-mounted TV, a floating shelf, or a wall desk is `mounted` with its `bottom` height, so what fits under it may stand there.
- A room nobody filmed still gets traced from the plan or sketch, left empty, and marked `unseen: true`. The viewer hatches it and labels it "not filmed", and the legend explains the hatch.

### When there's no floor plan

- Take the outline from the appraisal sketch (in the appraisal report or the county's records) or the survey. The sketch's exterior dimensions are the most reliable numbers you'll have.
- Take north from the survey: its bearings give the lot lines, and the house usually sits square to one of them. Don't assume the street side faces south.
- Place interior walls from the video, using furniture whose size you know as rulers (a measured bed, a 30 in range, an 80 in door, a 36 in counter). Note each wall's source.
- Say how far off each wall could be ("interior walls within about 6 in"), in the house file's summary and in the report.
- Sum the traced room areas and check them against the recorded living area (the sketch or the county record). More than about 5% apart means a room is too big or one is missing.

## 3. Audit the photos and video

### Frames

Pull stills with `floorfit frames walkthrough.mov -o frames/ --fps 6 --per 0.5`. It keeps the sharpest frame per half second as `t<seconds>.jpg`, turns phone video upright, and writes `sharpest.csv` and contact sheets labeled with the time. Skim the sheets, then open single frames to zoom in on handles, hinges, and outlet plates. 1 fps misses outlets and doors.

### Which way the camera faces

A frame of a blank wall is useless until you know which wall it is. Anchor on exterior windows and doors, which the trace places: the frame with the two bedroom windows faces that wall. Then follow the pan: turning left from a north-facing frame faces west next. Cross-check against the listing photos, which often show the same corner in better light. Write each frame's facing as you go ("t034.50: facing east, bed wall").

### What to record

Go through every listing photo and the frames, wall by wall:

- each outlet, switch, keypad or intercom, thermostat, water box, gas stub, and low grille or register, with the wall, its distance from a corner, its height, and the frame as `source`. Mark outlets with something plugged in as `inUse`. An outlet on an island or in the floor is a point, `at: [x, y]`. Trace each low return grille as a `grilles` segment at its real width, scaled from something of known size on the same wall (a 2.75 in outlet plate, a door), since the default grille rule keeps furniture off the strip in front of it.
- each window, with its span and sill height. A row of windows is that many windows: trace each as its own segment with the wall between them, and give each its own entry in the notes, never one span for the group. The wall between two windows is where a lamp, a speaker, or a narrow shelf can go, and one long segment hides it. Measure the gaps from a photo that faces the wall square on, scaling from the window widths.
- each overhead: wall cabinets, shelves, a range hood, anything hanging over the floor, with its span, depth, and bottom height.
- each counter someone might sit at (a peninsula, an island, a bar ledge): which side the top runs past the cabinet and how far. Write it as a fixture with `counter: { side, overhang }`, so stools tuck under it and chairs can't push back into it.
- each door, by type, since each takes a different clear zone:
  - a swinging door, single or double;
  - a bifold or accordion door, common on closets: write it as `"kind": "bifold"`, with `"pair": true` when two sets meet in the middle. Its folds need less clear floor than a swinging door of the same width, but they still need some;
  - a slider (glass or a closet slider), a pocket door, or an overhead garage door.

### What only a tape measure settles

Video and photos misjudge depth and height by inches, and some decisions turn on inches. In one house the video put a wall cabinet's bottom at 70 in and a peninsula's overhang at 1 to 2 in; a tape read 62 in and 10 in, which changed who hits the cabinet and whether stools fit at all. List the measurements a decision hinges on and ask the person to tape them:

- a counter's height and overhang where anyone might sit;
- the bottom of a cabinet or shelf over a table, a desk, or a walkway;
- an outlet's distance from the corner where a TV or desk goes;
- the floor-to-blade height of a ceiling fan over a workout space.

Tape measurements run from wall face to wall face, while the trace's lines are wall centers: add half of each wall's thickness before comparing. When a taped number disagrees with the trace, ask for the room's overall size, wall to wall both ways, before putting the whole difference on one feature. One house's living room read 4 in too wide and 6 in too short, and blaming the gap on the hearth made it 9 in too deep. Redraw the walls from the overall size, then place the features from their own measurements.

When reading tape photos back, find the tape's zero first. A hook hidden behind a baseboard or in a corner makes the reading unreliable, so say so rather than trusting it. If you can't tell which room or corner a photo shows, ask before using it.

### Which side the hinges are on

Verify every door's hinge side and swing direction in the frames, never from the plan's arcs. A wrong hinge moves every conflict near it. The cues:

- The hinge knuckles show on the side the door swings toward. Seeing knuckles from the hall means it opens into the hall.
- The strike plate is on the latch jamb, so the hinges are on the other jamb.
- An open leaf rests against the wall on its hinge side.
- Someone in the video pushing a door away or pulling it toward themselves shows which way it opens.

Write it as `opensInto` with `hinge` (the jamb, `a` or `b`) or `hand`. In the US, "right-hand door" means: stand on the side the door pushes away from you, and the hinges are on your right. Translate "left-hand" and "right-hand" from a person or a hardware listing straight into `hand`, with `opensInto` for the room it opens into (`"outside"` for an exterior door that swings out).

A door on a wall cut at 45 degrees (closets off a bath often are) goes in like any other: trace the angled wall, put `a` and `b` on its line, and give the hinge and `opensInto`. Trace every door the audit lists as `missing` before laying anything out. Never leave one out because its wall is angled or the plan is unclear, since the floor in front of it is exactly where a piece ends up blocking it.

### Notes files

Keep the notes next to the house file, in the property's `notes/` folder:

- `notes/fixtures-map.md`, for people to read: a table per room with the columns Wall, Item, Position, Height, Source, and Confidence, then a "Walls not seen" list for that room. "None found" and "not seen" are different, and only the second means ask.
- `notes/doors.json`, `notes/windows.json`, `notes/outlets.json`, and `notes/overheads.json`, in the audit format. `docs/house-format.md` lists their keys under "Fixture notes".

Then run `floorfit audit house.json --fixtures notes/*.json` and fix every missing or off item before laying anything out. Ask about any wall no frame shows.

The audit can be circular. When the trace and the notes came from the same frames, they share the same mistakes, so a clean audit only means they agree. `audit` warns about this. Pass `--independent` only when the notes came from a tape measure, a plan with dimensions, or the person's own review.

## 4. Write the rules

Three rules are on by default: no furniture in front of windows (mark a piece `allowUnderWindow` only when the person says so), clear access in front of drawers, shelves, and racks, and nothing within 12 in of a low return grille (a blocked return starves the system and gets loud). Then add the fitting rules (`inside-walls`, `door-swings-clear`, `door-approach`, `no-overlap`, `clearance`, `open-footprint`, `chairs`, `routes`, `overheads`) and the household's rules from step 1.

Give `routes` every room that has a door, except closets. A bedroom or office left out is a room nobody checked a way into.

Every time the person corrects a layout ("the sofa has to face the TV", "the treadmill can't be in the path from the door"), find the rule kind that would have caught it, add it, and confirm `floorfit check` now fails the layout they objected to. A correction that only moves one piece will come back in the next option.

## 5. Check, place, build

```sh
floorfit check house.json                       # every option, pass or fail, with reasons
floorfit place house.json --option A --piece treadmill --room bedroom --prefer hidden-from-door near-outlet --top 5
floorfit place house.json --option A --piece treadmill --room bedroom --free bed,dresser --prefer hidden-from-door
floorfit build house.json -o layout.html
floorfit shot house.json --option compare -o compare.png
```

Write each option's Works and Doesn't honestly, including the costs (a TV to buy, a new outlet). Ask the person to drag things in the viewer and send back Export feedback, then run `floorfit check --moves export.json`.

## 6. Review like someone standing in the room

Look at each screenshot and walk it: in the front door, to each bed, to each seat. Can you get past? Can you see the screen from the sofa? Does the bed have a side for each sleeper? Is anything heavy upstairs? Is there an outlet behind the TV? Fix what the rules missed, then add the rule.

## 7. Verify with someone who knows the house

Send the viewer to someone who has lived in or walked the house, and ask them to look for anything wrong: a wall in the wrong place, a door that opens the other way, a missing outlet, furniture that isn't there. Every correction becomes a fix in the house file or the notes. When it would apply to other houses too (a cue you misread, a fixture you didn't look for), also add a rule or a line to this skill.

## Lessons

- Beds go headboard to a wall, with both sides open. Not in a corner.
- Seats and active floors (a workout mat, a sim rig) face their screen. Check the direction, not just the room.
- Never assume a hallway or a doorway is usable floor.
- Heavy and high-impact things (weights, jumping workouts, a treadmill) stay on the ground floor slab.
- Outlets matter. A TV with no outlet on its wall means a new outlet or a cord across the room. Count only outlets on the room's own side of the wall.
- Leave a clear way through every door, not just the swing, and a 30" way to every bed side, seat, and table.
- Nobody stands up or walks under a cabinet lower than about 80".
