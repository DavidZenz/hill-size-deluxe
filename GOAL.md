# Hill Size Deluxe physics and game-rule parity

Match the physics and game rules of DOS Deluxe Ski Jump 2.10 at 70 Hz. Hill Size Deluxe uses independently designed hill layouts, graphics, and interface. The DOS measurements and replay traces serve as reference evidence.

## Jump mechanics

- Match the gate countdown and launch, the inrun and takeoff, both mouse buttons and signed mouse motion, wind and random state, ski and body angles, and landing preparation.
- Match first contact, disqualifications, all fall types, rebound, braking, and rollout through full stop. Compare distances, each of the five judge marks, discarded marks, and total points.
- Preserve the Finland K105 reference results of **109.25 m on tick 693** and **54.59 m on tick 529**. Exercise early, late, missed, and staggered takeoffs, both landing styles, and extreme wind and pitch inputs.

## Game rules and input

- Verify Practice, World Cup, and Team Cup against the DOS game. Cover player and team turns, round order, ranking and ties, disqualification, competition points, results, and saved competition progression.
- Match effective mouse and button samples at 70 Hz across browser render cadences. Verify replay recording and playback with deterministic input streams. Preserve the full browser input timeline and compare DOS exports for control sequences representable in the original replay format.
- Keep the Hill Size Deluxe hills playable and extendable. A clean landing and a fall on each course must replay deterministically through full stop.

## Verification and completion

Compare DOS and Hill Size Deluxe under the same initial conditions, random seed, terrain queries, and sampled controls. Report the first differing tick and field. Require exact results for the compared game state and numeric values, including binary32 values where available. Use independently designed hills for browser play and native terrain observations for the DOS comparisons.

The goal is complete when the physics, input, replay and game-rule regression cases match the DOS evidence, the Hill Size Deluxe roster passes replay validation, and the browser build passes its checks. Record verified coverage and open discrepancies in [the verification log](analysis/PROGRESS.md).
