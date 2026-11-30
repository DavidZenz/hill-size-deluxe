# Finland K105 standalone physics recovery

The standalone JavaScript simulation reproduces the bundled Finland K105 jump from the stationary gate to first ground contact. It reads the initial wind, random seed and timed controls from `EXAMPLE.RPL`. It calculates the inrun, takeoff impulse, ski angles, body scale, flight, landing offset and measured distance. The DOS executable runs separately to produce the comparison data. [Jump simulation](finland-jump.mjs) · [Replay format](replay-format.md)

## What matches the original

| Component | Comparison against the executable |
| --- | --- |
| Whole jump | At all 692 captured ticks from 2 through 693, position, velocity, ski angles and body scale match exactly. Across the tested state, forces, wind, controls and distances, 30,091 numeric comparisons passed. Chrome also matched the ten checked trajectory and animation fields at all 692 ticks. [End-to-end test](finland-jump.test.mjs) |
| Takeoff input | Both buttons held for 13 ticks produce a 109.25 m jump. Holding only the left button for those same ticks produces 54.59 m in DOS and the standalone simulation. Both jumps leave the ramp at tick 349. On the one-button run, all 5,808 packed trajectory and distance values from the gate to contact match the DOS digest. [Original captures and reproduction](reference-jump.md) |
| Finland geometry | The standalone hill matched all 359 distinct terrain-cache coordinates in the saved fixture and 347 approach samples for both height and angle. [Geometry and offsets](finland-data.md) |
| Airborne motion | Starting at tick 349, the integrator carried forward its own position and velocity through tick 692. At each of 343 consecutive steps, four kinematic values and five force values matched the original binary32 values exactly. This test supplies captured wind, pose, surface angles and body scale. [Integrator](airborne.mjs) · [Jump routines](jump-routines.md) |
| Wind and mouse control together with motion | For all 322 free-flight steps from tick 349 to 671, the rewrite carried forward the wind vector, random seed, body pose, four wobble values, position and velocity. All 14 compared outputs matched at every step. The test supplied the sampled mouse motion and the original surface angles and body scale. [Integrated comparison](finland-flight.test.mjs) |
| Landing distance | Given the original contact position and landing offset at tick 693, the standalone slope-length calculation returned 109.25 m and the separate 109.0 m used for points. Both matched the running game's memory. [Distance calculation](finland-k105.mjs) |

The original reference contains 699 consecutive ticks from two independent executions of Replay Studio. The end-to-end test starts from the game's initialization, advances until the simulated hill contact, and reads the reference only for assertions. For the one-button experiment the replay still contains the display text “109.25” and the original last motion tick of 693. The new contact occurs at tick 529. [Recorded states](fixtures/finland-k105-example.csv) · [One-button checkpoints](fixtures/finland-k105-one-button.csv)

Run these commands from the game directory. The tests use the saved fixture and need only Node.js.

```sh
node --test analysis/*.test.mjs
node analysis/verify-finland-geometry.mjs
```

## Tick order, wind and steering

The DOS loop increments its tick, updates wind, integrates the jumper's motion, samples input, then updates the jump and animation state. Movement of the mouse on one tick can change aerodynamic forces on the following tick. The stored timestep is binary32 `0.014285714365541935`, the nearest single-precision value to 1/70 second. [Routine map](jump-routines.md)

The left button starts the inrun at tick 65. Starting at tick 336, each held button contributes `1275 × dt × cos(((extension/1.08 − 0.5)/0.5) × π/2)` per tick while the jumper is before the lip. The impulse points perpendicular to the local ramp. The game accumulates horizontal and upward components, then divides by the mass of 60 when it applies them to release velocity. Two buttons give an upward release speed of 2.897778 game units/s in this replay. One gives 0.353231 with the same input timing. [Ground-motion and impulse routines](jump-routines.md)

Starting the takeoff changes the body-force multiplier from 0.5 to 1. In free flight, vertical mouse movement changes body pose. Each ski aims at `(0.2 + pose/4 + its wobble) × cos(previous yaw)`, with a blend toward the slope when the ski approaches the surface. The game limits how far each ski angle can move in one tick. These updated angles and the body multiplier feed the next tick's aerodynamic force calculation. [Animation data and angle equations](ski-animation.md)

