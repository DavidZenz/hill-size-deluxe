# Finland K105 ski angles and takeoff extension

Ski orientation feeds the aerodynamic force calculation. Leg extension affects the impulse available during takeoff. The motion update reads these values from the preceding tick. The game then samples controls, selects animation targets and advances each joint towards its target. All offsets below are file positions in the original DSJ 2.10 `DSJ.EXE`. [Standalone animation](ski-animation.mjs) · [Jump integration](finland-jump.mjs)

| Data segment | Value | Original EXE evidence |
| --- | --- | --- |
| `52C4`, `52F0` | Individual ski pitch, radians | Ground targets at `0x2173B` and `0x2178B`. Airborne targets and rise/fall rates at `0x1B6B2–0x1B89D`. |
| `52C0`, `52EC` | Individual ski yaw, radians | Both receive the target `0.42 − pose/3` at `0x21558–0x215AC`. Landing preparation sets both targets to zero at `0x1A3B6–0x1A3E8`. An unprepared impact can set distinct per-ski targets. |
| `52B0` | First leg's current extension | Target and rate selected at `0x22125–0x2219D` from a template with 176-byte records. The target is scaled by 1.08. The joint step begins at `0x2248C`. |
| `4CB6` | Body scale consumed by the force update | Initialization writes 0.5 at `0x20A96`. Entering phase 4 writes 1 at `0x19DE3`. |
| `52AA`, `52AC` | Animation template number and elapsed seconds | Template selection at `0x22105`. The clock advances at `0x2247B`. The game resets it explicitly on selected transitions. |

The Finland example uses six animation templates. The table gives the first leg's base stance target before the 1.08 multiplier. Landing-specific routines can subsequently replace a target.

| Template | First observed tick | Base target | Rate per second |
| ---: | ---: | ---: | ---: |
| 1 | 2 | 0.7 | 0 |
| 2 | 65 | 0.8 | 1 |
| 3 | 79 | 0.5 | 1 |
| 4 | 336 | 1 | 3 |
| 5 | 349 | 1 | 3 |
| 6 | 672 | 0.9 | 0.3 |

Template 3 starts once template 2 has accumulated 0.2 seconds. At takeoff the game applies the current leg extension to the impulse before it advances the joint. On tick 336 this uses 0.5400000214576721 and leaves 0.5828571915626526 for the next tick. Template 6 keeps the preceding elapsed time until contact resets the clock. [Original tick samples](fixtures/finland-k105-example.csv)

When the first landing press arrives on the contact tick, template 6 overwrites the grounded pitch settings. The template call at `0x1A3B1` follows the ground-alignment call at `0x19D63`. It sets both pitch targets to zero at 0.1 rad/s. The 3 rad/s ground rate returns on the following tick. The left-only, right-only and simultaneous presses on tick 697 all exercise this order. [Landing regression](landing-timing.test.mjs)

Physical release can happen before the animation reaches the flight phase. The ground alignment call at `0x19D51–0x19D67` skips its writes when the airborne flag is set. Each ski continues toward its stored pitch target at its stored rate. If a takeoff press selects template 4 at or just before release, the current target can still be zero and the rate can still be 4 rad/s. With a press at tick 337, both skis have already reached their last grounded target of −0.105662 radians on tick 348. The target and pitch stay there on tick 349, then the flight phase selects new targets on tick 350. [Release snapshots](fixtures/finland-k105-release-pitch.csv) · [Regression test](takeoff-sweep.test.mjs)

The airborne pitch calculation queries the course surface one unit behind the jumper. When that point is above the jumper, its relative height determines the blend towards the surface slope. In free flight the other end of the blend is `(pose/4 + wobble + 0.2) × cos(previous yaw)`, with a separate wobble value for each ski. Landing preparation aims both skis at `surface angle × cos(previous yaw)`. Each pitch rises at 5 rad/s or falls at `0.25 + 10 × blend` rad/s, stopping at the target. The contact tick uses the grounded alignment rate of 3 rad/s. Stance targets at upright contact use `(0.6 + landing offset/2) × 1.08` and rate 2. [Recovered equations](ski-animation.mjs)

Run `node --test analysis/ski-animation.test.mjs` to advance the module from the initialized gate through first contact. The test supplies the game’s measured pose, wobble, phase, position and surface angle at the animation boundary. It compares both ski pitches, both yaws, leg extension, body scale, elapsed time and template on every tick from 2 through 693, including all six templates. All 5,536 comparisons agree exactly. [Regression test](ski-animation.test.mjs) · [Capture provenance](reference-jump.md)

Changing the takeoff to one button produces contact before the recorded landing input. At tick 529 the DOS game retains template 5 and leg extension 1.0800000429153442. It assigns fall type 4. The yaw penalty at `0x1A5C0` alone suffices to saturate the severity at 700. After the common draw with bound 10, the game draws the trailing ski’s perturbation, then the leading ski’s. Both magnitudes become positive for this fall type at `0x1A81F–0x1A86E`. Each yaw rate is `0.3 + 5 × target`. The two yaws advance from 0.5168440341949463 to 0.5761297345161438 and 0.5751407146453857 radians. Ground alignment still uses the preceding yaws during that tick. All eight animation fields matched 528 consecutive ticks in five independent DOS runs of this variant. [One-button fixture](fixtures/finland-k105-one-button.csv) · [Regression test](ski-animation.test.mjs)

The touchdown check uses the speed and angle of impact, landing offset, joint alignment, both ski yaws and both leg extensions. The extension calculation at `0x1B8B0–0x1BC19` uses each leg's bend relative to the local slope. It can shorten the trailing leg while leaving the leading leg's extension intact. Impact type 4 retains the active stance targets. Milder impacts can set new stance targets and still add a small signed yaw to each ski on the contact tick. These branches match the timing sweep. [Touchdown snapshots](fixtures/finland-k105-touchdown.ndjson) · [Sweep coverage](takeoff-sweep.md)

The same impact calculation runs on an unprepared landing. The missed takeoff reaches contact with the inrun template active. Short leg extension is the largest impact component and produces fall type 5. In the upward-pitch case, the existing yaw contributes 74.7163314819336 before the common average is added. The full calculation saturates the penalty at 700 and produces fall type 4. Flight controls can set joint targets before the result block overwrites pose. The joints advance once toward the impact targets, including the torso target lowered by the sum of the absolute yaw targets. [Unprepared touchdown snapshots](fixtures/finland-k105-stress-touchdown.ndjson)
