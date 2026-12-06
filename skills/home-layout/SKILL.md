---
name: home-layout
description: Lay out furniture in a home with floorfit. Gathers how the household uses each room, traces the floor plan into a house file, finds outlets, water, and grilles in photos and video, turns every correction into a rule, then checks options, searches for spots with the placer, and builds a viewer to review. Use when someone is moving, rearranging rooms, deciding which room does what, or asks where a piece of furniture should go.
---

# Laying out a home with floorfit

The house lives in one JSON file (see floorfit's `docs/house-format.md`). Keep that file, the plan image, and photos with the person's own records, never in floorfit's repo.

## 1. Ask first, and ask a lot

A layout fails on the questions nobody asked. Before drawing anything, ask, in batches:

- **Who and when.** Everyone in the home, their ages, and what each does in which room. Which activities happen at the same time, and with whom (a workout while the kids game, calls during school hours, guests on weekends).
- **Screens.** Every TV and monitor, and what each is for. Which activities can never share a screen because they happen at once.
- **Noise and privacy.** Calls, music practice, early risers, light sleepers. Which rooms need a door that closes.
- **Furniture.** Everything that's moving, measured: width, depth, height, and anything that opens, folds, or needs clearance (a sofa bed, a treadmill's zone behind it, a washer's door). Mark guesses as estimates and ask for a tape measure on the important ones.
- **Guests, pets, storage, and what's being bought.**
- **Fixed needs.** Heavy or jumping activities, a washer's hookups, a fridge's outlet.

Restate the answers as rules and read them back.

## 2. Trace the plan

- Render the floor plan at a known scale and trace in its pixels: rooms, walls (leave gaps at doors), windows, doors with their swing, built-ins, stairs. Set each floor's `trace` scale and origin, and check one known room dimension against the plan's printed size.
- The plan's room sizes are interior dimensions. Walls on the plan are thick; trace their centerlines.
- Check every door's swing and hinge side against photos. A wrong swing moves every conflict near it.

## 3. Find the outlets, water, and grilles

Go through every listing photo and any walkthrough video. For each outlet, water box, gas stub, vent, thermostat, and low return grille, record the wall, its distance from a corner, and the photo or video time as `source`. Mark outlets with something plugged in as `inUse`. Ask about any wall no photo shows: "no outlet found" and "no photo" are different.

## 4. Write the rules

Start from the fitting rules (`inside-walls`, `door-swings-clear`, `door-approach`, `no-overlap`, `clearance`, `open-footprint`, `walkway`, `chairs`), then add the household's rules from step 1. Every time the person corrects a layout ("the sofa has to face the TV", "the treadmill can't be in the path from the door"), find the rule kind that would have caught it, add it, and confirm `floorfit check` now fails the layout they objected to. A correction that only moves one piece will come back in the next option.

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
- Leave a clear way through every door, not just the swing.
