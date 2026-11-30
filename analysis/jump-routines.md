# Finland K105 jump routines in DSJ 2.10

The DOS executable advances the skier at a nominal 70 simulation steps per second. Each step advances motion, reads that step's control input and updates jump state. A mouse movement processed on one step can therefore influence the air forces on the following step. The constants and routines below are shared by hills. Finland supplies the terrain, takeoff location and other hill state that the routines read.

## Locating the code

All file offsets below refer to the original 168,128-byte `DSJ.EXE`, SHA-256 `4565152f18f3de25cae3fe220a2d19ce96744ba70b9b5c4eeb5ea5d338e65e30`. The DOS MZ image begins at file offset `0x36e0`. An image-relative address maps to `0x36e0 + 16 * segment + offset` before DOS adds its runtime load segment. The startup code at `0x25690` selects image-relative data segment `0x240d`. A `DS:` address in the tables is an offset in this data segment. Some globals live beyond the initialized file image.

The executable encodes floating-point instructions using Borland's emulator interrupts. At an instruction boundary, `CD 34` through `CD 3B` introduce x87 opcodes `D8` through `DF`. `CD 3C` supplies a segment override and an encoded opcode, and `CD 3D` waits for the FPU. I decoded the inline operands in 16-bit addressing mode and checked constants in the referring code segment. The far-call helpers at file offsets `0x26329`, `0x2632d`, `0x26332` and `0x26337` implement square root, sine, cosine and arctangent respectively. The latter three encode the Borland shortcuts EC, EE and F2. These are important wherever a disassembly appears to show unrelated integer instructions after an interrupt. [Segment-override encoding](https://www.delorie.com/djgpp/doc/rbinter/id/45/61.html) · [Borland shortcut table](https://fd.lod.bz/rbil/interrup/runtime/3e.html)

| File offset | Image-relative address | Evidence |
| --- | --- | --- |
| `0x1c8c2` | `0cb6:c682` | Increments the 32-bit counter at `DS:4c50`. Calls the wind update, motion integrator, input sampler and jump-state update in that order. The integration/input/update sequence repeats at `0x1c93b`, `0x1c9cf`, `0x1ca2a` and `0x1cc08`. |
| `0x20b91` | `1d21:02a1` | Loads the timestep, saves previous position and selects ground or air equations using byte `DS:5246`. Air equations start at `0x20f3f`. |
| `0x197b1` | `0cb6:9571` | Selects human, CPU or playback control input. The human branch calls both DOS mouse wrappers. |
| `0x199dd` | `0cb6:979d` | Updates the phase byte at `DS:4c6b`, button handling, pose, animation and result state. |
| `0x249ae` and `0x249cd` | `212c:000e` and `212c:002d` | DOS mouse services AX=0Bh (relative movement) and AX=03h (button bits and cursor position). |

`DS:14e0` has the initialized bytes `A1 0E 6A 3C` at file offset `0x28c90`, the binary32 representation of 1/70. It supplies the timestep to both the integrator and control update. `0x20966–0x20971` initializes mass at `DS:5290` to 60.

## Button and mouse behavior

The human control path stores left and right button bits at `DS:4616` and `DS:4617`, relative X at `DS:4612` and relative Y at `DS:4614`. A release latch at `DS:461a` can suppress both button bits until both buttons have come up. The input sampler clamps signed vertical counts to −128 through 127 at `0x1982d–0x19846`. A separate playback branch bypasses this input path.

| Original condition | Effect |
| --- | --- |
| Phase 1, tick at least 65, left button down, signed countdown `DS:4c55` nonnegative | Enters phase 2 and initializes ground speed to 1.0. See `0x19c74–0x19cf8`. |
| Phase 2, inrun counter `DS:5d1c` greater than 20 and both buttons released | Arms takeoff by entering phase 3. See `0x19d68–0x19da2`. |
| Phase 3, either button down | Starts phase 4. Each held button contributes to the takeoff impulse while the jumper is still before the table edge. See `0x19da3–0x19efe`. |
| Phase 5 with airborne flag set | Enters phase 6. Releasing both buttons arms landing by entering phase 7. Either button in phase 7 starts phase 8. See `0x19f90–0x19fdc` and `0x1a348–0x1a374`. |

