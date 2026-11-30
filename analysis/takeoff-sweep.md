# Finland K105 takeoff timing sweep

The sweep starts the takeoff press at every game tick from 322 through 353. The bundled replay starts it at tick 336. At each start tick, the left button stays down for 13 ticks. The right button starts either at the same tick or one or three ticks later, and releases with the left. This gives 96 input schedules at 70 Hz. Starting conditions, wind seed, vertical mouse samples and the recorded landing press come from the bundled replay. Replay Studio stores button counts and interprets a count of one as left, so the staggered schedules are left-first. [Replay format](replay-format.md)

All 96 schedules match the compared fields from the gate through first contact, with **53,141 matched ticks** and zero gaps. A fresh DOS sweep corroborated the earlier captures, which supply continuity where polling missed a guest tick. The comparison includes inputs, position, velocity, ski angles, stance, takeoff timing, measured and scoring distances, fall type and impact penalty. [Per-case results](fixtures/finland-k105-takeoff-sweep.ndjson) · [Recovered DOS observations](fixtures/finland-k105-takeoff-gap-observations.json.gz)

## Ski pitch at release

For a first press on tick 337, the old simulator moved both skis to −0.148519 radians on tick 349. DOS held them at their last grounded pitch of −0.105662 radians. The ground alignment call skips its writes when the airborne flag is set. The corrected animation retains each ski's target and rate until another phase sets them. With a press at tick 348, for example, the skis continue rotating toward zero across release. Six schedules have archived pitch, target and rate samples confirmed by at least two independent captures. [Release snapshots](fixtures/finland-k105-release-pitch.csv) · [Regression test](takeoff-sweep.test.mjs)

The old pitch update changed the trajectory from the following tick. For a first press on tick 349, it predicted 29.04 m at tick 446. The corrected simulation matches DOS at 29.33 m on tick 447.

| First press | Right-button delay | DOS contact tick | Simulator contact tick | DOS distance | Simulator distance |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 322 | 3 ticks | 461 | 461 | 33.87 m | 33.87 m |
| 335 | 0 ticks | 693 | 693 | 109.34 m | 109.34 m |
| 336 | 0 ticks | 693 | 693 | 109.25 m | 109.25 m |
| 337 | 0 ticks | 688 | 688 | 107.94 m | 107.94 m |
| 349 | 0 ticks | 447 | 447 | 29.33 m | 29.33 m |
| 352 | 0 ticks | 448 | 448 | 29.55 m | 29.55 m |

## Touchdown

Four early presses produced negative takeoff times. DOS clamps the value to zero when contact is recorded at `0x1AC6A–0x1AC8C`. For the tick-322 press with the right button delayed by three ticks, the stored value remains −0.028013426810503006 through tick 460 and becomes zero on tick 461.

The other nine cases differed in yaw, and seven also differed in stance. At `0x1A544–0x1A9A4` DOS evaluates five impact components, including joint position and the extension of both legs. The penalty determines separate randomized yaw targets and rates. The fall type determines whether to assign a new stance target. For the tick-334 simultaneous press, DOS records an impact penalty of 225 and retains the prior stance. For the tick-337 simultaneous press, the penalty of 4 changes both ski yaws while the normal stance update still runs. [Before-and-after DOS observations](fixtures/finland-k105-touchdown.ndjson) · [Touchdown regression](takeoff-sweep.test.mjs)

## Measurement

Each case runs in the original DOS executable in js-dos DOSBox. The capture tool mounts an altered replay copy inside the guest and reads its sampled mouse state and jump state from DOS memory. The same altered file goes through the simulator's replay decoder. The comparison checks the decoded controls against the DOS controls before checking the motion and animation fields.

The DOS replay loop shares a code segment with drawing. At tick 668 of a baseline capture, segment `0x0E58` and instruction pointer `0xB623` were observed during an update. The capture tools now qualify drawing samples using both the segment and the instruction-pointer range `[0x2AF8, 0x59D8)`. Rerunning consensus on the two original captures produced the same 699 reference rows. Rerunning the one-button capture consensus reproduced its existing trajectory digest. Missing or conflicting samples remain visible in the sweep comparison. [DOS capture](reference-capture.cjs) · [Consensus selection](reference-consensus.py) · [Simulator comparison](takeoff-sweep-compare.mjs)

## Reproducing the sweep

Use Node.js and the `dist` directory from `emulators@8.5.3`. The two capture commands use separate emulator processes on each invocation. The four capture arguments after the package path give the scratch directory, first tick, last tick and worker count.

```sh
node analysis/takeoff-sweep-capture.mjs /path/to/emulators/dist /tmp/finland-sweep-a 322 353 6
node analysis/takeoff-sweep-capture.mjs /path/to/emulators/dist /tmp/finland-sweep-b 322 353 6
node analysis/takeoff-sweep-compare.mjs /tmp/finland-sweep-a --secondary /tmp/finland-sweep-b
```

The comparator accepts more than one `--secondary` directory when an additional capture is needed. Each secondary CSV uses the same filename stem as its input replay. `dosCoverage` counts qualified samples through the original contact, and `comparedTicks` counts the overlap when the two runs contact on different ticks. The comparator also accepts `--baseline` to check the 692 captured ticks of the bundled replay from the gate through first contact. [Coverage regression](takeoff-sweep.test.mjs)

## Reproducing the one-tick right-first sweep

