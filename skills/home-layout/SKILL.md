---
name: home-layout
description: Lay out furniture in a home with floorfit. Gathers how the household uses each room, traces the floor plan into a house file, finds outlets, water, grilles, overheads, and door hinges in photos and video, turns every correction into a rule, then checks options, searches for spots with the placer, and builds a viewer to review. Use when someone is moving, rearranging rooms, deciding which room does what, or asks where a piece of furniture should go.
---

# Laying out a home with floorfit

The house lives in one JSON file (see floorfit's `docs/house-format.md`). Keep that file, the plan image, and photos with the person's own records, never in floorfit's repo.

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

## 2. Trace the plan

- Render the floor plan at a known scale and trace in its pixels: rooms, walls (leave gaps at doors), windows, doors, built-ins, stairs. Set each floor's `trace` scale and origin, and check one known room dimension against the plan's printed size.
- The plan's room sizes are interior dimensions. Walls on the plan are thick; trace their centerlines.
- Every bedroom needs a window. If one has none, a window is missing from the trace.
- Verify every door's hinge side and swing direction from photos or video, not from the plan's arcs. Write it as `hinge` and `opensInto`. A wrong hinge moves every conflict near it.

## 3. Audit the photos and video

Sample walkthrough video at 6 fps or more and keep the sharpest frame per half second, scored by edge strength, not 1 fps. Then review each wall, and zoom in on handles, hinges, and outlet plates. 1 fps misses outlets and doors.

Go through every listing photo and the video frames, wall by wall. Record:

- each outlet, water box, gas stub, vent, thermostat, and low return grille, with the wall, its distance from a corner, and the photo or frame as `source`. Mark outlets with something plugged in as `inUse`.
- each window, with its span and sill height.
- each overhead: wall cabinets, shelves, a range hood, anything hanging over the floor, with its span, depth, and bottom height.
- each door: single, double, slider, or pocket, the hinge end, and the room it opens into.

Ask about any wall no photo shows: "none found" and "no photo" are different. After tracing, write the notes in the audit format and run `floorfit audit house.json --fixtures notes.json`. Fix every missing or off item before laying anything out.

## 4. Write the rules

Two rules are on by default: no furniture in front of windows (mark a piece `allowUnderWindow` only when the person says so) and clear access in front of drawers, shelves, and racks. Then add the fitting rules (`inside-walls`, `door-swings-clear`, `door-approach`, `no-overlap`, `clearance`, `open-footprint`, `chairs`, `routes`, `overheads`) and the household's rules from step 1.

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

## Lessons

- Beds go headboard to a wall, with both sides open. Not in a corner.
- Seats and active floors (a workout mat, a sim rig) face their screen. Check the direction, not just the room.
- Never assume a hallway or a doorway is usable floor.
- Heavy and high-impact things (weights, jumping workouts, a treadmill) stay on the ground floor slab.
- Outlets matter. A TV with no outlet on its wall means a new outlet or a cord across the room. Count only outlets on the room's own side of the wall.
- Leave a clear way through every door, not just the swing, and a 30" way to every bed side, seat, and table.
- Nobody stands up or walks under a cabinet lower than about 80".