At file offset `0x19e28`, phase 4 compares position `DS:5248` with the edge coordinate `DS:457e`. While position is smaller, it computes the following contribution. Names describe how the fields are used. The term `animationParameter` represents float `DS:52b0`.

```text
buttonCount = left + right
impulse = f32(buttonCount * 1275 * dt *
              cos(((animationParameter / 1.08 - 0.5) / 0.5) * (pi / 2)))
DS:4c67 = f32(DS:4c67 + buttonCount * dt / 2)
DS:4c84 = f32(DS:4c84 - sin(surfaceAngle) * impulse)
DS:4c88 = f32(DS:4c88 + cos(surfaceAngle) * impulse)
```

The game stores the impulse at `DS:4c80`. The two accumulators influence the release velocity at `0x2134e–0x213cd`, where each is divided by mass and then reset. A single button starts a takeoff and supplies half the contribution of two buttons for the same step and animation parameter.

In phases 6 and 7, file offsets `0x1a173–0x1a18d` update float `DS:4c6c` with `f32(pose − signedMouseY * dt * 1.5)`. Here 1.5 is the binary32 constant at file offset `0x198b5`. The random decision at `0x1a203` can add `(7 − cos(windAngle) * windSpeed) * dt / 10` and store the result again. Other random decisions in this block update four separate pose components. The code clamps `DS:4c6c` to ±0.6 at `0x1a2fb–0x1a342` and then uses it to update the skier's articulated pose. On entering phase 8 it writes 0.75 to the same field.

## Airborne integration

[Standalone JavaScript function](airborne.mjs) · [Executable tests](airborne.test.mjs)

The reconstruction covers the branch between file offsets `0x20f3f` and `0x211da`, ending before the hill-contact test. The game calculates the horizontal air-relative velocity as `vx − windSpeed * cos(windAngle)`. It calculates the airflow angle using a one-argument arctangent of the velocity ratio, falling back to π/2 when the horizontal difference has magnitude at most 0.0001. Airspeed is the Euclidean length of that relative vector.

Three signed force magnitudes represent the body and two other surfaces. Their angular inputs are `0.35 + pose` and the two float fields at `DS:52c4` and `DS:52f0`. Each force is proportional to airspeed squared and to the sine of the sum of its own angle and the airflow angle. The body multiplier is `1.1 * bodyScale * 0.53`, and each other surface uses 0.139284. The game sums the absolute magnitudes of each vertical and horizontal projection, then adds `0.1166 * vy²` and `0.1166 * vx²` respectively. Upward force is capped at weight. The component-specific additions use the skier's own velocity.

The updated vertical velocity is positive downward. Height increases upward. The integrator first updates the two velocities, stores them as binary32, and uses the stored values to advance position. The standalone function applies explicit binary32 rounding at each original single-precision store. JavaScript evaluates intermediate arithmetic and trigonometry in binary64 while the original uses the x87 API and some 80-bit constants. Exact agreement over every supported state requires differential testing.

With the original Finland K105 replay, the standalone function reproduces all **343 consecutive airborne steps** from tick 349 through tick 692. The test seeds X, height and both velocity components at tick 349, uses the original wind, pose and surface angles at their respective points in the update, and carries its own kinematic state through the remaining ticks. On every step its position, height, two velocities and five force outputs match the binary32 fields captured from the executable. This gives 3,087 exact comparisons. The final contact transition is outside the scope of the air-only function. Reproduce the comparison with `node --test analysis/airborne.test.mjs`. [Reference capture](fixtures/finland-k105-example.csv)

