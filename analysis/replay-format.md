# DOS replay controls and initial conditions

The [standalone replay reader](replay.mjs) accepts the 1,222-byte `//DSJ_v2.00//` format used by DSJ 2.10. It recovers the initial wind and random seed, the hill and snow selectors, the displayed length, and the three control values the game feeds to its jump update on each tick. It runs in JavaScript using only the replay bytes.

## File layout

The file contains a 13-byte signature followed by a 1,205-byte payload. Both are stored with the same running byte transform. The last four bytes are the unsigned little-endian checksum. In the supplied replay that value is `0x0693e062`.

The loader at executable file offset `0x1db94` initializes its reader with seed `0x26b51b17`, checks the signature, reads the fixed-size payload, and validates the trailer. The byte reader at `0x2033f` uses the game's 32-bit random generator. It subtracts the next random byte modulo 256, adds the original stored byte to the generator state, and draws twice to update its checksum. The restore routine at `0x1d64e` loads the simulation seed and initial wind from the decoded payload. Byte decoding and subsequent simulation each use their own seed. [Random generator](game-random.mjs)

| Decoded payload offset | Type | Use |
| --- | --- | --- |
| `0x000–0x01f` | Eight little-endian binary32 values | Initial wind state. The first five values are Cartesian x and y, variation, magnitude and direction. The last three are exposed in file order. |
| `0x020` | Unsigned byte | Hill ID, 1 for Finland K105. |
| `0x025` | Length-prefixed text, up to six bytes | Stored display length, `109.25` for the bundled example. |
| `0x02c` | Unsigned little-endian 32-bit integer | Initial simulation PRNG state, `0x2b19081c` for the example. |
| `0x030–0x448` | Signed bytes | Relative vertical mouse movement from the first through the last motion tick, inclusive. |
| `0x449` | Unsigned byte | Snow intensity. A live Practice capture stored 229. |
| `0x44a, 0x44e, 0x452` | Signed little-endian 32-bit ticks | Initial left press, start of the 20-tick takeoff input window, start of recorded vertical motion. |
| `0x456–0x469` | 20 unsigned bytes | Number of pressed buttons at each takeoff tick. Replay interprets one as left, two as both. |
| `0x46a, 0x46e` | Signed little-endian 32-bit ticks | Additional one-tick left and right landing presses. Zero disables the respective press. |
| `0x472` | Signed little-endian 32-bit tick | End of the interval in which the replay supplies vertical mouse motion. |

At `0x1d80d` the original input reader first clears both buttons, handles the start pulse, then the takeoff window. Finally it applies the two optional landing pulses. Vertical motion outside the recorded interval is zero. A zero start tick denotes no recorded motion. The writer can still store first contact as the end tick, so the decoder preserves that endpoint and supplies neutral movement. Original mouse hardware event times and the identity of a single button pressed during the takeoff window cannot be inferred from this representation. Numeric offsets refer to the unmodified executable identified in the [recovery report](finland-recovery.md).

## Run against the original sample

```js
import { decodeReplay } from './analysis/replay.mjs';

const replay = decodeReplay(await file.arrayBuffer());
const initialWind = replay.wind;
const input = replay.inputAt(349); // left=0, right=0, motionY=-1
```

The [tests](replay.test.mjs) compare all 2,097 decoded button and motion values at ticks 2–700 with the values read from the running game. They also compare the restored seed and five initial wind fields and exercise checksum failure on a damaged replay. This evidence covers the supplied Finland jump. Other replay versions and unusually long motion intervals require separate fixtures.

## Exporting a browser recording for DOS comparison

`encodeDosReplayFromFixedTicks` converts the 70 Hz JSON recording into a v2.00 `.RPL`. Frame 1 corresponds to DOS tick 2. Supply the starting wind, its three auxiliary values and RNG seed, the hill ID, and the start tick of the 20-tick takeoff window. The encoder writes a new payload with a checksum.

```js
import { decodeReplay, encodeDosReplayFromFixedTicks } from './analysis/replay.mjs';

const { hillId, wind, windTail, takeoffTick, snow } = decodeReplay(await referenceFile.arrayBuffer());
const bytes = encodeDosReplayFromFixedTicks(recording, { hillId, wind, windTail, takeoffTick, snow });
```