Replay Studio has a separate one-tick right-button pulse. Assign it to the first takeoff tick and set the takeoff button count for that tick to zero. DOS samples right only for that tick, then both buttons for the remaining 12 ticks. This uses the replay's right pulse at takeoff, so the landing press on tick 672 uses the left pulse. The wind, seed, gate release and vertical counts come from the bundled replay. Repeated right-only samples require the live input path. [Replay generator](replay.mjs) · [Replay format](replay-format.md)

Use distinct capture directories for independent observations. The right-first comparator checks the decoded controls, gate-to-contact state, five judges and full rollout. It requires consecutive DOS samples from the gate through full stop before writing the regression archive.

```sh
node analysis/takeoff-sweep-capture.mjs /path/to/emulators/dist /tmp/finland-right-a 322 353 6 --right-first --judging --through-rollout
node analysis/takeoff-sweep-capture.mjs /path/to/emulators/dist /tmp/finland-right-b 322 353 6 --right-first --judging --through-rollout
node analysis/takeoff-sweep-right-first.mjs /tmp/finland-right-a /tmp/finland-right-b --output /tmp/finland-right.json.gz
```

## Reproducing the three-tick right-first sweep

This sweep sends mouse events through DOS Practice. The left button opens the gate on tick 65. The right button leads for three ticks, both buttons stay down for the next ten, and then both release. The comparator checks the sampled inputs and uses the wind and seed measured at the gate for each run.

Prepare a local copy of `emulators@8.5.3` for capture. The preparation shortens its JavaScript wrapper's host yield window from 24 ms to 2 ms. The WebAssembly emulator and the guest files are the original bytes. The capture also samples guest state on emulator frame notifications. Completed updates still use the drawing-address qualification described above.

```sh
node analysis/prepare-dos-capture.mjs /path/to/emulators/dist /tmp/finland-capture-dist
node analysis/takeoff-sweep-capture.mjs /tmp/finland-capture-dist /tmp/finland-live-right-a 322 353 5 --live-right --through-rollout
node analysis/takeoff-sweep-live.mjs /tmp/finland-live-right-a --output /tmp/finland-live-right.json.gz
```

If the verifier reports a gap, repeat that schedule in a new capture directory and pass both directories to the verifier. Each archived schedule comes from a single continuous run with its own observed starting conditions.

## Reproducing the judging sweep

Run the same schedules with `--judging` to read the five marks, selection flags and scheduled reveal ticks from guest memory. The archive builder checks the contact tick and scoring state against the earlier DOS sweep. It requires two independent captures to agree on every judging field at first contact. Additional capture directories can supply missing observations.

```sh
node analysis/takeoff-sweep-capture.mjs /path/to/emulators/dist /tmp/finland-judges-a 322 353 6 --judging
node analysis/takeoff-sweep-capture.mjs /path/to/emulators/dist /tmp/finland-judges-b 322 353 6 --judging
node analysis/takeoff-sweep-judging.mjs /tmp/finland-judges-a /tmp/finland-judges-b --output /tmp/finland-judges.json.gz
FINLAND_TIMING_JUDGES_PATH=/tmp/finland-judges.json.gz node --test analysis/finland-judging.test.mjs
```

## Reproducing the rollout sweep

Use `--through-rollout` to record until DOS closes the run. The comparator starts each rollout from the contact state calculated from the input replay. It reads completed updates from the DOS captures and accepts additional capture directories to fill polling gaps. An archive is written only after every case matches across consecutive ticks from contact through stop. It records the field order, stop tick, sample count and SHA-256 of the verified DOS rows for each case. A separate digest verifies the stored style cost, airborne time and landing-preparation time through rollout.

```sh
node analysis/takeoff-sweep-capture.mjs /path/to/emulators/dist /tmp/finland-rollout-a 322 353 6 --through-rollout
node analysis/takeoff-sweep-capture.mjs /path/to/emulators/dist /tmp/finland-rollout-b 322 353 6 --through-rollout
node analysis/takeoff-sweep-rollout.mjs /tmp/finland-rollout-a /tmp/finland-rollout-b --output /tmp/finland-rollout.json.gz
FINLAND_TIMING_ROLLOUT_PATH=/tmp/finland-rollout.json.gz node --test analysis/takeoff-sweep-rollout.test.mjs
```

## Reproducing the two rollout baselines

From the workspace root, capture the bundled replay and its one-button takeoff variant. The baseline comparator uses the same rollout fields as the timing sweep and also compares the five judges and total at first contact. If a tick differs, it reports the fields and both values.

```sh
dist=/path/to/emulators/dist
capture_dir=$(mktemp -d)
cp EXAMPLE.RPL "$capture_dir/clean.rpl"
node --input-type=module - "$capture_dir/fall.rpl" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
import { makeSingleButtonTakeoffProbe } from './analysis/replay.mjs';

const replay = readFileSync('EXAMPLE.RPL');
writeFileSync(process.argv[2], makeSingleButtonTakeoffProbe(replay), { flag: 'wx' });
JS
for case_name in clean fall; do
  node analysis/reference-capture.cjs "$dist" "$capture_dir/$case_name.csv" \
    --replay "$capture_dir/$case_name.rpl" --through-rollout --landing-side --judging
done
node analysis/takeoff-sweep-rollout.mjs "$capture_dir" --baseline
```

Use the [prepared capture wrapper](#reproducing-the-three-tick-right-first-sweep) or pass additional capture directories if a single run misses a tick.