The wind routine at executable file offset `0x194df` tests the rounded product of tick, timestep and 70 modulo 10. On the recovered jump timeline it advances the wind once every ten ticks. It draws five integers for the vertical component, then five for the horizontal component. The helper at `0x1dcfc` returns each five-draw average scaled to approximately −1 to +1. The routine computes magnitude and direction before damping the stored components when the magnitude exceeds 3.8. The replay exercised wind speeds of approximately 1.96–2.54, leaving the high-wind branch to validate independently. [Wind update](wind.mjs)

At `0x1a173` the phase 6/7 control code subtracts signed vertical mouse motion × timestep × 1.5 from the pose and stores the result as a single. The following draws can damp or perturb the four wobble values, and a bounded draw of 1 out of 30 adds a wind-dependent change to the pose. The pose is finally clamped to ±0.6. At `0x27515` the game advances its shared unsigned 32-bit seed with multiplier `0x08088405` and increment 1. At `0x274b8` it obtains a bounded integer from the high half of the seed times the bound. The integrated test carries one seed through both the wind and control routines in their original order. [Flight controls](flight-controls.mjs) · [Random generator](game-random.mjs)

## Ghidra and REA

On this Mac, Homebrew installed Ghidra 12.2 and OpenJDK 25.0.5.1. The existing Codex REA registration now sets `GHIDRA_INSTALL_DIR=/opt/homebrew/opt/ghidra/libexec` and `JAVA_HOME=/opt/homebrew/opt/openjdk@25/libexec/openjdk.jdk/Contents/Home`. A fresh REA 6.10.1 MCP process launched from that registration imported the original executable and returned disassembly and pseudocode. The previously running Codex MCP process still held its old environment when checked. Reconnecting REA or restarting Codex loads the saved settings for that process. [Homebrew Ghidra package](https://formulae.brew.sh/formula/ghidra)

Ghidra identified `x86:LE:16:Real Mode` and verified the 154,080-byte load module, 3,503 relocation entries and entry at linear `0x10038`. DSJ.EXE SHA-256 is `4565152f18f3de25cae3fe220a2d19ce96744ba70b9b5c4eeb5ea5d338e65e30`. In this REA import, an executable module file offset maps to linear address `fileOffset - 0x36e0 + 0x10000`. Ghidra recognized the input sampler at file offset `0x197b1` and the hill dispatch found at `0x16659`. It did not automatically define the integrator at `0x20b91`. The floating-point reconstruction uses the Borland inline interrupt encoding and was checked against DOS memory.

The compressed REA snapshot contains 13 evidence records. To reuse it, decompress it to a local file and pass that path to REA's `open_binary` with the original DSJ.EXE and provider `ghidra`. The full load-image evidence ID is `ev_053ad2372c37282542a94dd597512a3c39cb026ac4fc3e9c19a780847cc5bbdb`. The human-input sampler is `ev_f6ccf73869152bb7a7191abede6174c306b91d8d7ad114bdffe9760636e54933`. [REA snapshot](evidence/rea-ghidra.snapshot.json.gz)

In a fresh session, Ghidra decoded `IMUL AX,AX,0x4fb` at linear address `0x26779` (EXE file offset `0x19e59`). The preceding instructions read and add the right and left button counts. The supplementary evidence also contains the loaded bytes for the body-scale write, initial tick counter, and joint-update entry. [Five Ghidra evidence records](evidence/finland-takeoff-ghidra.json.gz)

## Standalone entry points and coverage

`playFinlandReplay(replayBytes)` yields one simulated state per tick and finishes at first contact or a gate timeout. For sampled player input, initialize with `createFinlandJump(wind)` and call `stepFinlandJump(state, { left, right, motionY })` once per 70 Hz simulation tick. Positive vertical mouse counts lower the free-flight pose. Use the contact state and the seed from `evaluateFinlandJudging` to initialize `startFinlandRollout`, then call `stepFinlandRollout` until the status is `stopped`. The progress log lists the verified weather, takeoff timing, rollout and judging cases. [Jump entry points](finland-jump.mjs) · [Rollout verification](PROGRESS.md#checkpoint-2--finland-k105-rollout)