The DOS file stores the sampled left and right button state and signed vertical movement. The JSON keeps raw horizontal and vertical motion and the order of transitions within a tick. Pass `sampleLiveMouse: true` when exporting raw browser recordings to apply the DOS vertical limit of −128 through 127 to each accumulated tick. The default validates recordings whose movement is already sampled. The takeoff window encodes zero buttons, left only or both. A separate pulse can represent one right-only tick. Repeated right-only ticks are unrepresentable. The motion array can span up to 1,049 ticks from the first through the last nonzero movement. [Encoder tests](replay.test.mjs)

Replay Studio rewrites the stored end of the vertical-motion window at first contact (EXE `0x1a4b4` calls `0x1d7c5`). In the early-fall probe, a mouse count written for tick 541 in the file becomes zero during playback after contact at tick 529. The browser export check supplies neutral controls after contact and compares the sampled controls all the way to the stop tick.

### Exporting held Practice controls

`encodeDosPracticeReplay(recording, initial, course)` accepts a raw 70 Hz browser recording of a completed Practice jump. Supply `hillId`, `wind`, `windTail` and `snow` in `initial`. Finland K105 has a default course. For other hills, pass a course profile or a function that provides terrain queries for each DOS tick, starting at tick 2. The controller records the accepted gate press, the takeoff button counts, the landing presses and the flight’s sampled vertical motion. The exporter derives the takeoff and motion windows from the simulation, then plays the compact file back using the same terrain and compares the simulated state at every tick through contact. The raw JSON preserves the full holds and within-tick transitions.

The archived hold through tick 74 produces a byte-for-byte match to the native record. When the same gate button stays down through tick 99, DOS Practice arms takeoff on tick 100 and the identical native replay arms it on tick 85. The exporter rejects that recording with `DOS replay changes phase at tick 85`. [Native captures and Chromium regression](PROGRESS.md#held-buttons-in-live-practice-replays)

A gate timeout has a stored distance of `0.00` and zeroes in all start, takeoff, landing and motion ticks. A missed takeoff can keep a zero motion start and store first contact as the end tick. The 1,049-sample capacity applies when there is recorded motion. The late missed-takeoff probe stores an empty interval ending on tick 1447.

Practice continues sampling the mouse during rollout, including during airborne rebounds. The native file retains the controls that affect the jump through contact. In two measured runs, the raw browser recording retained all of the rollout input and the compact replay matched the native file byte for byte. A late held press can dismiss the live Practice result while the jumper is still moving. Replay Studio plays the captured jump through its physical stop. [Rollout input evidence](PROGRESS.md#mouse-and-button-input-during-rollout)

### Checking browser exports against archived DOS runs

Pass the source replay bytes to `prepareRecordedBrowserReplay`. It matches the file's SHA-256 against the demo or registered DOS archive and returns the input schedule and checked terrain observations for that replay. Pass its `scenario` to `verifyBrowserPointerLock`, decode the resulting `dosReplay` from base64 and load it with `reference-capture.cjs --replay`. Supply the case's K-point with `--hill-k` and use `--through-rollout --landing-side --judging` to capture motion through the stop, the leading ski and the five marks. For registered hills, pass `--game-dir registered-dos` to load the saved DOS registration. [Scenario builder](verify-recorded-jump.mjs) · [Demo source replays](fixtures/cross-hill-jump-dos.json.gz) · [Registered source replays](fixtures/registered-hill-replays-dos.json.gz)

For a newly measured route, provide `trace` and `distanceEvidence` to `prepareRecordedBrowserReplay`. The trace supplies the approach rows through first contact, the rollout rows beginning at contact, and the final stop tick. Supply `rawMotion` as ordered `[tick, deltas]` pairs to repeat movement before DOS sampling. The scenario builder checks that each accumulated count clamps to the value in the source replay.

The registered browser archive stores the base64 `browser.dosReplay` export and the fresh DOS capture hashes for each clean and fall case. Load those exported bytes with the same capture command to repeat the native comparison. [Registered browser and DOS archive](fixtures/registered-browser-dos.json.gz)

Run the capture driver with `--through-rollout --jump-terrain --verify-recorded-jump` to compare a fresh replay against the measured approach and rollout. This mode measures the full landing-distance integral and checks the contact, judges, and stop. [Fresh K170 evidence](PROGRESS.md#k170-steering-through-chromium-and-dos)