| Quantity | DOS field | Quantity | DOS field |
| --- | --- | --- | --- |
| Horizontal position | `5248` | Height | `5250` |
| Horizontal velocity | `5254` | Downward velocity | `5258` |
| Timestep | `14e0` | Mass | `5290` |
| Wind speed | `4ccc` | Wind angle | `4cd0` |
| Body control | `4c6c` | Body force scale | `4cb6` |
| First surface angle | `52c4` | Second surface angle | `52f0` |
| Airflow angle | `426a` | Airspeed | `426e` |
| Body force | `5274` | Other two forces | `5278`, `527c` |
| Upward force | `5280` | Horizontal drag | `5284` |

## Ground branch and contact

Ground movement occupies `0x20bcc–0x20f3c`. It sets the track direction to the negative of the surface angle and substitutes 0.0001 for zero speed. The friction coefficient comes from `DS:4566` before the table edge or `DS:45d4` beyond it. The code loads the following quantities, with `h0` at `DS:5288`, initial speed `v0` at `DS:528c`, loss at `DS:5294` and current speed at `DS:525c`. This transcription omits intermediate single-precision stores.

```text
angle = -surfaceAngle
u = max(0, speed - 0.2 * windSpeed * cos(windAngle) * cos(angle))
loss += abs(speed * dt * (friction * mass * 9.81 * cos(angle) +
                          0.583 * bodyScale * u²))
available = mass * 9.81 * (h0 - height) + 0.5 * mass * v0²
loss = min(loss, available)
speed = sqrt(abs(2 * (mass * 9.81 * h0 + 0.5 * mass * v0²
                       - loss - mass * 9.81 * height) / mass))
```

Animation states 8, 9 and 100 add another loss term before the cap, with friction multipliers 10, 20 and 10 respectively. The original sets the Finland friction fields to binary32 0.02 on the ramp and 0.05 on the landing hill at `0x23d37` and `0x23eff`. At `0x20e72` the game derives downward and horizontal components from the updated speed, advances X, and samples height from the hill unless it just crossed the table edge. The X step uses the unrounded product of speed and the cosine of the track direction. At a crossing the routine carries the previous height into flight.

Ground contact begins at `0x211dc`, comparing height with the profile selected by position relative to the takeoff edge. The terrain routines are file `0x23770` before or at the edge and `0x238ce` beyond the edge. At first landing, the routine records the incident velocity magnitude and angle relative to the previous terrain tangent, snaps height to the current terrain, and projects incident speed along the tangent for the rollout. On release, `0x2134e–0x213cd` applies the two accumulated button impulse components to velocity once and clears them. At the end of each physics tick, `0x213ce–0x213e0` refreshes the tangent at the new position.

The [standalone motion step](inrun.mjs) initializes the player at the gate with X=10, height=210, zero speed and mass=60. Starting there, it matches 15 original fields on **every one of 691 ticks**, from tick 3 through the first contact at tick 693. These cover X, height, both velocities, previous ground X, surface angle, airborne flag, speed, starting height and speed, energy loss, both impulse accumulators and the incident speed and angle. The component test supplies wind, pose, two surface angles, body scale and button/animation inputs from the reference and carries position, velocity, energy loss and takeoff impulse through the simulation. It checks the original’s release at tick 349, where horizontal velocity is 21.559783935546875 and downward velocity is −2.897777795791626. At contact the incident speed is 24.80856704711914 and the incident angle relative to the surface is 0.2302575707435608 radians. Use `node --test analysis/inrun.test.mjs` to reproduce the comparison. [Motion tests](inrun.test.mjs) · [Original replay capture](fixtures/finland-k105-example.csv)

At touch-down on tick 693, X is 144.60879516601562 and `DS:4c8e` is 0.3142857253551483. At `0x1aab3–0x1ab22` the game measures slope arc length from the lip to the stored single-precision difference between those fields, using the midpoint rule at `0x23fa0` with a binary32 horizontal step of 0.1 and a shortened final segment. It truncates the arc length to cents, then truncates that value to a half-meter multiple for scoring. The original RAM fields agree with the reconstructed result, 109.25 m at `DS:523e` and 109.0 m at `DS:5242`. [Finland geometry and measurement](finland-data.md)
