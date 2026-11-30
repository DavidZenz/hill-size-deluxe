# Finland K105 replay reference

The [reference CSV](fixtures/finland-k105-example.csv) contains 699 consecutive simulation ticks from the original `DSJ.EXE` playing `EXAMPLE.RPL` in Replay Studio. Each row's 79 values occurred together in two fresh runs of the game. The values come directly from guest DOS memory. They are suitable for comparing a standalone physics update with the original without estimating positions from screen pixels.

## Observed jump

| Replay tick | Phase byte | Airborne byte | Horizontal position | Height | Observation |
| ---: | ---: | ---: | ---: | ---: | --- |
| 2 | 1 | 0 | 10.0000 | 210.0000 | Initial sampled state, both velocities zero |
| 85 | 3 | 0 | 10.3712 | 209.5917 | Moving on the inrun |
| 336 | 4 | 0 | 48.6755 | 178.6639 | Takeoff phase begins |
| 348 | 4 | 0 | 52.2282 | 178.0719 | Last grounded tick before flight |
| 349 | 7 | 1 | 52.5229 | 178.0719 | First airborne tick |
| 500 | 7 | 1 | 96.3630 | 166.3054 | Flight, horizontal velocity 19.18625 and downward velocity 12.22546 |
| 672 | 8 | 1 | 139.9932 | 126.3721 | Landing sequence begins in the air |
| 693 | 11 | 0 | 144.6088 | 120.5840 | Back on the hill, distance 109.25 m, scoring distance 109 m |

All 699 rows contain a binary32 step of 0.014285714365541935 seconds (1/70 rounded to binary32) and mass 60. `x` and `height` are game coordinates. `vy_down` increases downward. `terrain_x` and `terrain_y` are the most recent cached terrain-function argument and result, which also change during drawing. A grounded transition, displayed jump distance and horizontal world coordinate measure different things.

The [capture script](reference-capture.cjs) maps every column to its data-segment offset and numeric type. Fields beginning with `p` or `f` retain their hex offsets as names. The standalone tests read this fixture directly. The [replay loader](replay-format.md) independently recovers the wind state, seed and 2,097 observed control values from the original replay file.

## Reproducing the capture

Use the `dist` directory from npm package `emulators@8.5.3` and Node.js. The script uses the package's local DOSBox WebAssembly backend, mounts copies of the four original files in virtual memory, and chooses the English language, Replay Studio and bundled example with emulated mouse clicks. The DOSBox configuration uses 40,000 CPU cycles and disables sound output. The script requests fresh guest snapshots every 8 ms of host time. The exported `tick` is the game's counter. One host poll may occur during a partial update.

```sh
node analysis/reference-capture.cjs /path/to/emulators/dist /tmp/finland-a.csv
node analysis/reference-capture.cjs /path/to/emulators/dist /tmp/finland-b.csv
python3 analysis/reference-consensus.py /tmp/finland-a.csv /tmp/finland-b.csv /tmp/finland-verified.csv
node analysis/verify-finland-geometry.mjs /tmp/finland-verified.csv
```

The [consensus script](reference-consensus.py) requires a matching full vector for every tick from 2 through 700 inclusive. It prefers a sample observed while the renderer had control, after the simulation state update. Fields such as the terrain cache can have several valid values within a tick. Two fresh captures can therefore yield different cached terrain coordinates even when the jump trajectory agrees. Comparing phase, positions, velocities, forces, distance and deterministic random state by tick is more informative than comparing CSV file hashes across new recordings.

The checked-in CSV has SHA-256 `7eb0bf56e33d72001367f66a209c8a7ae875a2262dcc3df71c61b94cc10976b2`. The original replay has SHA-256 `c608c15b91fcbb3a47e09ebd8409064588a3ccbd924d814f2370a920ffb4ac4d`. Coverage is one shipped DOS replay under fixed emulation settings. Separate live-input jumps are needed to establish input sampling behavior and explore other outcomes.

## One-button takeoff experiment

The [one-button checkpoints](fixtures/finland-k105-one-button.csv) come from the same Finland recording, with the right button released for the 13 recorded takeoff ticks (336–348). The left button, vertical mouse movements, wind and random seed match the bundled replay. The capture script mounts the modified replay only inside the emulator. Its SHA-256 is `d2bc69f0b9b2cf0d030aec3f7bf12daa1d623a84e995e2d1ddfe43ef8e5327db`. The on-disk original retains its checksum.

| Value measured in the running DOS game | Bundled two-button takeoff | Left-button-only takeoff |
| --- | ---: | ---: |
| First airborne tick | 349 | 349 |
| Horizontal velocity at release | 21.559783935546875 | 21.092876434326172 |
| Downward velocity at release | −2.897777795791626 | −0.3532314598560333 |
| First ground contact tick | 693 | 529 |
| First contact x | 144.60879516601562 | 102.85166931152344 |
| Measured jump | 109.25 m | 54.59 m |
| Distance used for scoring | 109 m | 54.5 m |

The variant retains the original display text in its replay header. The game independently computes 54.59 m when the altered jump lands. The one-button jump reaches the ground before the recording's scheduled landing-button press at tick 672. It enters phase 12 at tick 542. The compact fixture includes both sides of the phase and contact transitions.

Two separate pairs of DOS runs agreed at every tick from **2 through 529 inclusive**. For the trajectory digest, serialize each tick's fields as eleven little-endian IEEE-754 binary32 values in this order: `x, height, vx, vy_down, angle1, angle2, body_scale, pose, phase, distance, scoring_distance`. Concatenate the 528 rows in tick order, omitting tick numbers, headers and separators. The resulting 23,232 bytes have SHA-256 `9583d10adc42e6fe167cbb904b147083c65804e95810693261deff035662f9df`. This checks 5,808 original state values from initialization through first contact.

```sh
node analysis/reference-capture.cjs /path/to/emulators/dist /tmp/left-a.csv --one-button
node analysis/reference-capture.cjs /path/to/emulators/dist /tmp/left-b.csv --one-button
python3 analysis/reference-consensus.py /tmp/left-a.csv /tmp/left-b.csv /tmp/left-checkpoints.csv --one-button
```

To simulate these controls in JavaScript, pass the result of `makeSingleButtonTakeoffProbe(originalBytes)` to `decodeReplay`. Both functions are exported by the [replay module](replay.mjs).

The [timing sweep](takeoff-sweep.md) changes the initial takeoff press in one-tick increments and compares simultaneous and left-first staggered presses against DOS.
