# DSJ 2.10 fidelity checkpoints

## Checkpoint 1 — Finland K105 takeoff and flight

All five stress probes match through first contact across 2,905 continuous ticks. The comparison includes missed takeoff, both directions of strong initial wind and saturated vertical mouse input. Repeated DOS captures together cover every tick from 2 through each contact. The comparator checks input, motion and animation fields, including fall type and impact penalty when captured. [DOS stress traces](fixtures/finland-k105-stress-dos.json.gz) · [Comparison results](fixtures/finland-k105-stress-compare.ndjson) · [Tests](finland-stress.test.mjs)

| Case | DOS contact and distance | Result against the simulator |
| --- | --- | --- |
| Missed takeoff | Tick 431, 24.67 m | All compared fields match. At contact, the game retains the inrun animation and records fall type 5. |
| Strong initial headwind | Tick 691, 108.01 m | All common fields match. Wind magnitude starts at about 6 and falls to 2.46 by release. |
| Strong initial tailwind | Tick 635, 95.34 m | All common fields now match, including the release at tick 347. DOS wind magnitude is about 5.04 at tick 349. |
| Extreme upward pitch | Tick 554, 50.93 m | All compared fields match. The signed mouse count of −128 drives pose to +0.6 on tick 349. The full impact calculation reaches a penalty of 700 at contact. |
| Extreme downward pitch | Tick 599, 79.18 m | The signed mouse count of +127 drives pose to −0.6 on tick 349. All common fields match. |

The 96-case takeoff timing sweep covers simultaneous and left-first staggered presses at ticks 322 through 353. Every case now matches all compared fields through first contact, across 53,141 ticks. The release update preserves each ski's active pitch target. The touchdown update applies the impact-dependent ski yaw and stance and clamps negative takeoff times during result calculation. The bundled and one-button baselines continue to match at **109.25 m on tick 693** and **54.59 m on tick 529**. [Timing sweep](takeoff-sweep.md) · [Release and touchdown regressions](takeoff-sweep.test.mjs) · [Baseline tests](finland-jump.test.mjs)

### Live left-first and right-first takeoffs

Replay Studio plays a stored count of one as left. Two live DOS Practice captures instead recorded the original mouse-button bits. With the same gate start, wind and seed, DOS sampled a single button on ticks **336–338** and both buttons on ticks **339–347**. Swapping the lead button changed only the sampled left and right bits across 562 consecutive ticks. Both jumps released at tick 350 and first touched down at tick 563, measuring **63.78 m**. DOS reported fall type 4 in both runs. The simulator matched the common motion, animation and distance fields at every compared tick using the captured inputs. The fall type is recorded from DOS. The live evidence covers one matched timing schedule. [Live traces](fixtures/finland-k105-live-stagger-dos.json.gz) · [Regression tests](finland-live.test.mjs) · [Replay format](replay-format.md)

The one-tick **right-first** sweep covers every lead tick from **322 through 353**. Replay Studio takes the right-only sample from its separate right pulse, with both buttons held for the next 12 ticks. The original landing input still arrives on tick 672 and uses the left pulse in these probes. All 32 schedules agree from the gate through full stop across **37,937** consecutive samples summed across the runs. Two or three independent DOS executions per schedule fill polling gaps. The comparisons include the five judges per schedule and 67 rollout fields per tick. [Right-first traces](fixtures/finland-k105-right-first-dos.json.gz) · [Right-first regression](takeoff-sweep-right-first.test.mjs) · [Capture procedure](takeoff-sweep.md#reproducing-the-one-tick-right-first-sweep)

The live DOS Practice driver can target an exact guest tick with `--lead-tick`. Fresh three-tick right leads starting on tick 323 (two starting winds) and tick 353 match through first contact across **1,354** consecutive samples. These cases cover a lead before and a lead on the release tick. [Live timing traces](fixtures/finland-k105-live-right-timing-dos.json.gz) · [Live regression](finland-live.test.mjs) · [Live driver](finland-live-capture.cjs)

The full live three-tick right-first sweep matches all 32 schedules from tick 322 through 353, with the gate sampled on tick 65. Each run uses its measured wind and seed, three right-only ticks, ten two-button ticks and neutral mouse motion. The comparison covers **38,646** consecutive samples summed across the 32 runs, from the gate through full stop, and all **160** judge marks. A new capture of the tick-352 case supplied its complete trace. [DOS traces](fixtures/finland-k105-live-right-sweep-dos.json.gz) · [Sweep regression](takeoff-sweep-live.test.mjs) · [Capture procedure](takeoff-sweep.md#reproducing-the-three-tick-right-first-sweep)

The capture wrapper yields to the host after 2 ms instead of 24 ms. The emulator WebAssembly, DOS executable and game data retain their original SHA-256 values. The same tick-344 Practice benchmark used the same starting seed with the stock and adjusted wrappers and matched all 1,223 overlapping completed updates. Fresh baseline captures using the adjusted wrapper still match through full stop at 109.25 m and 54.59 m. [Capture wrapper preparation](prepare-dos-capture.mjs)

```sh
node analysis/finland-live-capture.cjs /path/to/emulators/dist /tmp/finland-practice-left.csv left
node analysis/finland-live-capture.cjs /path/to/emulators/dist /tmp/finland-practice-right.csv right
node analysis/finland-live-compare.mjs /tmp/finland-practice-left.csv /tmp/finland-practice-right.csv
```

The capture times inputs relative to observed guest ticks and records which ticks actually sampled them. Host scheduling can shift the sampled tick, and independent boots can produce a different wind and seed. The comparison requires uninterrupted qualified samples from the gate through first contact. The tool stops with an error if a capture has a gap.

The timing sweep and stress cases match the compared fields through first contact for their tested inputs. The two unprepared stress contacts also match the captured torso and leg motion on the contact tick. [Animation coverage](ski-animation.md) · [Stress contact observations](fixtures/finland-k105-stress-touchdown.ndjson)

### Reproduce the stress captures

The wind cases set the initial x component to ±6 and variation to 0.75. The pitch cases change the recorded vertical mouse counts for ticks 349 through 379. The missed-takeoff case clears the takeoff and landing buttons while keeping the gate start pulse. Each variant is mounted as a guest copy and uses the original seed.

```sh
node analysis/finland-stress-capture.mjs /path/to/emulators/dist /tmp/finland-stress-a
node analysis/finland-stress-capture.mjs /path/to/emulators/dist /tmp/finland-stress-b
node analysis/takeoff-sweep-compare.mjs /tmp/finland-stress-a --secondary /tmp/finland-stress-b --dos-trace /tmp/finland-stress-dos.json.gz
node --test analysis/*.test.mjs
```

### Gate timing and disqualification

Nine DOS Practice schedules match the simulator across **4,965** consecutive gate and inrun samples. A tap on tick 64 leaves the jumper at the gate. A held left button starts on tick 65, and a right button held after the start delays takeoff arming until release. When a button is held from the menu, the DOS mouse latch suppresses both buttons until both are released, including a case where one button is released ten ticks before the other. [Gate traces](fixtures/finland-k105-gate-dos.json.gz) · [Gate regression](gate-timing.test.mjs)

The last accepted start is tick 1084. The countdown expires on tick 1085 and takes precedence over a left press on that tick. DOS records zero distance and −129 points for Finland K105, with zero counting judges. The simulator now returns the distance and total in the disqualified result and finishes the terminal tick's joint update. [Gate result](finland-jump.mjs) · [Routine map](jump-routines.md#button-and-mouse-behavior)

The gate timeout and landing score branches use the same distance-points bands. The executable computes `60 + 2 × (distance − K)` at K90 and below, `60 + 1.8 × (distance − K)` from K91 through K144, and `120 + 1.2 × (distance − K)` at K145 and above. Fresh zero-distance timeouts scored −183 on K135, −84 on K170 and −144 on K220. Boundary tests for the first band use the executable arithmetic. [Distance scoring](finland-judging.mjs) · [Score observations](fixtures/finland-k105-gate-dos.json.gz)

For a fresh capture, pass a JSON plan with `endTick`, `transitions` and optional `holdMenuButton` to the live driver. Each transition contains the guest tick, mouse button index (0 left or 1 right), and pressed state. The plans used here are in the archive.

```sh
node analysis/finland-live-capture.cjs /path/to/emulators/dist /tmp/finland-gate.csv gate --gate-plan /tmp/gate-plan.json
node --test analysis/gate-timing.test.mjs
```

## Checkpoint 2 — Finland K105 rollout

The original jump stepper ended on first contact. The rollout step starts from the computed contact, continues the ground-motion integrator and retains each ski's active impact yaw target and rate. It clears the one-tick contact event before moving again. Replay Studio ends the rollout once the result is latched and the grounded jumper's surface speed is at most 0.01 (EXE 0x1c993).

| Case | First contact | First rollout tick | DOS stop | Continuous simulator comparison |
| --- | --- | --- | --- | --- |
| Bundled clean replay | 693 | 694, x = 144.86806 | 1131, x = 232.02278 | All compared motion, knee, torso, ski and wind fields match across 439 ticks. |
| Simultaneous landing buttons | 695 | 696, x = 145.45488 | 1131, x = 232.57477 | The same fields match across 437 ticks. |
| Equal marks | 696 | 697, x = 146.01968 | 1130, x = 232.31010 | The same fields match across 435 ticks. |
| One-button takeoff, fall type 4 | 529 | 530, x = 103.12861 | 1205, x = 211.79199 | The same fields and the rebound impulses match across 677 ticks. |

The first post-contact difference was missing knee and torso state in the clean rollout. DOS continues interpolating from the touchdown pose. On tick 694 the torso moves from 1.0519192 to 1.0090621 radians. From tick 728, DOS updates the grounded targets from the slope and the landing offset (EXE 0x21e8e). It selects the standing posture on tick 834 and the braking posture on tick 870. The rollout now carries both knees and the torso from contact and advances them through all three postures. At least two new, independent DOSBox captures agree at every tick for both replays. [Rollout step](finland-rollout.mjs) · [DOS rollout traces](fixtures/finland-k105-rollout-dos.json.gz) · [Rollout tests](finland-rollout.test.mjs)

On tick 542 the fall enters phase 12. The controller queues an upward impulse of 300 and a horizontal impulse of −60 after ground motion. Tick 543 consumes both impulses, leaving the slope at horizontal velocity 17.906670 and downward velocity 8.825385. The first rebound’s joint targets use the same 40 RNG draws as DOS, including draws for upper-body joints. The next contact queues another rebound on tick 631.

Two fresh Replay Studio runs per baseline each captured every tick from contact through stop. The clean jump matched on all 439 ticks, and the fall matched on all 677 ticks, including seven rebounds. All 67 fields agreed across the four captures and the simulator, including forces, joint targets, fall state and the stop flag. [DOS capture](reference-capture.cjs) · [Baseline digests](fixtures/finland-k105-baseline-rollout-dos.json) · [Regression](takeoff-sweep-rollout.test.mjs)

Two further DOS runs per baseline reproduced the archived trajectory and style digests across all **1,116** rollout samples. The second fall capture supplied a missed poll on tick 907. The comparison also matched the five marks, counting flags, reveal ticks, and result totals of 126.6 and −9.8 points. Use `--baseline` to compare fresh captures and report the first differing tick and field. [Baseline capture and comparison commands](takeoff-sweep.md#reproducing-the-two-rollout-baselines)

The continuous rollout uses the computed contact state and the RNG seed calculated by the judging model. Three clean landings and all six fall traces match through full stop from replay input alone. Two independent captures agree on every completed-update sample for each added clean replay. The simultaneous-button landing has a touchdown penalty of 9. The equal-marks landing exercises a penalty of 81 and asymmetric yaw targets, including a negative yaw rate. The tests also isolate the integrator and compare all 5,486 individual motion steps using the preceding DOS motion and controller state.

### Mouse and button input during rollout

Live Practice sampled held buttons and vertical mouse movement after contact in a clean landing and a type-4 fall. The fall sampled all three movements during airborne rebounds. The clean rollout sampled +127, −128 and +60, and the fall sampled +127, −128 and +40. Replaying the native files supplied neutral controls on those ticks. Practice and Replay Studio agreed on **123 non-input fields across 2,343 consecutive ticks** summed over the two runs, including all ten judge marks and both stop ticks. [Practice and DOS playback traces](fixtures/finland-k105-rollout-input-dos.json.gz)

Chromium repeated the observed input under pointer lock, including the held controls and movement during rollout. The browser JSON retains those samples, and both exports match the original Practice `.RPL` byte for byte. The clean jump landed at **76.86 m on tick 611** and stopped on **tick 1142**. The fall measured **49.24 m on tick 516** and stopped on **tick 1203**. [Browser regression](browser-pointer-lock-check.test.mjs)

Late button input can end the Practice session before the physical stop. In a separate probe, a held right press 61 ticks after the stored last-judge reveal set the Practice exit flag on **tick 758** while the jumper was still airborne at a surface speed of **17.92**. A second held press ended another run at a surface speed of **16.43**. Single-tick taps in two other probes continued to full stop. The fixture preserves the last drawn states and the exit flag transitions. [Practice dismissal observations](fixtures/finland-k105-rollout-input-dos.json.gz)

To repeat a DOS Practice capture, use the archived `plan` with `--gate-plan` and the archived `motion` with `--motion-file`. Pass `--native-replay` to save the corresponding replay. Pass the archived `scenario` to `verifyBrowserPointerLock` to repeat the Chromium capture with the same starting conditions. [Capture driver](finland-live-capture.cjs)

### Practice dismissal before full stop

The ordinary-input dismissal branch at EXE `0x1cf7d–0x1cfaa` requires a latched result, a live input poll with an active button or key, and a tick strictly greater than the stored last-judge tick plus 60. The input helper at `0x03f14` includes both mouse buttons and keyboard input. The live probes exercised buttons and movement. [Ghidra instruction evidence](evidence/finland-practice-dismissal-ghidra.json.gz)

Two captures per schedule checked seven Finland K105 schedules, including clean landings and type-4 falls. Held buttons were active at the last-judge tick plus 60 and dismissed on the next tick. Releasing before the boundary let rollout finish. Movement alone also let both clean and fall rollouts finish. Four other presses were sent after a drawing sample on an eligible tick. The final drawing still showed both buttons released, but the later input poll saw the press and set the exit flag on the same tick. [DOS timing, input, and trajectory traces](fixtures/finland-k105-practice-dismissal-dos.json.gz)

The comparator accepts the independently observed interruption as an endpoint and compares its final physics sample without marking the jumper stopped. All 14 captures match across **13,126** consecutive samples summed over the runs, including **5,531** rollout samples and all 70 judge marks. Four missed drawing samples were corroborated by independent runs of the same replay.

Fresh Replay Studio runs of two files saved at dismissal played the full trajectories. The clean run left Practice on tick **790** and reached physical stop on **1141**. The fall left Practice on **726** during an airborne rebound and reached physical stop on **1230**. Playback matched **123 shared non-input fields** through the two Practice endpoints, and the simulator matched both full playbacks across **2,369** samples. [Capture driver](finland-live-capture.cjs) · [Regression](finland-practice-dismissal.test.mjs)

To reproduce, save the archived `transitions` and `dismissal` as a gate-plan JSON object. Pass `gate --gate-plan plan.json --native-replay practice.rpl` to `finland-live-capture.cjs` after the emulator path and output CSV. The `dismissal.offset` selects the requested tick relative to the last-judge tick. Dispatch starts at the preceding observed draw, so the `.events.json` sidecar records the draw tick, the actual dismissal or physical-stop tick, and the final drawing sample.

### Timing-sweep rollout arithmetic

The expanded sweep exposed a one-unit binary32 difference in ground speed at tick 1222 of the `324-1` case. It also exposed a one-unit difference in the first leg’s tumble rate at tick 722 of `329-1`. Direct DOSBox `FLD` and `FSTP` probes read the game’s extended literals as binary64 `0x40239eb851eb851e` for gravity (EXE `0x20b23`) and `0x3fb9999999999999` for the tumble multiplier (EXE `0x217ff`). The simulator uses those measured values. The rerun still matches all 53,141 previously archived ticks through first contact. [Ground motion](inrun.mjs) · [Tumble controller](finland-rollout.mjs) · [Rollout comparison procedure](takeoff-sweep.md#reproducing-the-rollout-sweep)

The live three-tick right lead at tick 324 matched through contact at tick 477. Its first rebound on tick 490 exposed a rounding difference in the first ski’s yaw target. DOS stored `0.491615355014801` and the previous simulator stored `0.4916154146194458`. The `FLD` and `FSTP` probe for the first rebound’s multiplier (EXE `0x19863`, loaded at `0x1b584`) returned binary64 `0x3ffccccccccccccc`. Using that value reproduces the intermediate binary32 store and the final target. [First rebound calculation](finland-rollout.mjs)

All 96 schedules now match on 67 fields per tick from first contact through the DOS stop condition. The comparison includes 60,960 consecutive samples across the cases. Two to four independent executions per case supply completed DOS samples and fill polling gaps. The regression verifies the field schema, contact and stop ticks, sample count and digest for every trajectory. [Rollout archive](fixtures/finland-k105-timing-rollout-dos.json.gz) · [Rollout regression](takeoff-sweep-rollout.test.mjs)

### Stress rollout

All five stress replays match across **3,011** consecutive samples summed from first contact through full stop. At least two independent completed-update DOS samples agree at every tick. All 67 rollout fields, 25 judge marks, counting flags, reveal ticks and totals agree. The strong headwind produces an upright landing. The strong tailwind and downward-pitch cases exercise five airborne rebounds each. [DOS rollout traces](fixtures/finland-k105-stress-rollout-dos.json.gz) · [Comparison](takeoff-sweep-rollout.mjs) · [Regression](takeoff-sweep-rollout.test.mjs)

| Finland stress replay | First contact | Full stop | Rebounds | Total points |
| --- | ---: | ---: | ---: | ---: |
| Missed takeoff | 431 | 1208 | 4 | −76.9 |
| Strong headwind | 691 | 1132 | 0 | 123.9 |
| Strong tailwind | 635 | 1139 | 5 | 65.5 |
| Extreme upward pitch | 554 | 1283 | 4 | −23.0 |
| Extreme downward pitch | 599 | 1154 | 5 | 34.7 |

Run the stress capture in two independent directories and pass both to the comparator. If a capture misses a completed-update sample, pass a third directory with the affected replay captured under the same name. For these traces, a third strong-tailwind run corroborates tick 1016.

```sh
node analysis/finland-stress-capture.mjs /path/to/emulators/dist /tmp/stress-rollout-a --through-rollout
node analysis/finland-stress-capture.mjs /path/to/emulators/dist /tmp/stress-rollout-b --through-rollout
node analysis/takeoff-sweep-rollout.mjs /tmp/stress-rollout-a /tmp/stress-rollout-b --stress
node --test analysis/takeoff-sweep-rollout.test.mjs
```

### Live Practice scoring and rollout

Two independently captured live Practice jumps match the simulator from the gate through the DOS stop at tick **1182**. DOS sampled a single button on ticks 337–339 and both buttons on ticks 340–348. Swapping the lead button produces the same release at tick 351, type-4 fall at tick 570 and distance of **65.51 m**. The five marks are 3.5, 5.5, 6, 6 and 1.5, with a total of 3.8 points. The comparison verifies the flight style cost and timers, judge selection and reveal ticks, wind and RNG, motion, ski and joint targets, impulses and stop across 1,181 consecutive guest ticks per run. [Live DOS traces](fixtures/finland-k105-live-rollout-dos.json.gz) · [Comparison](finland-live-compare.mjs) · [Regression tests](finland-live.test.mjs)

The left-first capture has a completed drawing sample at every tick. Three right-first ticks were sampled outside the drawing address range. Each has a right-first DOS snapshot with every retained field equal to its independently completed left-first sample on the same tick. The inputs on those three ticks were identical. The archived trace records which observations used this corroboration.

A third right-first capture uses the same takeoff schedule with a different initial wind and seed. It matches across 1,190 consecutive directly qualified ticks. The jumper touches down at tick 574 at **66.51 m**, receives marks of 3.5, 4, 4, 5.5 and 3.5, and stops on tick 1191 with 2.1 total points.

```sh
node analysis/finland-live-capture.cjs /path/to/emulators/dist /tmp/practice-left.csv left --through-rollout
node analysis/finland-live-capture.cjs /path/to/emulators/dist /tmp/practice-right.csv right --through-rollout
node analysis/finland-live-compare.mjs /tmp/practice-left.csv /tmp/practice-right.csv --through-rollout --corroborate
```

The command-line comparison requires consecutive guest ticks. By default each tick must be observed during drawing. With `--corroborate`, a snapshot from elsewhere in the update qualifies if all its retained fields match a drawing sample from the other capture at that tick. Each jump uses the wind, seed and mouse samples read from its own DOS capture. The regression covers one live takeoff schedule, both lead buttons and two initial wind and seed combinations.

### Fall types 1–3

Three generated input schedules isolate the impact-normal, landing-timing and posture-mismatch triggers. In each DOS capture, exactly one component exceeds 60 after adding the common average. The contact penalty for type 1 is fixed at 500. For types 1 and 2, both legs target 0.432 at rate 1 beginning on the impact tick (EXE 0x1a723–0x1a768). The three cases match all compared fields across 1,665 ticks from the gate through first contact. [Impact regressions](finland-impact.test.mjs) · [DOS impact traces](fixtures/finland-k105-impact-dos.json.gz) · [Input schedules](replay.mjs)

| Fall type | Component plus average | Contact tick | Distance | Impact penalty |
| --- | ---: | ---: | ---: | ---: |
| 1, impact normal | 61.5962 | 557 | 51.95 m | 500 |
| 2, landing timing | 61.5156 | 667 | 100.49 m | 400 |
| 3, posture mismatch | 62.0846 | 444 | 28.00 m | 361 |

### Later rebounds

The rebound regression integrates all 4,048 phase-12 updates across six falls after their first rebound is queued. It starts from the replay-derived motion, wind, RNG and joint state. The stepper calculates the targets and rates at all 30 later contacts and 18 delayed releases. The DOS traces serve as expected values for the comparison. Position, velocity, wind, RNG, the clock, both impulses and the release flag match through full stop. At least two independent completed-update captures agree for every fixture tick. [Rebound regression](finland-rebound.test.mjs) · [DOS rebound traces](fixtures/finland-k105-rebound-dos.json.gz) · [DOS torso targets and rates](fixtures/finland-k105-torso-targets.json)

The first rebound’s torso target is the mean of its two knee targets, with the same rate as the knees (EXE 0x21af2–0x21b1f). At later contact, the target and rate ranges depend on surface speed. Delayed releases use fixed ranges. Between events, torso and ski yaw advance toward their stored targets. Ski pitch uses ground alignment when the jumper is grounded and keeps its last target and rate while airborne. The test checks ski yaw and pitch, torso pitch, knee angle and leg extension each tick.

| Case | First rebound queued | Next contact | Immediate rebound ticks | Delayed rebound ticks | DOS stop |
| --- | ---: | ---: | --- | --- | ---: |
| One-button takeoff, fall type 4 | 542 | 631 | 631, 676, 714 | 807, 888, 970 | 1205 |
| Missed takeoff, fall type 5 | 444 | 561 | None | 574, 668, 732 | 1208 |
| Extreme upward pitch, fall type 4 | 567 | 648 | None | 675, 750, 820 | 1283 |
| Impact normal, fall type 1 | 582 | 661 | None | 699, 787, 871 | 1260 |
| Landing timing, fall type 2 | 699 | 745 | 810 | 771, 891, 964 | 1165 |
| Posture mismatch, fall type 3 | 478 | 587 | 587, 818 | 703, 775, 908 | 1239 |

At recontact, DOS compares the torso pitch with a randomized half-turn target. A gap greater than π/4 triggers an immediate rebound and a second joint-target update. DOS writes the horizontal impulse before applying a vertical multiplier based on the orientation from that second update. This produces 322 upward and −46 horizontal on tick 714 (EXE 0x1beaf–0x1c0f2).

A delayed rebound requires a grounded jumper above speed 8 and a positive timer. DOS computes up to three delayed impulses from downward momentum and impact angle. An impulse above 20 is clamped to 100–250 before release (EXE 0x1c368–0x1c46d). Across the six traces, the 24 later contacts without immediate release each use 53 random draws. The six contacts with immediate release use 95 each. The 18 delayed releases use 38 each. These counts are separate from the periodic wind draws.

### Early takeoffs that land on the inrun

Contact before the lip starts with fall type 2 and replaces the shared impact term with 40. The normal component checks can still override that fall type (EXE `0x1a623–0x1a689`). At or before the lip, the result routine records zero distance, sets the gate counter to −1 and skips judging. It keeps the negative takeoff time and the seven impact-related RNG draws. The Finland cases all score **−129 points**, with zero judges counted and zero reveal times (EXE `0x1ab26–0x1ac3c`). [Ghidra evidence](evidence/finland-inrun-contact-ghidra.json.gz)

If a fallen jumper later slides off the lip, the ground-motion step selects new tumble targets without applying a rebound impulse (EXE `0x2124b–0x21268`). It uses 38 RNG draws after that tick’s wind update. A jumper still in phase 11 also continues updating ski pitch while airborne. The tick-95 press tests the animation and wind update on the same tick, **440**.

| One-button input | First contact | Slides off lip | Full stop | Fall type |
| --- | ---: | ---: | ---: | ---: |
| Tick 86, one tick held | 100 | 425 | 1436 | 4 |
| Tick 86, 13 ticks held | 118 | 442 | 1505 | 4 |
| Tick 95, one tick held | 113 | 440 | 1623 | 4 |
| Tick 160, one tick held | 181 | 425 | 1624 | 4 |
| Tick 315, 13 ticks held | 345 | 349 | 1253 | 4 |
| Tick 330, one tick held | 345 | 349 | 1304 | 2 |

Two independent captures per schedule supply **8,739 consecutive tick samples** across all six schedules. The solver matches through full stop. Two Chromium runs each repeated the tick-86 and tick-330 one-tick presses and exported deterministic Practice replays. Fresh DOS playback of those exports matched all **2,738 ticks** across the two runs. [DOS traces and browser evidence](fixtures/finland-k105-inrun-contact-dos.json.gz) · [Regression](finland-inrun-contact.test.mjs)

Extract a case’s `sourceReplay` bytes from the archive and pass the file to `reference-capture.cjs` with `--replay --through-rollout --landing-side --judging`. For the two Chromium cases, pass the saved `browser.scenario` to `verifyBrowserPointerLock`.

### Inrun contact on K135, K170 and K220

A one-tick left press sent each jumper back onto the inrun before the lip. All three contacts recorded zero distance, fall type 2 and no counted judges. K220 had an impact penalty of zero and still went through the fall rollout. All three jumpers slid off the lip while still in phase 11. The verifier now supplies the height queries behind and below the skis for airborne pitch during this part of the rollout. [Terrain comparison](recorded-terrain.mjs)

| Hill | Press tick | First contact | Slides off lip | Full stop | Impact penalty | Points |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| K135 | 318 | 333 | 338 | 1467 | 25 | −183 |
| K170 | 384 | 399 | 405 | 1549 | 16 | −84 |
| K220 | 383 | 398 | 403 | 1583 | 0 | −144 |

The DOS distance probe observed zero slope samples for these contacts. The offline verifier accepts that result when the observed contact is on the inrun and both distance stores are zero. Two instrumented captures per hill matched on overlapping ticks and supplied **4,596 consecutive samples** across the three routes. The second K135 capture supplied one missed poll. Two Chromium runs per route produced the same Practice file and matched the trajectory using the measured terrain queries. Fresh DOS playbacks of those files matched all 4,596 ticks. Two playbacks supplied complete K170 coverage, and the direct `--verify-recorded-jump` run also matched K170 with zero slope samples. [DOS and Chromium traces](fixtures/cross-hill-inrun-contact-dos.json.gz) · [Regression](cross-hill-browser.test.mjs)

To reproduce, decode the case’s `sourceReplay` and capture it with `--hill-k`, `--through-rollout`, `--landing-side`, `--judging`, `--jump-terrain`, `--braking-slopes` and `--distance-probe`. The saved `.distance.json` records a zero-length arc and an empty slope buffer. Pass the capture CSVs and the replay to `verify-recorded-jump.mjs` to run the comparison offline.

### Short scored jumps and flight-style counters during rollout

Three Finland K105 replays started both takeoff buttons on tick **306** and pressed the right landing button on tick **321**. An eight-tick hold landed on the inrun. A nine-tick hold landed beyond the lip and scored **8.05 m**. Both scored cases reached the landing-offset cap and used the full measured distance integral. [DOS and Chromium traces](fixtures/finland-k105-close-scoring-dos.json.gz)

| Both buttons held | First contact | Distance | Scoring distance | Points | Full stop |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 8 ticks | 346 | 0.00 m | 0.0 m | −129.0 | 1273 |
| 9 ticks | 382 | 8.05 m | 8.0 m | −102.5 | 1293 |
| 10 ticks | 384 | 8.64 m | 8.5 m | −101.6 | 1293 |

DOS continues updating style cost (`4C5A`), airborne time (`4C5F`) and landing-preparation time (`4C63`) on airborne rollout ticks. The disqualified jump starts rollout with its accumulated cost. The scored jumps start with the capped deduction stored by the result routine. The three registers match on all **2,750** samples from first contact through full stop across the cases. The judge marks, counting flags, reveal ticks and total points stay fixed after contact. The two scored jumps each use marks of 5, 5, 4, 3 and 3. The stored style cost can exceed the judging cap after contact. [Rollout implementation](finland-rollout.mjs) · [Regression](finland-close-scoring.test.mjs)

The same three registers match on **65,087** saved rollout samples summed across the two Finland baselines, all 96 timing schedules and all five stress cases. Their archives now include separate style digests. In Chromium, two independent runs per case reproduced the eight- and nine-tick holds and matched both DOS style trajectories. Fresh DOS playback of the Chromium exports matched across **2,564** consecutive samples summed over the two replays. A third playback of the nine-tick hold supplied one tick missed by both earlier captures. [Sweep comparison and commands](takeoff-sweep.md#reproducing-the-rollout-sweep)

To repeat a DOS run, decode the archived `replay` bytes and use `reference-capture.cjs` with `--replay`, `--through-rollout`, `--landing-side`, `--judging`, `--jump-terrain`, `--braking-slopes` and `--distance-probe`. To repeat a Chromium run, pass the archived `browser.scenario` to `verifyBrowserPointerLock`.

### Early takeoff scoring boundary

The Finland K105 sweep crossed every start tick from **304 through 310** with two-button holds of eight, nine and ten ticks. Each replay uses the bundled starting wind and seed, a gate press on tick 65 and a one-tick right landing press 15 ticks after the takeoff press. At each threshold, shifting the same controls one tick later changed an inrun contact worth −129 points into a scored landing beyond the lip.

| Two-button hold | Last inrun start | First scored start | First scored distance | Contact and stop ticks |
| ---: | ---: | ---: | ---: | ---: |
| 8 ticks | 308 | 309 | 8.94 m | 385 and 1290 |
| 9 ticks | 305 | 306 | 8.05 m | 382 and 1293 |
| 10 ticks | 304 | 305 | 8.03 m | 382 and 1296 |

All 21 schedules produce type-2 falls and match the compared simulator fields and all 105 judge marks across **27,127** consecutive samples summed over the runs, including **19,363** from first contact through full stop. Two instrumented DOS captures per schedule cover every tick. The three tick-306 cases reuse the byte-identical replays and paired captures above. Unmodified playbacks for `305-10`, `308-8` and `309-8` also match on all **3,868** shared samples.

The archive includes each replay, the completed DOS samples and all **1,218** midpoint slope measurements used to recompute the scored distances. Use the same capture options as above to repeat any case. [DOS sweep traces](fixtures/finland-k105-early-scoring-sweep-dos.json.gz) · [Regression](finland-early-scoring-sweep.test.mjs)

### Judges’ marks

The judging model reproduces all 45 individual marks, the two discarded judges, the reveal ticks, the final points and the post-result RNG seed across nine Finland replays. The cases include three clean landings and six falls covering all five fall types. Flight style cost and timers also match across all 5,257 checked updates from the gate through contact. Each DOS result and style update is supported by at least two independent captures. [Judging model](finland-judging.mjs) · [DOS judging traces](fixtures/finland-k105-judging-dos.json.gz) · [Judging tests](finland-judging.test.mjs)

| Clean case | Landing offset | Judges in order | Discarded judges | Total points |
| --- | ---: | --- | --- | ---: |
| Bundled staggered landing | 0.31429 | 20, 19, 20, 19.5, 20 | 2 and 1 | 126.6 |
| Simultaneous landing buttons | 0.02857 | 17.5, 18, 17, 17, 17 | 3 and 2 | 120.5 |
| Equal marks | 0.40000 | 19.5, 19.5, 19.5, 19.5, 19.5 | 4 and 5 | 128.3 |

DOS weights each judge’s deductions for ski yaw, a fall, landing offset, takeoff time and the accumulated flight style cost. The landing term varies with the square of the offset from 0.4. The fall cap can consume an additional random draw per judge when the provisional mark exceeds 10. The type-2 fall exercised this branch twice and used 84 total result draws. The other eight traces used 82. Judge marks are stored in half-point increments. The game adds the three counted marks in judge order and truncates the total to a tenth (EXE 0x1acee–0x1b1a2 and 0x1b34b–0x1b36b).

The 96-case timing sweep matches all 480 individual marks, the five counting flags and scheduled reveal ticks per case, and both discarded judge indices. At least two fresh DOS captures agree on every judge field at first contact. The sweep also matches total points, the post-result RNG seed, the flight deduction and timers, the impact result, takeoff time, landing offset and scoring distance. At least three independent DOS captures agree on those contact result fields per schedule. A one-tick delay beginning at tick 335 or 336 exercises one extra fall-cap draw. [DOS judges](fixtures/finland-k105-timing-judges-dos.json.gz) · [DOS totals](fixtures/finland-k105-timing-scores-dos.json.gz) · [Reproducing the judging sweep](takeoff-sweep.md#reproducing-the-judging-sweep) · [Judging tests](finland-judging.test.mjs)

The scoring calculation also matches a clean landing and a type-4 fall on each of K135, K170 and K220. The comparison uses DOS-measured motion and contact state. It checks the flight style cost and timers across 4,248 consecutive samples summed across the six jumps. All 30 marks, counting flags, reveal ticks, totals and final RNG states agree. Each pair starts from the same measured wind and seed. The falls came from live Practice and the clean landings came from Replay Studio. [DOS scoring traces](fixtures/cross-hill-judging-dos.json.gz) · [Scoring regression](recorded-judging.test.mjs)

| Hill | Clean distance | Clean points | Fall distance | Fall points |
| --- | ---: | ---: | ---: | ---: |
| K135 | 94.09 m | 35.2 | 95.44 m | 1.0 |
| K170 | 99.55 m | 83.4 | 101.18 m | 52.2 |
| K220 | 101.10 m | 24.2 | 102.50 m | −7.5 |

```sh
node analysis/reference-capture.cjs /path/to/emulators/dist /tmp/finland-clean-rollout.csv --through-rollout
node analysis/reference-capture.cjs /path/to/emulators/dist /tmp/finland-fall-rollout.csv --one-button --through-rollout
node analysis/reference-capture.cjs /path/to/emulators/dist /tmp/finland-clean-judges.csv --judging
node --test analysis/finland-impact.test.mjs analysis/finland-rollout.test.mjs analysis/finland-rebound.test.mjs analysis/finland-judging.test.mjs
```

### Landing-button timing and stance

All 21 Replay Studio schedules and five live Practice runs match the compared inputs, motion, landing side, in-air knee and torso targets, impact, judging and rollout through full stop. The archive contains **30,296** consecutive tick samples across the cases and **130** individual judge marks. It includes presses before the preparation cap, after the cap and on either side of the contact boundary. The three cases that first press on tick 697 exposed a pitch-rate ordering difference, now covered by the regression. [Landing timing trace](fixtures/finland-k105-landing-timing-dos.json.gz) · [Landing regression](landing-timing.test.mjs) · [Template transition](ski-animation.md)

A first press on tick 620 without a second ends preparation at tick 661, after 42 updates, with a stored offset of `0.6000000238418579`. A second press on tick 660 ends preparation one tick earlier at `0.5857144594192505`, with the contact tick bringing the final offset to the cap. A second press on tick 662 leaves the capped value in place. The live 13-tick staggers use the same wind and seed. Both land at 73.80 m and score 50.7 points, with the first and second knee targets exchanged. The simultaneous live case lands at 74.05 m and scores 47.2 points.

To repeat a live stagger, run the capture driver with simultaneous takeoff and individual landing pulses. Use the reference capture with `--landing-side` to record the two ski indices in Replay Studio. Generate a replay with `makeFinlandLandingTimingProbe` and pass the left and right press ticks. A zero omits that press.

```sh
node analysis/finland-live-capture.cjs /path/to/emulators/dist /tmp/finland-landing.csv both --gate-tick 65 --lead-tick 336 --landing-left 565 --landing-right 578 --through-rollout
node analysis/reference-capture.cjs /path/to/emulators/dist /tmp/finland-landing-replay.csv --replay /tmp/landing.rpl --landing-side --through-rollout --judging
node --test analysis/landing-timing.test.mjs
```

### Hill geometry

The numerical solver accepts a hill profile with a start coordinate, takeoff coordinate, K-point, and height and slope functions for the inrun and landing. The same profile drives takeoff timing, collision, stance, distance measurement and rollout. The profile’s K-point selects the distance scoring band. [Profile interface](hill-geometry.mjs) · [Jump entry point](finland-jump.mjs)

An independently defined profile exercises the gate, lip, landing slope and flat outrun from start to stop. Its landing-distance check uses the analytical arc length of the straight slope. The Finland regression still matches 359 DOS terrain coordinates, 347 inrun height and angle observations, and the 109.25 m measured distance. After the refactor, a rerun against the full archived timing sweep matched all 96 cases across 53,141 ticks. [Independent profile test](hill-geometry.test.mjs) · [Finland geometry comparison](verify-finland-geometry.mjs) · [Takeoff timing sweep](takeoff-sweep.md)

### Gate, takeoff and flight across the other demo hills

The normal jump step matches nine K135, K170 and K220 replays across **6,215 consecutive ticks** summed from the gate to first contact. Each hill supplies a clean landing, an unprepared fall and an early release. The solver generates motion, takeoff impulses, ski and body control, impact and all 45 judge marks from replay input. The check supplies DOS terrain query results at their exact sampled positions. Scoring uses the calculated final distance interval and the measured unrounded prefix described below. [Jump comparison](recorded-jump.mjs) · [DOS traces](fixtures/cross-hill-jump-dos.json.gz) · [Regression](recorded-jump.test.mjs)

The expanded joint comparison found that the gate pose begins with zero target and rate fields. Ground alignment starts on the gate release tick, and the tuck template is the first to assign knee targets. The simulator now mirrors those writes. The initialized ski angles, leg extension and knee and torso angles match throughout the gate wait. [Gate animation](ski-animation.mjs)

| Hill | Early button schedule | Timer correction | Release | First contact | Full stop |
| --- | --- | ---: | ---: | ---: | ---: |
| K135 | 14 two-button ticks | 336 | 337 | 656 | 1391 |
| K170 | 3 left-only ticks, then 11 two-button ticks | 402 | 403 | 688 | 1508 |
| K220 | 14 left-only ticks | 400 | 401 | 626 | 1616 |

The early-release probes record the inrun slope at the midpoint used by the takeoff timer correction. The same capture also records the collision height and the separate height queries used for airborne ski pitch and leg extension. The archive contains the exact replay bytes for all nine cases. Pass `--jump-terrain --through-rollout --landing-side --judging` to the capture driver to reproduce the measurements. The instrumented guest captures agree with the unmodified DOS captures on the shared state fields at every compared tick. [Terrain probe](dos-terrain-probes.cjs) · [Capture driver](reference-capture.cjs)

All nine replays pass when the computed touchdown state and judging RNG feed directly into the rollout. These continuous comparisons cover **13,190** ticks summed from the gate through full stop. They use DOS terrain and landing-arc observations. The solver calculates rebound and recontact from the measured collision height. [End-to-end motion regression](recorded-jump.test.mjs)

### Landing-distance arithmetic across the demo hills

The standalone midpoint integration matches the DOS binary32 arc length, display distance truncated to the centimeter and scoring distance truncated to the half meter on all 11 replays. Two independent probe runs per replay agree across **8,864** midpoint samples summed over the replay set. The unmodified DOS runs agree on the touchdown state and all judge fields. The two Finland baselines also match every measured midpoint slope using the existing profile calculation. [Distance evidence](fixtures/landing-distance-dos.json) · [Distance regression](recorded-distance.test.mjs)

The live `--distance-probe` check reads the midpoint slopes from temporary guest stack memory, recomputes the complete integral and records the exact totals and a digest. The archived regression inputs retain the DOS accumulator before the final interval and its measured slope. The replay tests calculate the final interval from the predicted contact X and landing offset, then apply both distance truncations before computing judge totals. A test changes the reported distance and checks that the replay comparison detects the mismatch at contact. [Native measurement](dos-distance-evidence.cjs) · [Replay regression](recorded-jump.test.mjs)

`--verify-recorded-jump` feeds every fresh midpoint slope into the replay's landing calculation, beginning with a zero accumulator. The solver uses its calculated contact position and landing offset to choose the endpoint, then passes its distance and judging seed into rollout. All nine archived K135, K170 and K220 replays match across **7,438 measured midpoints** and **13,190 simulation ticks** through full stop. The fresh DOS runs also agree with the archived traces on **81 contact fields** per replay, including all 45 marks summed across the cases. The live verification retains the measurement digests, totals and comparison results. Other terrain inputs come from the existing trace archive. [Full-distance verification](verify-recorded-jump.mjs) · [Evidence](fixtures/landing-distance-dos.json)

```sh
node analysis/reference-capture.cjs /path/to/emulators/dist /tmp/finland-distance.csv --through-contact --judging --distance-probe
node analysis/reference-capture.cjs /path/to/emulators/dist /tmp/k135-replay.csv \
  --replay /tmp/clean-135.rpl --hill-k 135 --through-contact --verify-recorded-jump
node --test analysis/recorded-distance.test.mjs analysis/recorded-jump.test.mjs
```

### Motion across the other demo hills

The motion integrator and wind update match a clean jump and a type-4 fall on each of K135, K170 and K220, from gate release on tick 65 through full stop. The solver carries its calculated motion forward across all **8,294** consecutive steps summed across the six jumps. It uses DOS-measured terrain heights and surface angles for ground and contact, and measured prior controller state for ski angles, body scale, animation and queued impulses. During the 2,900 steps that stay airborne, it calculates height independently. The comparison also covers horizontal position, both velocities, energy loss, aerodynamic forces and the 20 airborne rebounds after first contact. [Motion comparison](recorded-motion.mjs) · [DOS traces](fixtures/cross-hill-motion-dos.json.gz) · [Regression](recorded-motion.test.mjs)

| Hill | Clean first contact | Clean full stop | Fall first contact | Fall full stop | Fall rebounds |
| --- | ---: | ---: | ---: | ---: | ---: |
| K135 | 657 | 1302 | 660 | 1466 | 9 |
| K170 | 733 | 1384 | 737 | 1532 | 6 |
| K220 | 732 | 1439 | 735 | 1561 | 5 |

Each pair of independent captures agrees on every shared motion sample. The second pass used Replay Studio for all six jumps. The archived scoring inputs contain the gate tick, takeoff button ticks, landing pulses, initial wind, seed and snow for regenerating the replays with zero mouse movement. Pass `--hill-k` and `--through-rollout` to `reference-capture.cjs` to capture the corresponding hill. [Replay setup](fixtures/cross-hill-judging-dos.json.gz) · [Capture driver](reference-capture.cjs)

### Fall rollout across the other demo hills

The K135, K170 and K220 fall rollouts also match when the solver generates the ski, knee and torso targets, tumble timing, rebound impulses and RNG sequence. Each test starts with the observed first contact and carries its own motion and controller state for **2,427** consecutive steps in total. DOS supplies the terrain measurements. In all three cases, one Practice run and two Replay Studio runs agree on the retained fields at every overlapping tick. At least two captures cover each compared tick. [Rollout comparison](recorded-rollout.mjs) · [DOS traces](fixtures/cross-hill-fall-rollout-dos.json.gz) · [Regression](recorded-rollout.test.mjs)

| Hill | First rebound queued | Immediate rebounds queued | Delayed rebounds queued |
| --- | ---: | --- | --- |
| K135 | 673 | 735, 798, 856, 895, 936 | 1052, 1135, 1237 |
| K170 | 750 | 819, 1095 | 905, 968, 1051 |
| K220 | 748 | 816 | 907, 972, 1035 |

The replay inputs are the zero-mouse-motion fall cases in the scoring archive. Add `--landing-side` to the capture command to collect the initial leading and trailing ski indices. All three unprepared falls have DOS leading-ski index 1 from the gate through contact. [Scoring inputs](fixtures/cross-hill-judging-dos.json.gz) · [Capture driver](reference-capture.cjs)

### Clean rollout and braking across the demo hills

The comparison exposed a stale second-leg extension rate when the rollout starts with both rates stored explicitly. At the standing transition, DOS sets each leg’s rate to `0.4000000059604645` extension units per second. The simulator had retained the second leg’s landing rate of `2`. Standing and braking now update both rates together. [Template transition](finland-rollout.mjs) · [Regression](recorded-rollout.test.mjs)

The four clean runs match over **2,441** consecutive rollout steps summed from first contact to full stop. The solver carries the motion, joints and wind forward from observed DOS contact state. The check supplies the terrain height and angle and the exact binary32 slope queries for braking. Two instrumented and two unmodified Replay Studio runs per hill agree on the retained fields at overlapping ticks. Both instrumented runs agree on all **610** current-slope measurements and all four forward-slope measurements used by the controller. [Clean rollout traces](fixtures/cross-hill-clean-rollout-dos.json.gz)

| Hill | First contact | Standing | Braking | Full stop |
| --- | ---: | ---: | ---: | ---: |
| K105 | 693 | 834 | 870 | 1131 |
| K135 | 657 | 798 | 917 | 1302 |
| K170 | 733 | 874 | 1117 | 1384 |
| K220 | 732 | 873 | 1225 | 1439 |

After the standing timer exceeds 0.5 seconds, the controller first requires a slope greater than −0.6. It compares the slope five units ahead with the current slope after that threshold passes. At the braking tick the forward slope exceeds the current slope in all four runs. The `--braking-slopes` flag adds the two measurements using a temporary DOS guest copy. The probe checks the original executable’s SHA-256 before adding the two stores. [Slope probe](dos-terrain-probes.cjs) · [Capture driver](reference-capture.cjs)

### Contact detection during rollout

The normal rollout step integrates airborne height and tests contact against the DOS-measured collision height at its computed position. The probe captures the original integrator’s terrain result before the contact test and covers **7,423** timeline samples from touchdown through full stop across four clean jumps and six falls. At least two independent measurements agree at every tick. The solver matches DOS through all **37 rebounds and recontacts**, including 17 in the three early releases. A regression flips the expected airborne flag at a recontact and verifies that the comparison reports the disagreement on that tick. [Rollout comparison](recorded-rollout.mjs) · [Regression](recorded-rollout.test.mjs)

### Browser input sampling

An engine-neutral recorder converts timestamped mouse movement and button changes into 70 Hz input frames. Each tick consumes events through its end boundary. Events with the same timestamp retain their delivery order. Late arrivals go into the next unprocessed tick. The browser binding can use the hosting window’s performance clock and animation-frame timestamps. Its versioned JSON replay preserves movement, held buttons and the order of button transitions. [Recorder](fixed-tick-input.mjs) · [DOM event timestamps](https://dom.spec.whatwg.org/#dom-event-timestamp) · [HTML animation frames](https://html.spec.whatwg.org/multipage/imagebitmap-and-animations.html#animation-frames)

The fixed-timestep loop advances the simulation once per elapsed input tick before rendering. It catches up after a missed animation frame and exports only the ticks consumed through the simulation’s stop. The regression injects a one-second gap, verifies each step and the recorded prefix, and checks cancellation during catch-up and between renders. [Simulation loop](fixed-tick-loop.mjs) · [Loop tests](fixed-tick-loop.test.mjs)

### Catch-up after a long frame gap

The input recorder now stops catch-up at the last tick consumed by the simulation. In three Chromium runs that simulated a two-hour frame gap, the previous loop prepared 504,000 input frames for a simulation that ended on its fourth tick. It took **40.6–48.4 ms**. The updated loop generated those four ticks in **0–0.2 ms** on the same clock, with identical recordings. Events enqueued during catch-up stay queued for the next advance. [Browser capture](fixtures/browser-catchup.json) · [Recorder regression](fixed-tick-input.test.mjs)

A same-window Chromium tab switch yielded a **321.2 ms** gap between animation frames. The next callback advanced **23 simulation ticks**. The regression reproduces the complete recording from its archived trusted event timestamps and frame times. The browser reported the page as visible throughout that probe, so the capture covers catch-up after a gap in animation frames. [Loop regression](fixed-tick-loop.test.mjs)

A fresh Chromium run also reproduced the native Finland K105 replay with six same-tick button sequences during two main-thread stalls. It landed at **76.91 m on tick 617** and stopped on **1219**. The DOS file, 70 Hz recording and trajectory hashes matched the previous verification. [DOS playback baseline](fixtures/finland-k105-subtick-buttons-dos.json.gz) · [Fresh browser capture](fixtures/browser-catchup.json)

### Rendering cadence comparisons

The same synthetic event stream emits 70 identical frames at 60 Hz rendering, 144 Hz rendering and after a one-second frame stall. A Chrome smoke test ran the binding with synthetic DOM mouse events and real animation-frame callbacks. It checked movement totals, both button presses, release outside the target, focus loss and replay round-trip. [Input regression tests](fixed-tick-input.test.mjs)

The browser verification harness feeds the DOS-sampled controls for the bundled clean replay and the three live Practice captures through the browser mouse binding. Chrome produced identical JSON replays with simulated 60 Hz and 144 Hz rendering and with all render updates deferred until the last input tick. The round-tripped controls match all 2,403 recorded input samples, including 25 nonzero vertical mouse counts in the clean jump. The checked motion, ski angles, stance and RNG match through contact and across 2,283 rollout samples, including the first contact tick of each case. All 20 judge marks, total points and four stop ticks match. [Browser verification harness](browser-dos-input-check.mjs)

In the browser-clock runs, Chrome advances the model in each animation-frame callback from the gate through full stop. The clean case matches all 1,130 DOS simulation steps and stops at tick 1131. The right-first fall matches all 1,181 steps, including the rebound sequence, and stops at tick 1182. Both runs export the same input records as the simulated cadence runs. Running those exports again matches the live simulation at every compared tick. The test schedules synthetic mouse events in the middle of their known DOS sample windows and lets Chrome assign the timestamps. The clean fixture supplies controls through contact and the test uses neutral inputs on its remaining rollout ticks. Each run starts with the recorded wind and RNG seed. Physical mouse latency, sensitivity and DOS event arrival times remain unmeasured. To rerun the check, serve the workspace root on a local HTTP origin, open a page on that origin in a foreground tab, and run these commands in the browser console.

```js
const { verifyBrowserDosInputs } = await import('/analysis/browser-dos-input-check.mjs');
await verifyBrowserDosInputs(document.body, { browserClock: true });
await verifyBrowserDosInputs(document.body, { browserClock: 'practice-right-first' });
```

### Browser export to DOS Replay Studio

Chrome recorded scripted mouse input for the clean and one-button runs and exported both recordings as new v2.00 `.RPL` files. The exporter writes a fresh payload and checksum from the 70 Hz samples and the supplied starting conditions. The DOS binary loaded both files in Replay Studio. The comparison matched sampled controls, motion, animation, judges and RNG through full stop across 2,334 consecutive simulation ticks. Three independent clean captures and two independent fall captures together cover every tick. [Replay exporter](replay.mjs) · [Format and limits](replay-format.md#exporting-a-browser-recording-for-dos-comparison) · [Export tests](replay.test.mjs)

| Browser export | Distance | First contact | DOS stop | Judges’ marks |
| --- | ---: | ---: | ---: | --- |
| Clean | 109.25 m | 693 | 1131 | 20, 19, 20, 19.5, 20 |
| One-button fall | 54.59 m | 529 | 1205 | 5, 6.5, 7.5, 7.5, 7 |

### Browser replay export on K135, K170 and K220

Chromium recorded a clean jump and a type-4 fall on each of the other three demo hills under pointer lock. Every exported `.RPL` preserved the hill, wind, seed, snow and all 70 Hz input samples. Fresh Replay Studio runs of the new files matched the browser trajectory across **8,678 consecutive ticks** summed over the six jumps. The replays also matched all 30 judge marks and all six stop ticks. Repeated captures supplied the two ticks missed by the first passes. [Chromium and DOS evidence](fixtures/cross-hill-browser-dos.json) · [Regression](cross-hill-browser.test.mjs)

| Hill | Clean landing and stop | Fall distance and stop |
| --- | --- | --- |
| K135 | 94.09 m, tick 1302 | 95.44 m, tick 1466 |
| K170 | 99.55 m, tick 1384 | 101.18 m, tick 1532 |
| K220 | 101.10 m, tick 1439 | 102.50 m, tick 1561 |

The browser verifier uses the same per-tick terrain lookups as the Node comparisons. It uses the archived DOS terrain observations and landing-distance evidence for each route. All six test schedules use zero vertical mouse movement. [Terrain lookups](recorded-terrain.mjs) · [Reproduction](replay-format.md#checking-browser-exports-on-the-other-demo-hills)

### K170 steering through Chromium and DOS

Two Chromium runs produced identical 70 Hz recordings and `.RPL` exports with active steering. The recorder retained +200 and −300 raw counts on ticks 421 and 438. The native replay stored +127 and −128. Two opposed movements within tick 476 produced a single sampled count of +10. The DOS trace spent 11 flight ticks at negative pitch saturation and 69 at positive saturation. [Steering traces](fixtures/k170-steering-browser-dos.json.gz)

Two unmodified DOS playbacks of the Chromium export each matched **126 fields on all 1,602 ticks**, including the type-4 fall at **64.50 m on tick 637**, all five judge marks and the stop on **tick 1603**. An instrumented playback fed the solver all **605 measured midpoint slopes** to recompute the landing distance from zero and matched the captured approach and rollout. The Chromium check used terrain queries captured for this route. [Regression](cross-hill-browser.test.mjs)

### K135 and K220 steering through Chromium and DOS

The K135 jump applied the early-release correction on **tick 336** and became airborne on **tick 337**. Active steering reached both pose limits, and the run ended in a type-4 fall at **61.06 m on tick 557**. The K220 run used smaller steering inputs, began landing preparation on **tick 701**, accepted the second landing press on **tick 722**, and landed upright at **101.12 m on tick 732**. [K135 trace](fixtures/k135-steering-browser-dos.json.gz) · [K220 trace](fixtures/k220-steering-browser-dos.json.gz)

Two independent Chromium runs per route produced identical recordings and replay bytes. Fresh unmodified DOS playbacks matched **126 fields across 2,891 consecutive ticks** summed over the two jumps, including all ten judges’ marks. The K135 fall stopped on **tick 1454** and the K220 jump stopped on **tick 1439**. One repeat filled a missed K220 poll. Instrumented playbacks integrated all **562 K135** and **867 K220** midpoint slopes from zero and reproduced both measured distances. The browser runs use captured terrain queries for their respective routes. [Cross-hill steering regression](cross-hill-browser.test.mjs) · [Reproduction](replay-format.md#checking-browser-exports-on-the-other-demo-hills)

### Trusted Chrome input under pointer lock

Chromium granted pointer lock with unadjusted movement. A DevTools mouse stream using Chrome’s current event timestamps verified both button lead orders over separate 70 Hz ticks. Unlocking while the right button was held cleared it in the next sampled frame. Before unlock, a relative move produced the requested `+7` horizontal and `−5` vertical counts. Chromium marked the delivered mouse events trusted. [Playwright check](browser-pointer-lock-check.mjs) · [Pointer Lock working draft](https://www.w3.org/TR/pointerlock/) · [Chrome DevTools mouse input](https://chromedevtools.github.io/devtools-protocol/tot/Input/#method-dispatchMouseEvent)

The same check delivered a full jump through the locked target using DevTools timestamps assigned to the middle of each scheduled input tick. One extra downward count on DOS tick 410 produced a clean **110.24 m** landing on tick **694** and a stop on tick **1129**. Three fresh DOS Replay Studio runs of the exported `.RPL` each covered all **1,128 ticks**. They matched the sampled buttons and vertical counts, all 16 fields hashed by the live Chrome simulation, the five judge marks and the **128.5** total points. The Node regression also checks the wider rollout field set against the DOS archive. The browser run uses injected mouse events. Physical device latency, sensitivity and DOS event arrival times remain unmeasured. [Chrome and DOS trace](fixtures/finland-k105-pointer-lock-dos.json.gz) · [Replay regression](browser-pointer-lock-check.test.mjs)

Call `verifyBrowserPointerLock(page, workspaceRoot)` from a Playwright Chromium session on the workspace host. It opens a temporary test page and returns the recorded JSON as base64-encoded gzip in `jsonGzip` and the DOS replay as base64 in `dosReplay`. Decode the latter to a file and pass it to `reference-capture.cjs` with `--replay`, `--through-rollout` and `--judging` to repeat the DOS capture.

### Chromium-assigned timestamps over a full jump

The first run with host-paced input and Chromium-assigned timestamps sent events halfway through each tick and waited for each reply. Chromium timestamped a steering move **2.3 ms after tick 367 closed**. A trial with independent midpoint sends also missed the gate window. The harness now sends at **2 ms into each window** without waiting for the previous reply. It checks each sampled frame before advancing the physics and reports the planned controls, sampled controls, host sends and nearby browser timestamps at the first difference. Delaying the gate press by 15 ms reproduced a first mismatch on **tick 65**. [Timing harness](browser-pointer-lock-check.mjs) · [Clock and mismatch evidence](fixtures/finland-k105-browser-clock-dos.json.gz)

Two independent Chromium runs supplied their own timestamps for all **33** scripted mouse events and reproduced the existing pointer-lock recording and replay byte for byte. Across the runs, **22** callbacks arrived after their target tick's boundary and before the simulator processed that tick. Replaying the timestamp and delivery observations through the recorder reproduces the same button edges and vertical counts. Two fresh DOS playbacks each matched all **124 archived fields over 1,128 consecutive ticks**, including the **110.24 m** landing on tick **694**, all five judge marks, and full stop on **1129**. Physical mouse timing remains unmeasured. [Regression](browser-pointer-lock-check.test.mjs)

Call `verifyBrowserPointerLock(page, workspaceRoot, undefined, { liveClock: true })` to repeat the full-jump probe. The returned `clock` records host send times, Chromium event timestamps and callback times relative to the simulation start. On a sampling mismatch the error carries `inputDifference` with the first differing DOS tick and nearby observations.

### Pointer lock exit and re-entry

A trusted Chromium probe exited pointer lock while the left button was held. The recorder released that button, then captured two moves and a right click over the unlocked target. The interval added **134 vertical counts** and a press and release to the 70 Hz replay. [Browser event and recording trace](fixtures/browser-pointer-lock-lifecycle.json)

`runFixedTickLoop(target, { pointerLockOnly: true, ... })` keeps the tick clock running through unlock, releases held buttons and waits for the target to regain pointer lock before accepting new motion or presses. The repeat recorded zero movement or button edges during the unlocked interval after the release, then accepted the next locked move and right-button press. The browser verification harness exercises the same filter after playback. The binding also supports callers that intentionally sample unlocked input. [Loop](fixed-tick-loop.mjs) · [Regression](fixed-tick-loop.test.mjs) · [Chromium verification](browser-pointer-lock-check.mjs)

With the lock filter enabled, the **42.55 m fall** and **62.51 m clean landing** produced the same recording hashes and byte-identical native DOS exports. A clean-landing attempt first exposed a host dispatch delay. Chromium timestamped that steering move 0.63 ms after tick **430** closed, and the verifier identified the missed tick. A repeat delivered the planned stream. [Native input and playback evidence](fixtures/finland-k105-fast-practice-dos.json.gz)

### DOS guest ticks against the host clock

The capture drivers can save monotonic host timestamps alongside the DOS tick and sampled controls. The timing analyzer brackets each counter transition between consecutive host reads. Its rate bounds account for when a read lands within a tick or skips a tick. The runs below use the same 40,000-cycle DOSBox configuration, guest executable and emulator WebAssembly. The two wrappers differ in their host yield window, which is 24 ms for stock and 2 ms for the capture wrapper. [Clock recorder](dos-host-clock.cjs) · [Timing analyzer](dos-tick-timing.mjs)

| Finland K105 mode | Stock wrapper | Capture wrapper |
| --- | ---: | ---: |
| Bundled clean replay | 26.97–26.98 ticks/s | 26.96–26.98 ticks/s |
| One-button fall replay | 25.77 ticks/s | 25.74–25.76 ticks/s |
| Live Practice, two right-first runs | — | 26.80–27.12 ticks/s |

The table uses guest ticks 100 through 1100. The clean replay needed about **37 host seconds** for those 1,000 steps. The stored physics timestep remained the binary32 value for **1/70 second**. Both wrappers matched the two Finland rollout baselines. The eight captures supplied **9,260** matching completed tick samples. Each stock clean capture missed one drawing sample that the capture-wrapper runs supplied. [Clock and rollout evidence](fixtures/finland-k105-dos-host-clock.json.gz) · [Regression](dos-tick-timing.test.mjs)

The lower-frequency stock capture requested polls every 8 ms instead of 1 ms and read fewer fields. Over the common tick 100–700 interval, the rate bounds overlapped at about **28.64 ticks/s**. All **612** drawing samples it retained through contact matched the denser capture.

All 18 scripted inputs in the two live runs appeared on their intended guest steps. The interval from host dispatch to the first completed observation was **24.1–43.1 ms**, including the wait for the next guest update and the delay until the host observed it. This measures software injection in the local emulator. Physical mouse response and timing on DOS hardware remain unmeasured.

Add `--host-clock` to either capture driver to save the timing sidecar, including the emulator wrapper and WebAssembly hashes. Run `node analysis/dos-tick-timing.mjs capture.csv 100 1100` for the same interval. The analyzer checks that the sidecar belongs to the CSV before calculating the bounds.

### DOSBox CPU cycles and replay pace

The cycle sweep kept the Finland K105 replay, guest executable, emulator WebAssembly and capture wrapper fixed. The measured pace changed with the cycle setting. The stored physics timestep remained the binary32 value for 1/70 second. [Cycle observations](fixtures/finland-k105-dos-cycle-timing.json.gz)

| DOSBox cycles | Guest ticks per host second, ticks 100–450 |
| ---: | ---: |
| 8,000 | 5.98 |
| 16,000 | 11.69 |
| 40,000 | 25.36–25.37 |
| 64,000 | 35.03–35.06 |
| 100,000 | 69.70–70.07 |

Three full 100,000-cycle captures per replay measured **67.71–68.51 ticks/s** for the clean jump and **68.35–68.83 ticks/s** for the one-button fall over ticks 100–1100. The full captures used frame callbacks. Repeated runs and exact field matches against the independent slower trace also corroborated samples taken outside drawing. A shorter 2 ms polling run supplied the fall's remaining sample at tick 337. The combined evidence covers all **2,334** guest steps through full stop across both baselines, with zero differing fields. [Timing and baseline regression](dos-cycle-timing.test.mjs)

Live software input still depended on when the emulator sampled the press. The strict 100,000-cycle Practice probe requested push-off on **65** and first observed it on **67**. Two unconstrained gate probes first drew the jumper moving **14.6 ms** and **84.4 ms** after host dispatch, with one and six guest ticks between the last read before dispatch and the first phase-2 draw. The second observation already had the jumper moving. These intervals include the wait for a qualified read. A separate adaptive takeoff probe timed out waiting to observe its single-button lead. Physical mouse timing remains unmeasured.

Pass `--cycles 100000 --host-clock --through-rollout --frame-samples --landing-side --judging` to the replay capture driver for the full measurement. Add `--until-tick 460 --poll-ms 2` for the shorter, alternate polling run. The sidecar records the cycle setting and sampling options. The driver retries Play with a longer press if the first press leaves Replay Studio at its initial tick. The longer press started the short 8,000-cycle capture.

### Native Practice input at 100,000 cycles

Live Practice saved a **42.55 m fall** and a **62.51 m clean landing**. Unmodified Replay Studio reproduced contact on ticks **491** and **567**, full stop on **1238** and **1143**, and all ten judge marks. The live and replay runs agreed on position, velocity and the other shared non-input fields except for `phase`. Keeping both buttons down beyond takeoff held live Practice in phase 6 while Replay Studio switched to phase 7. This affected five observed fall ticks starting on **343** and one clean-landing tick on **349**. The exact-export check rejects the held phase transition on tick 343. [Native captures and regressions](dos-fast-practice.test.mjs)

The fall supplied 1,138 drawing samples and 98 additional snapshots corroborated against the matching replay tick. The clean landing supplied 650 drawing samples and 492 corroborated snapshots, including first contact, which the live drawing sampler missed. The fast live runs measured **69.97–70.02** and **67.66–67.72 guest ticks/s**. [Clock samples, native saves and playback traces](fixtures/finland-k105-fast-practice-dos.json.gz)

Chromium delivered scripted pointer-lock events using browser-assigned timestamps for the two native replay schedules. Both exports matched the native files byte for byte. The 70 Hz browser traces matched the 16 compared trajectory fields at every Replay Studio tick, including both full stops. [Browser scenarios and recordings](fixtures/finland-k105-fast-practice-dos.json.gz)

An intermediate probe recorded a qualifying draw on tick 74 that the polling scheduler missed. It dispatched the gate release after tick 367 and produced a different jump. The opt-in `observeLate` plan now wakes on the qualifying draw. In the rerun the gate opened on **65**, the right takeoff lead registered on **336**, and the landing presses registered on **500** and **522**. An initial relative movement of +1 registered as +76 during the inrun on tick 100. Flight samples then registered as **+3, −5 and +8** on their requested ticks. With the first movement sent in flight, the emulator had delivered +78 from +3. These measurements cover the emulator input path. [Capture driver](finland-live-capture.cjs)

Use `gate --gate-plan plan.json --motion-file motion.json --native-replay practice.rpl --host-clock --cycles 100000` to repeat the draw-driven probe with the archived `plan` and `motion`. The capture records each requested tick and its dispatch boundary. The native replay records the effective gate, takeoff and landing inputs and the flight movement window.

### Chromium input near a 70 Hz tick boundary

Two independent Chromium pointer-lock runs assigned DevTools timestamps 0.25 ms before and after selected tick boundaries. The delivered trusted DOM timestamps fell 0.14–0.31 ms from those boundaries. The recorder put the left and right takeoff presses on DOS ticks 336 and 337, and kept the opposite vertical counts of +2 and −1 on ticks 410 and 411. Both runs produced byte-identical JSON recordings and DOS replays. The archived `scenario` reproduces the timing probe when passed to `verifyBrowserPointerLock`. [Browser verification](browser-pointer-lock-check.mjs) · [Recorded timestamps and DOS traces](fixtures/finland-k105-tick-boundary-dos.json.gz)

Three independent DOS playbacks matched all 1,163 input samples and all 16 motion, animation and RNG fields in the Chromium trajectory. The jump landed at 105.88 m on tick 682, incurred a type-4 fall and stopped on tick 1164. All five judge marks and the 86.9-point total matched. This measures tick assignment for injected events under Chromium pointer lock. [Replay regression](browser-pointer-lock-check.test.mjs)

### Deferred animation frames during boundary input

Two new Chromium runs deferred the simulation's animation-frame callbacks across DOS ticks **334–341** and **408–415** while the browser continued delivering mouse events. The four boundary events arrived **8.4–30.5 ms after their boundary** and reached the recorder before the simulation processed their target ticks. The resumed callback processed each eligible tick in order. Both runs reproduced the same 70 Hz input recording, `.RPL` bytes and trajectory digest as the scheduled boundary probe. [Browser timing evidence](fixtures/finland-k105-deferred-frames.json)

Two fresh DOS Replay Studio runs of the deferred-frame exports each matched all **124 archived fields on 1,163 consecutive ticks**, including the five judge marks and stop on tick 1164. To repeat the Chromium check, pass the tick-boundary archive's `scenario` with `frameStalls: [[334, 341], [408, 415]]` to `verifyBrowserPointerLock`. The test measures delivery while simulation callbacks are deferred and uses scripted DevTools mouse events. [DOS trace](fixtures/finland-k105-tick-boundary-dos.json.gz) · [Browser regression](browser-pointer-lock-check.test.mjs)

### Coalesced movement during a Chromium main-thread stall

A separate probe occupied Chromium’s main thread for about **114 ms** during takeoff and steering. The takeoff button events kept their timestamps. Chromium combined the steering moves into a single legacy `mousemove` with a vertical delta of +1. The first input difference was tick **410**, which received zero counts, and tick 411 received +1. DOS playback of that recording landed at **105.87 m** and matched the browser trajectory through tick 1164. [Before and after evidence](fixtures/finland-k105-main-thread-stall.json)

Under pointer lock, the browser recorder now uses the constituent samples of a `pointermove` batch whose event timestamp and movement totals match the corresponding `mousemove`. Each movement keeps its own timestamp. The recorder uses the original `mousemove` when a matching batch is unavailable. Two Chromium reruns put +2 on tick 410 and −1 on tick 411 even though the coalesced group arrived about 71.5 ms after the boundary. Both exported the original boundary probe's bytes and restored its **105.88 m** landing. Fresh DOS playback matched **124 fields on all 1,163 ticks**, all five judge marks and the stop tick. Add `blockMainThread: true` to the deferred-frame scenario to repeat the Chromium probe. [Recorder](fixed-tick-input.mjs) · [Browser regression](browser-pointer-lock-check.test.mjs) · [Coalesced pointer events](https://www.w3.org/TR/pointerevents3/#coalesced-events)

The stall reruns schedule inputs 0.75 ms on either side of a boundary. In a tighter probe, Chromium reported both button presses within the same tick despite the assigned timestamps straddling the boundary. The saturated-input scenario also reproduced its original replay bytes and trajectory with the new recorder.

### Saturation across coalesced movement batches

A Chromium stall of about 114 ms combined movements from ticks **410–413** into nine- and ten-sample pointer batches. The ten-sample batch summed to zero on both axes. Its four vertical tick totals were **+130, −150, +14 and +6**. The browser JSON retained all four totals and the Practice export stored **+127, −128, +14 and +6**. The recorder received the source samples 43–72 ms after their scheduled boundaries and before processing their respective ticks. Each stalled recording matched its unstalled run byte for byte.

The probe initially delayed takeoff edges outside the declared stall window, retroactively missing tick 336. The harness now delays only events inside a declared stall. The jumps also contacted before the end of the scheduled browser movement. The direct encoder retained a count of +1 at tick 649, when Replay Studio read zero. The Practice exporter uses the actual contact tick as the end of the movement interval, while the JSON preserves the later raw counts.

Two fresh DOS playbacks per Practice export matched the recorded controls, trajectory, judge marks and stop across **2,468 consecutive ticks** summed over the two jumps. The nine-sample case ended at **61.35 m**, with contact on **573** and stop on **1246**. The ten-sample case ended at **69.41 m**, with contact on **597** and stop on **1224**. Pass the archived `scenario` to `verifyBrowserPointerLock` to reproduce either timing probe. Both use scripted Chromium input. [Browser and DOS evidence](fixtures/finland-k105-coalesced-saturation-dos.json.gz) · [Regression](browser-pointer-lock-check.test.mjs)

### Multiple button edges within one tick

Two live Finland K105 Practice runs applied six ordered sequences of button edges between consecutive 70 Hz updates. A complete left tap on tick **65** left the gate closed. A complete right tap on **335** left the jumper in the inrun posture. On **336**, the right button went down first and the left followed within the same tick, so DOS sampled both. A right release and repress on **342** kept both sampled as held. On **349** DOS sampled both released, and a complete two-button tap on **600** left landing preparation inactive. The jump began on tick **68**, fell on contact at **76.91 m on tick 617**, and stopped on **tick 1219**. Buttons sampled during rollout on ticks 630 and 642 are absent from the native replay. [Practice input and captures](fixtures/finland-k105-subtick-buttons-dos.json.gz)

The Chromium verification harness now delivers and checks an explicit sequence of button states inside one input window. Three pointer-lock runs, two with main-thread stalls, retained all six ordered sequences in the JSON recording. During the stalls, edges arrived **29–129 ms** after their scheduled tick boundaries and before the simulator processed those ticks. All three runs produced identical recordings and byte-identical copies of the DOS Practice replay.

The two unmodified Replay Studio playbacks agreed with live Practice on **124 shared state fields across 1,218 consecutive ticks**, including the five judge marks and the stop tick. One run supplied two ticks missed by the other. A separate instrumented run used the Chromium export directly and recomputed the landing distance from **681** measured slopes. The browser check uses scripted events. [Browser harness](browser-pointer-lock-check.mjs) · [Regression](browser-pointer-lock-check.test.mjs)

For Chromium, pass the archived `scenario` to `verifyBrowserPointerLock`. Add `blockMainThread: true` and `frameStalls: [[334, 344], [598, 603]]` to repeat the delayed case. For a fresh DOS Practice run, save the archived `plan` to JSON and pass `gate --gate-plan plan.json --native-replay practice.rpl` after the emulator path and output CSV in `finland-live-capture.cjs`.

### Live mouse saturation and replay export

Live DOS Practice sampled +128 and +200 as +127, and −129 and −300 as −128. Two events of +200 and −190 in the same tick became +10. The simulator and the live export option now share the per-tick clamp. The browser JSON keeps the raw totals. The encoder also preserves the original unsigned snow intensity byte, which was 229 in this run. [Sampling rule](flight-controls.mjs) · [Replay export options](replay-format.md#exporting-a-browser-recording-for-dos-comparison)

Chromium under pointer lock repeated the live Practice controls with its measured wind and seed. The first relative event sent to the DOS emulator as +1 was observed as +76. The Chromium probe uses the measured +76 for that tick and tests the remaining raw movements unchanged. DOS Replay Studio played the resulting browser export twice. Both playbacks, live Practice and the live Chrome simulation agree on the compared state across **1,190** consecutive ticks, including all five judge marks. The run contacts at **64.00 m on tick 567** and stops on **tick 1191**. This test verifies game-level counts, and device sensitivity remains unmeasured. [Three-way capture](fixtures/finland-k105-live-mouse-dos.json.gz) · [Regression](browser-pointer-lock-check.test.mjs)

The archive includes the input motion pairs as `motion` and the browser configuration as `scenario`. For a fresh live DOS run, save `motion` as JSON and pass `--gate-tick 65 --lead-tick 336 --motion-file path --through-rollout` to `finland-live-capture.cjs` with the `left` lead. Pass the archived `scenario` as the third argument to `verifyBrowserPointerLock` to reuse the recorded starting conditions in Chromium.

### Held buttons in live Practice replays

Chromium recorded a held gate press, a three-tick right-button lead and two held landing buttons under pointer lock. Its export matched the native Practice `.RPL` byte for byte. Two DOS Replay Studio runs of those bytes matched live Practice and the Chromium simulation across **1,135** consecutive ticks. Contact occurred on **tick 563** at **62.91 m**, with a stop on **tick 1136** and a total of **30.5 points**. The browser recording preserves both release edges on tick 349. The DOS file stores the effective actions, including a one-button takeoff count for the right lead and one pulse per landing button. [DOS and Chromium traces](fixtures/finland-k105-held-replay-dos.json.gz) · [Regression](browser-pointer-lock-check.test.mjs)

Holding the gate button through tick 99 produced the same native replay bytes, but left live Practice in phase 2 through tick 99. Replay Studio had already entered phase 3 on tick 85. The gate counter also differed through stop. The Practice exporter rejects the exact replay conversion at tick 85 and the full button timeline remains in the JSON recording. [Practice export](practice-replay.mjs) · [Format and limitations](replay-format.md#exporting-held-practice-controls)

To repeat either DOS run, save the archived `livePlan` or `latePlan` as JSON. Pass `gate --gate-plan path --native-replay output.rpl` after the emulator path and output CSV in `finland-live-capture.cjs`. Omitting `endTick` runs the plan through full stop. For Chromium, pass the archived `scenario` to `verifyBrowserPointerLock`.

### Native Practice exports on K135, K170 and K220

Three live Practice captures held the gate button from ticks **65–74**, used a staggered takeoff, steered in flight and sampled +12 during rollout on **tick 950**. K220 was airborne on that rollout tick. Each browser JSON retained the held controls and the rollout movement. The compact exports matched the native Practice files byte for byte in two Chromium runs per route. They stored the single gate pulse, the takeoff counts used on the ramp and the vertical motion through contact.

| Hill | Distance | First contact | Full stop |
| --- | ---: | ---: | ---: |
| K135 | 72.00 m | 548 | 1306 |
| K170 | 70.29 m | 603 | 1387 |
| K220 | 85.78 m | 648 | 1480 |

Live Practice and Replay Studio matched on **123 non-input fields across 4,170 consecutive ticks** summed over the routes, including all 15 judge marks. A fresh Replay Studio run of each browser export reproduced the results. One K170 polling gap in that pass was covered by the complete run of its byte-identical native replay. The browser verifier used the measured terrain queries for each route and integrated all **2,058** landing slopes from zero. The input probe reproduced the first in-flight count as sampled by DOS and sent +200 and −190 separately on the next selected tick, which DOS recorded as +10. [Native saves and traces](fixtures/cross-hill-practice-browser-dos.json.gz) · [Regression](cross-hill-browser.test.mjs)

For a fresh Practice capture, save the archived `plan` and `motion` as separate JSON files. Pass `gate --hill-k 135 --gate-plan plan.json --motion-file motion.json --native-replay practice.rpl` after the emulator path and output CSV in `finland-live-capture.cjs`, substituting the target K-point. To repeat the Chromium check, rebuild the scenario with `prepareRecordedBrowserReplay` using the saved terrain and distance evidence. Supply `decodeMeasuredSlopes(distanceEvidence)` as the evidence’s `slopes` array. Use the archived `scenario.controls` and set `practiceReplay: true` to include the held and rollout inputs.

### Gate timeout and missed-takeoff replays

The Chromium check now ends when the gate disqualifies a jumper. Practice, Replay Studio and Chromium agree through **tick 1085**, with a distance of zero, zero counted judges and **−129 points**. The Chromium export matches the native Practice file byte for byte. [DOS and Chromium traces](fixtures/finland-k105-replay-edges-dos.json.gz) · [Regression](browser-pointer-lock-check.test.mjs)

Two missed-takeoff jumps also export byte-identical native replays. A gate start on tick 65 lands at **23.26 m on tick 426** and stops on **tick 1207**. A start on the last accepted gate tick, 1084, lands at **24.15 m on tick 1447** and stops on **tick 2218**. Both are type-5 falls. The late case exposed a fixed tick-900 cutoff in the comparison harness. It now uses the observed contact tick for complete live captures. [Live comparison](takeoff-sweep-compare.mjs)

Both missed jumps have a zero motion start tick. The late jump still stores tick 1447 as its contact endpoint, beyond the movement array's capacity. The decoder treats a zero start as an empty interval. Replay Studio can report nonzero values in its unused mouse field before and at contact. The trace retains those readings. The jump controller consumes no vertical motion from them. Two Replay Studio runs per missed jump cover every tick, and the three cases match across **4,507** consecutive simulation samples summed across the runs. [Replay format](replay-format.md#exporting-held-practice-controls)

### Missed takeoffs on K135, K170 and K220

Each replay contains one left-button sample to start from the gate. All three jumps remain in phase 3 while airborne and end in type-5 falls. K220 starts on tick 1084, the last permitted gate tick. The capture includes all eight K220 rebounds after its late contact.

| Hill | Gate tick | Distance | First contact | Full stop | Rebounds |
| --- | ---: | ---: | ---: | ---: | ---: |
| K135 | 65 | 28.46 m | 425 | 1398 | 5 |
| K170 | 65 | 33.50 m | 502 | 1462 | 4 |
| K220 | 1084 | 39.23 m | 1538 | 2613 | 8 |

Two pointer-lock runs per hill produced identical Chromium recordings and DOS exports. The two unmodified Replay Studio playbacks per export agree on all **126 captured fields** across **5,470 consecutive tick samples** summed over the three jumps. The solver matches using route-specific DOS terrain observations. An instrumented playback of each export also recomputed distance from zero using all **963 measured midpoint slopes** and matched the five judge marks, total and stop tick on each hill. The exports use an empty motion interval with both endpoint fields zero. [K135 trace](fixtures/k135-missed-browser-dos.json.gz) · [K170 trace](fixtures/k170-missed-browser-dos.json.gz) · [K220 trace](fixtures/k220-missed-browser-dos.json.gz) · [Regression](cross-hill-browser.test.mjs)

To repeat a DOS capture, decode the fixture’s `sourceReplay` from base64 and pass that file to `reference-capture.cjs` with `--replay`, `--hill-k`, `--through-rollout`, `--landing-side` and `--judging`. Add `--jump-terrain --verify-recorded-jump` to compare a complete capture with the solver and recalculate the landing distance using the measured slopes.

### Offline verification of DOS rollout captures

The capture driver now saves every sampled landing slope as binary32 in the adjacent `.distance.json` file. The offline verifier checks the CSV and replay hashes and the slope query digest, requires the same executable hash and exact agreement on overlapping completed ticks, and rejects a timeline with any remaining gap. It feeds every slope from the lip to the calculated landing point into the replay comparison.

Six fresh captures reproduced all three missed-takeoff results using the **963 measured slopes** retained in their regression fixtures. The primary K170 capture alone failed at tick **637**. A second capture supplied that completed tick, and the combined comparison matched through tick **1462**. Fresh Chromium runs also recomputed all three distances from zero, matched the trajectories through stop and produced byte-identical DOS exports. The full-replay verifier now requires the final DOS sample to match a simulated stop. The regression drops K170's tick **1462** and confirms that the matching prefix through tick **1461** is rejected. It also checks conflicting snapshots, the wrong replay, and altered slopes. [Offline verifier](verify-recorded-jump.mjs) · [Regression](cross-hill-browser.test.mjs)

Run the capture command independently for each CSV. Keep its `.distance.json` alongside it. The offline command accepts one complete capture or several captures of the same replay.

```sh
node analysis/reference-capture.cjs /path/to/emulators/dist /tmp/k170-a.csv \
  --replay /tmp/k170.rpl --hill-k 170 --through-rollout --landing-side \
  --judging --jump-terrain --braking-slopes --distance-probe
node analysis/reference-capture.cjs /path/to/emulators/dist /tmp/k170-b.csv \
  --replay /tmp/k170.rpl --hill-k 170 --through-rollout --landing-side \
  --judging --jump-terrain --braking-slopes --distance-probe
node analysis/verify-recorded-jump.mjs /tmp/k170.rpl /tmp/k170-a.csv /tmp/k170-b.csv
```

### Publisher replays and demo roster access

Three publisher-supplied replays extended verification to longer jumps on the demo hills. The replay verifier matched **4,004 consecutive ticks** in total from the gate through full stop and recomputed each distance from the lip using **4,656 measured slopes**. All 15 judge marks and points totals matched. [Publisher replay archive](https://www.mediamond.fi/dsj2/replays/) · [DOS traces](fixtures/publisher-replay-dos.json.gz) · [Regression](publisher-replay.test.mjs)

Unmodified Replay Studio captures agreed on all **126 shared fields** at every tick. A second Switzerland capture at 40,000 cycles supplied drawing samples missed by the 100,000-cycle run. The fixture records the source replay, both capture hashes where applicable, and the complete instrumented traces.

| Replay | Hill | Distance | First contact | Full stop |
| --- | --- | ---: | ---: | ---: |
| `cze-149m.rpl` | Czech Republic K135 | 149.16 m | 768 | 1246 |
| `sui-193m.rpl` | Switzerland K170 | 193.08 m | 953 | 1330 |
| `blr-260m.rpl` | Belarus K220 | 260.67 m | 1137 | 1431 |

The publisher page describes the Czech replay as 149.91 m. The downloaded file’s display field and its DOS playback both give 149.16 m. The regression uses those two independent readings. [Publisher replay archive](https://www.mediamond.fi/dsj2/replays/)

The supplied demo stayed on the Replay Studio file list after a 450 ms selection click for `hun-226m.rpl` (hill ID 19), `ita-fall.rpl` (ID 21) and `theworst.rpl` (ID 18). The Hungary and Italy files also stayed on the list with the standard shorter click. Each file decoded with a valid replay checksum. The Switzerland file opened and played using the same menu path. Native playback evidence for the additional roster requires access to the registered DOS release or captures from that release. [Publisher edition comparison](https://www.mediamond.fi/dsj2/buy/)

### Capture from a separate DOS installation

Pass `--game-dir` to read `DSJ.EXE`, `DSJ.DAT` and `DSJ.CFG` from a separate DSJ 2.10 installation and load them into a temporary DOS guest. The driver also loads `DSJ.VER` when present. With `--replay`, the replay can come from any readable path. Without that option, the driver loads `EXAMPLE.RPL` from the selected installation. The menu driver uses English screen headings and can enter Replay Studio if the startup is already at the main menu. [Capture driver](reference-capture.cjs)

```sh
node analysis/reference-capture.cjs /path/to/emulators/dist /tmp/dos-run.csv \
  --game-dir /path/to/dsj210 --replay /path/to/jump.rpl --hill-k 180 \
  --through-rollout --landing-side --judging
```

A separate read-only copy of the three demo files reproduced the 109.25 m Finland baseline through stop on tick 1131. The workspace default and `--one-button` reproduced 54.59 m through stop on tick 1205. Each of the **1,393 completed drawing samples** compared across the two runs matched the archived DOS baseline on **126 shared fields**. The separate installation's three file checksums matched before and after the capture.

### Registered DOS roster

Mediamond identifies the original 32 levels as fictional. The [DSJ 2.1 roster index](dsj21-roster.md) lists the verified clean and fall examples for each original hill and shows which evidence covers its outrun.

The [geometry CSV](dsj21-hill-geometry.csv) gathers **672 native measurements** with source cases and ticks. It covers the gates, inrun joins, lips, landing heights and slopes, outrun joins, and two interior outrun samples on all 32 original hills. [Export and column definitions](dsj21-roster.md#geometry-measurements)

DSJ accepted the anniversary registration through its own unlock menu. Both Practice pages displayed 16 enabled hills, and selecting Lithuania K145 opened Practice. The game wrote the registration to `DSJ.VER`. The saved `registered-dos` installation uses that file and references the original executable, data, configuration and bundled replay. Fresh DOS guests launched with `--game-dir registered-dos` opened publisher replays for hills the demo had refused, including Ukraine K60 and Italy K230.

The registered verification uses publisher replays alongside generated input schedules. Each missed-takeoff probe starts at tick 65. Where a clean publisher replay was unavailable, a follow-up holds both buttons for 13 ticks beginning 13 ticks before the observed lip crossing in the missed-takeoff run. A second follow-up adds a two-footed landing press 22 ticks before the resulting unprepared contact. Every replay goes through the native DOS executable for its own terrain, contact, judging and full-stop measurements. [Publisher replay archive](https://www.mediamond.fi/dsj2/replays/)

The 32 hills' geometry inputs live in `DSJ.EXE` as immediate arguments in the hill-selection branches. Each branch calls both shared terrain initializers. The original bytes, MZ relocations and saved Ghidra analysis agree on the call targets, and every K-point argument matches its hill label. [Binary locations and checks](finland-data.md#where-the-full-hill-roster-is-defined)

Fresh Replay Studio captures also matched **all 448 checked initial values** from the embedded arguments, across 32 hills and 14 fields per hill. All 32 captures observed the initialized state on tick 2. The fields check the inrun and lip coordinates, ground and outrun inputs, and K-point as initialized in the original DOS game. [Native evidence](fixtures/hill-initializer-evidence.json) · [Initializer regression](hill-initializer-evidence.test.mjs)

An independent second set of Replay Studio captures reproduced the 448 direct field values and matched **160 calculated values** from the same binary inputs. Across all 32 hills, both inrun join coefficients, the inverse landing width and both outrun join coefficients matched the native binary32 bytes. [Join verification](finland-data.md#where-the-full-hill-roster-is-defined)

The replay coverage audit compared the jumper's recorded horizontal position and grounded state with the native terrain breakpoints. Each hill has replay positions on the straight and curved inrun and beyond the takeoff lip. **23 hills** have a grounded rollout sample beyond the landing slope's transition to the outrun quadratic. The saved jumps stop before that transition on K50, K60, K70, K75, K80, K90, K135, K145 and K160. The initializer checks cover that transition's stored coefficients on all 32 hills. [Registered replay traces](fixtures/registered-hill-replays-dos.json.gz) · [Demo approach traces](fixtures/cross-hill-jump-dos.json.gz) · [Native initializer captures](fixtures/hill-initializer-evidence.json)

The publisher's Czech replay reached 149.16 m in the local DOS capture and also stopped before the outrun transition. Four fresh runs in unmodified DOS started with a −6 horizontal wind and variation 0.75. They kept the sampled controls from the `ideal`, `pol-91m`, `landing-15` and `landing-28` replays. These runs captured final stops, with gaps in intermediate drawing samples. [Publisher replay archive](https://www.mediamond.fi/dsj2/replays/)

| Hill | Contact distance | Result | Stop tick | Horizontal units short of outrun at stop |
| --- | ---: | --- | ---: | ---: |
| Austria K70 | 74.43 m | Type-2 fall | 989 | 35.043 |
| Poland K80 | 91.04 m | Clean | 1007 | 9.314 |
| Norway K90 | 78.03 m | Clean | 1075 | 9.230 |
| France K160 | 111.28 m | Clean | 1429 | 23.152 |

### Direct outrun measurements

On each of the 32 hills, the capture tool queries the original DOS ground height and slope routines at the outrun transition and at the closest binary32 coordinate on either side. The hook runs once in a temporary guest copy while Replay Studio plays the selected hill. It restores the 16-bit registers, flags, x87 state and ground-height cache before the original surface-angle call resumes. The source executable and both queried terrain routines retain their original bytes.

Two fresh DOSBox sessions per hill at 100,000 and 65,000 cycles produced identical binary32 results at all **96 hill-and-coordinate pairs**. A separate calculation from the earlier DOS initializer measurements matched all **192 height and slope values**. At the transition DOS uses the landing curve. At the first representable coordinate beyond it DOS uses the outrun quadratic. The first nine hills were measured to fill gaps in the replay traces, then the remaining 23 received the same direct checks. Recorded jumps enter the outrun on 23 hills. [Native boundary measurements](fixtures/dos-outrun-boundaries.json) · [Probe regression](dos-terrain-boundary-probe.test.mjs)

```sh
node analysis/reference-capture.cjs /path/to/capture-dist /tmp/k80-outrun.json \
  --game-dir registered-dos --replay /path/to/k80.rpl --hill-k 80 \
  --outrun-boundary --cycles 100000
```

On the nine hills whose archived replays stopped before the outrun join, a separate probe queries the native ground routine **5 and 15 game units beyond the join**. Two independent DOSBox sessions, at 100,000 and 65,000 cycles, matched all **36 height and slope values at 18 coordinates**. Both existing boundary modes also reproduced all saved K50 values. Use `--outrun-interior` with the same capture command to repeat the two queries. [Interior captures](fixtures/dos-outrun-interior.json) · [Probe regression](dos-terrain-boundary-probe.test.mjs)

### Direct inrun and takeoff-lip measurements

The same harness now queries the two inrun joins and the takeoff lip on all **32 hills**. It samples the nearest binary32 coordinate before the boundary, the boundary itself, and the nearest coordinate after. The inrun checks record native height and slope. The lip checks record the combined height and surface angle used by the game.

Independent calculations from the previously measured DOS coefficients matched all **576 height, slope and angle values at 288 coordinates**. The flat section uses zero slope up to the last sample before the straight segment. The straight slope applies at the boundary. At the lip, height drops to the landing-ground value on all 32 hills, while the angle keeps the inrun branch until the next representable coordinate. Repeats at 65,000 cycles on England K50, Finland K105, France K160 and Slovenia K250 returned identical values. The previous Poland K80 outrun capture also repeated exactly after the probe change. [Inrun and lip captures](fixtures/dos-inrun-boundaries.json) · [Probe regression](dos-terrain-boundary-probe.test.mjs)

Use `--inrun-boundaries` in place of `--outrun-boundary` to capture all three approach boundaries for a replay.

### Registered replay archive

The verified archive contains **73 replays on all 28 additional hills**, with at least one clean landing and one fall on each. The comparisons match **96,325 consecutive ticks** summed across the runs, plus every judge mark and result total. The verifier integrates **53,922 measured landing slopes** from the lip to contact. Six reruns supplied seven missed drawing samples. [Registered DOS traces](fixtures/registered-hill-replays-dos.json.gz) · [Regression suite](registered-hill-replays.test.mjs)

Two unmodified Replay Studio runs independently corroborate all **126 shared fields across 2,487 ticks**. Ukraine K60 landed at 3.14 m on tick 323 and stopped on 1033. The Italy K230 replay fell at 250.89 m on tick 1215 and stopped on 1456. The registered traces use the native terrain readings at the sampled positions.

### 70 Hz browser exports on registered hills

The browser scenario builder can now load a registered replay's verified approach, rollout and landing slopes by its SHA-256. The fixed-tick regression re-exports the sampled controls for all **73 registered replays** at 70 Hz and checks every button sample and vertical count across **96,325 ticks**. [Scenario builder](verify-recorded-jump.mjs) · [Input regression](registered-hill-replays.test.mjs)

Scripted Chromium pointer-lock runs matched one clean landing and one fall on **each of the 28 additional hills**. All **56 runs and 73,489 consecutive ticks** matched the archived DOS trajectory fields, rollout style counters, distances, fall outcomes, five judge marks and total scores. Each exported replay preserved the source controls through full stop. [Browser and DOS evidence](fixtures/registered-browser-dos.json.gz) · [Regression](cross-hill-browser.test.mjs)

Fresh unmodified DOS playback of all **56 Chromium exports** matched **126 fields at every one of the 73,489 ticks**. Each capture ran from the gate through full stop, and each contained a completed drawing sample for every tick. Italy also ran with browser-generated input timestamps and produced the same 70 Hz recording and DOS export.

| Replay | Result | Distance | Contact tick | Stop tick | Nonzero movement ticks |
| --- | --- | ---: | ---: | ---: | ---: |
| England K50 | Clean | 52.56 m | 491 | 868 | 0 |
| England K50 | Type-4 fall | 53.09 m | 493 | 848 | 0 |
| Australia K240 | Clean | 300.82 m | 1354 | 1615 | 46 |
| Italy K230 | Type-1 fall | 250.89 m | 1215 | 1456 | 30 |

### Physical mouse capture procedure

The mouse diagnostic opens a temporary Chromium page, locks the pointer with unadjusted movement and starts Finland K105 Practice in DOS. It records six seconds with the existing 70 Hz browser loop. The same locked mouse events are forwarded to the DOS guest. The JSON includes browser event and loop times, host receipt and forwarding times, DOS observations, executable and emulator hashes, and the count of missing drawing samples. [Mouse diagnostic](physical-mouse-check.mjs)

```sh
node analysis/physical-mouse-check.mjs /path/to/capture-dist /tmp/mouse.json \
  --playwright /path/to/playwright/index.mjs --chromium /path/to/Chromium
```

Click **Start mouse capture**, wait for the recording prompt, then move vertically and hold and release each button. Add `--right-hold` for a dedicated test that tells the user when to press and release the right button. Add `--scripted` to check the capture path with DevTools input. The default 40,000-cycle setting gives the memory sampler more time to observe completed draws. Compare the browser and guest on their recorded clocks. The browser event timestamps start with Chromium's observations after OS delivery. The DOS leg starts when the host forwards those events to the emulator. The check measures those two software paths from the same input stream.

The scripted smoke test captured 420 browser ticks and every DOS drawing tick from 77 through 220. Both paths recorded vertical movements of +53 and −7 and the same button sequence through both button releases. At 100,000 cycles the first run missed 185 drawings, including the completed samples for both moves. The raw observations still showed both counts. [Scripted capture](fixtures/finland-k105-mouse-capture-smoke.json.gz)

Two physical mouse captures each recorded 420 browser ticks and 144 consecutive completed DOS drawing ticks. Chromium retained all forwarded vertical counts. In the first capture DOS read +249 net counts from a +241 input. In the second it read +507 from a +509 input. Grouping the forwarded deltas in order and allowing each draw to consume only events already sent explains every sampled DOS count. The consistent groupings have the same clipped values. The first capture clips −136 to −128 on tick 210. The second clips +130 to +127 on tick 204 and −129 to −128 on tick 210. [Movement capture](fixtures/finland-k105-physical-mouse-01.json.gz) · [Movement and button capture](fixtures/finland-k105-physical-mouse-02.json.gz)

The second capture shows the left hold and release on browser ticks 104 and 169 and DOS ticks 112 and 134. The two browser right-button edges are 0.6 ms apart and land in browser tick 298. That frame retains both edges and finishes with the button released. No completed DOS sample shows the right button down during that pulse. The follow-up window for a sustained right hold timed out before recording started.

With BetterTouchTool handling special clicks, the six-second trackpad capture contained a secondary-click press and release **0.5 ms** apart. Chromium retained both edges in tick 191. All 144 consecutive completed DOS ticks showed the right button released. This matches BetterTouchTool's documented normal-click action, which sends both edges. The exact trigger configuration was not inspected. [Trackpad tap capture](fixtures/finland-k105-physical-trackpad-right-click.json.gz) · [BetterTouchTool action reference](https://docs.folivora.ai/docs/actions/action-definitions/)

After the user deactivated BetterTouchTool and retried with the native trackpad gesture, Chromium recorded a **2.132-second** secondary-button hold, down on tick 54 and released on tick 204. DOS sampled the right button down on ticks **96–145**, then released on **146**. All **144** DOS drawing ticks were captured. The held state passed through the Chromium and DOS input paths with BetterTouchTool bypassed. [Native trackpad hold capture](fixtures/finland-k105-native-trackpad-right-hold.json.gz) · [Regression](physical-mouse-replay.test.mjs)

### DOS playback of a replay with physical mouse input

For a complete replay check, the bundled Finland replay supplies the initial wind, gate press and takeoff through tick 349. The second physical Chromium recording supplies 420 frames from tick 350 through 769. The Practice exporter preserved the jump through contact and wrote the effective motion and the left landing press to the compact replay. The physical recording retains the later controls, including the short right pulse after contact.

Fresh playback in the unmodified DOS executable verified all **1,273 consecutive ticks** from tick 2 through full stop. The export's sampled controls matched DOS on every tick, including all **75 nonzero vertical samples**. The standalone trajectory, animation, fall outcome and judging matched the DOS capture. The jumper contacted at **50.60 m on tick 546**, had a type-2 fall and stopped on tick **1274**. The judge marks were **5.5, 6.5, 7.0, 5.5 and 6.5**, for **−19.5 total points**. [Native playback capture](fixtures/finland-k105-physical-replay-dos.json.gz) · [Export and playback regression](physical-mouse-replay.test.mjs)

## Checkpoint verification status

The four checkpoints pass for the scope in the [project goal](../GOAL.md). The full suite passed **562 tests**, including **148 web tests**, and the production build succeeded. The Finland terrain check matched **359 terrain coordinates** and **347 inrun height and angle samples**. [Terrain verifier](verify-finland-geometry.mjs)

| Checkpoint | Verified | Verification limits |
| --- | --- | --- |
| 1. Finland takeoff and flight | All 96 timing schedules, the right-first cases and five stress replays match through first contact. The two baselines contact at 109.25 m on tick 693 and 54.59 m on tick 529. | Exact agreement is measured for the archived inputs, initial conditions and fields. |
| 2. Rollout, falls and judges | All 96 timing cases match through full stop. Dedicated probes cover all five fall types, later rebounds and scoring. Native Practice, World Cup and Team Cup comparisons also cover result dismissal, turn order, scoring and save progression. | The DOS captures exercise selected inputs, rosters and competition schedules. |
| 3. Hill roster | All 32 DOS reference hills have a matching clean landing and fall through full stop, verified terrain initializer fields and direct join measurements. All 32 Hill Size Deluxe hills pass their own deterministic clean and fall replay tests through full stop. | The cross-hill DOS comparisons use native terrain readings. Hill Size Deluxe supplies independently designed layouts for browser play. |
| 4. Browser input | The 70 Hz input loop preserves sampled controls across render cadences and generates deterministic replays. Fresh DOS playback verifies Chromium exports and a Finland replay driven by physical input after a seeded takeoff. Physical left and native trackpad right holds register in both paths. | The compact DOS format supports a subset of live controls. Hill Size Deluxe JSON preserves the full timeline. Physical timing observations cover the recorded hardware and settings. |

## Standalone browser game

Hill Size Deluxe uses the shared 70 Hz simulation and 32 independently designed K50–K250 hills. Each hill supplies the same terrain functions to the simulation and Three.js renderer. The production browser build uses the game's own course definitions, graphics and replay format. The DOS fixtures serve as reference evidence.

The browser regressions verify the roster, replay validation and tick-by-tick playback through full stop for one clean landing and one fall on each hill. [Replay regressions](../web/simulation.test.mjs) · [Run instructions](../README.md)

The production build passed Chromium checks for WebGL rendering, the K50 and K250 hill selections, a keyboard-controlled clean jump, personal best persistence, pointer lock, and a clean multi-touch jump at a mobile viewport. A downloaded Raven Ridge demo replay reproduced the original Northline distance of 93.92 m and the same score after import.

### Fall rendering

Across six archived DOS fall trajectories on K135, K170 and K220, the simulated reference point matches the measured collision height on all **3,113 grounded frames**. It is at or above that height on all **1,865 airborne frames**. Ground alignment updates both ski pitch targets while the jumper is grounded. During a rebound each ski continues toward its own stored pitch and yaw targets, which can diverge substantially. The torso and knees also advance toward stored targets. [DOS motion and joint traces](fixtures/cross-hill-fall-rollout-dos.json.gz) · [Rebound regression](finland-rebound.test.mjs)

Northline's previous renderer spun the body by tick count and reset ski yaw during falls. On a Raven Ridge K105 jump with an unprepared landing, its mesh penetrated the snow on 398 of 442 fall frames, by up to 1.64 game units. The renderer now uses the simulated torso angle, knee angle and reach, and each ski's pitch and yaw. It applies a vertical clearance correction against the rendered track to keep the mesh above the snow. The simulation supplies all numerical collision, rebound, and scoring state.

The K50, K105 and K250 rendering regressions check every mesh vertex at each simulation tick and at a half-tick interpolation from impact through full stop. The updated production build played the Raven Ridge fall through stop in Chromium and reproduced the 80.69 m result. [Rendering regression](../web/slope-view.test.mjs)

An early takeoff can fall back onto the inrun before the skier slides across the lip. The previous clearance check sampled only mesh vertices. On K200 at tick 617, part of a ski crossed the sharp drop 0.91 game units below the lip even though its vertices cleared the track. The renderer now checks where triangle edges cross the lip as well. A sweep of 12,674 crossing poses across the 32 Northline hills found five clipped poses before the fix and zero afterward. Chromium played the K200 fall through full stop and displayed the expected no-score result. [Lip regression](../web/slope-view.test.mjs)

A follow-up audit checked every mesh vertex and the triangle edges at the rendered track's segment boundaries for missed takeoffs, unprepared landings and early-takeoff falls on all 32 Northline hills. With seed 502 and samples at the tick endpoints and midpoints, all 226,026 fall poses cleared the track. The smallest clearance was approximately 0.04 game units.

### Live input catch-up

A simulated two-hour render gap previously advanced the browser game’s steering recorder by 504,000 ticks for a jump that stopped on tick 1,182. Steering now advances only when the simulation consumes a tick. The regression checks presses on either side of a tick boundary, combined mouse and keyboard pitch on the same tick, and identical replay bytes and results at 60 Hz, 144 Hz, and after the simulated two-hour gap. [Live input regression](../web/live-jump-input.test.mjs)

The offline DOS regressions now send archived mouse and button input through the production live sampler. The two trusted Finland Chromium timestamp trials preserve the sampled controls and produce the archived DOS replay hash. For 56 clean and fall cases across the 28 additional registered hills, the verification tool runs the newly generated replay bytes against the recorded DOS approach, rollout, and scoring. The saved evidence covers **73,489 ticks** and **280 judge marks**. The verifier supplies the recorded terrain query results for each case. [Finland timestamp regression](browser-pointer-lock-check.test.mjs) · [Registered-hill regression](cross-hill-browser.test.mjs)

### World Cup turns and scoring

A registered DOS World Cup on Finland K105 with three human entrants ran in slot order 1, 2, 3 for round one and 3, 2, 1 for round two. All six gates timed out. Each attempt contributed −129.0 to the event total, and all three players finished at −258.0 and earned 100 cup points. The fixture records the turn and score state after each attempt. It reads the current round and player at `DS:57f2` and `DS:57f4`, event totals and ranks at `DS:5e20` and `DS:5e60`, and cup points at `DS:5de0`. [DOS World Cup trace](fixtures/world-cup-finland-dos.json)

The sorter at EXE offset `0x64dd` starts from slot order, sorts scores descending, and assigns a shared place to equal scores. The World Cup loop at `0x8ef7–0x8f28` traverses the saved order forwards in round one and backwards in round two. Between hills it starts from the reverse order of the cup standings. At `0x9194–0x9199` round two initializes the score accumulator from round one. The jump adds distance and counted judges' marks to that accumulator before applying the truncation at `0x1b34b–0x1b36b`. The cup points table begins at `0x29008`, and award code at `0x9320–0x935c` looks up the points by assigned place. [World Cup scoring and order regression](../web/world-cup.test.mjs)

Northline supports a one- to sixteen-player local World Cup with selected hills, an optional repeated schedule, and round and cup standings. Chromium completed a two-player cup, verified the manual gate start, and confirmed setup for 32 hills twice on mobile.

### Team Cup turns and scoring

The Team Cup loop visits the first jumper of each team before moving to the next jumper and holds the order of teams across both rounds at a hill. The player slot calculation is at EXE offsets `0x7c47–0x7c62`. For later hills, the initialization at `0x7a84` and `0x7b7f–0x7bec` starts from the reverse cup standings. Each jump begins from the existing team total at `0x7f5f–0x7f9d` and adds length and counted style marks before the score is truncated. The team awards are 200, 160, 120 and 100 points, read from the table at `0x29048` by the award loop at `0x8124–0x8160`.

A registered DOS Team Cup on Finland K105 supplied all 32 turns from four teams. The capture read the round and slot, scoring distance, five judge marks, counting flags, and binary32 cumulative score when the native jump function returned. A temporary probe at `0x8061` copied each completed result to a single record below the active guest stack and restored the original instructions and registers. Each native turn and updated team score matched the Northline rules, along with all four final rankings and awards. A separate unmodified run exercised all eight timeouts for one team. All eight −129.0 penalties matched and produced −1032.0 at the end of the hill. [DOS Team Cup trace](fixtures/team-cup-finland-dos.json) · [Team Cup regression](../web/team-cup.test.mjs)

Northline now supports one to four teams of four jumpers each. Chromium completed a sixteen-jump local event. The DOS comparison uses measured distances and marks as inputs to the cup rules.

### CPU competitors

DSJ's cup initialization sets two biases per CPU jumper from the difficulty table at EXE offset `0x28ff4` and refreshes two tendencies at the start of each hill. The jump initializer at `0x18860` sets the takeoff timing for each button, the steering delay and target pitch, and the landing preparation and width. The input routine at `0x18c59–0x1904f` presses the gate button at tick 70. It samples takeoff after the motion update, adjusts pitch in signed one-count steps, and predicts when to prepare for landing from the current velocity and the hill slope. The input sampler restores its entry RNG at `0x19847–0x19854` after the controller's feedback draws.

Six native World Cup opponents on Finland K105 supplied 6,819 input samples. The initialized parameters, evolving controller state, button and mouse outputs, and RNG at the input sampler all match. The cases include the mistimed landing branch. For four jumps with captured starting wind, the standalone controller and physics match the sampled motion from the gate through full stop. For two of those jumps, the distance, all five judge marks, counting flags and totals also match the settled World Cup results. A clean jump reached 104.38 m and scored 114.1 points. A fall reached 102.08 m and scored 84.0 points. [CPU traces](fixtures/finland-k105-cpu-dos.json.gz) · [CPU comparison](cpu-controls.test.mjs)

Northline runs the recovered controller in World Cup and Team Cup. The browser saves the roster and CPU display setting, and records the effective CPU inputs in the same 70 Hz replay format as live jumps. Chromium verified that watching a CPU turn and simulating it immediately produce the same result under identical starting conditions, that the generated replay reproduces the score, and that a CPU team interleaves with local jumpers.

### CPU roster and hill initialization

World Cup initializes active CPU slots in order at EXE `0x8a7b–0x8c98`. The eight default slots use levels 4, 3, 2, 1, 0 and three random draws from levels 0–4. Team Cup uses member-first slot order at `0x777a–0x798f`. Its fixed-level bias calculation uses the last random level in `DS:5ba6` for the noise term. A new session starts that byte at zero. A controlled repeat with the byte set to three verifies both Team Cup bias calculations. The base setup starts from the current game RNG.

At a fresh hill the native wind initializer consumes 18 draws before each active CPU receives two six-draw tendencies. When a saved cup is loaded, the game restores the base biases and resolved levels, generates wind, then takes a separate clock seed for the new tendencies after the restored standings. Fresh-process resumes of native World Cup and Team Cup saves reproduce those steps. Comparisons cover all default World Cup slots, the 12 default CPU team members, two hill sizes, different clocks, and **62 initialized CPU profiles across 13 hill entries**. The fields and final RNG states agree. [Native profile observations](fixtures/dos-cup-cpu-profiles.json) · [Profile regression](../web/cpu-profile-setup.test.mjs)

Northline uses the DOS difficulty assignments by default and keeps the resolved profiles in checkpoints. Older checkpoints load with their original biases. A new hill consumes the wind draws before updating CPU tendencies. A resumed hill samples its wind and tendency seeds separately. Chromium saved all eight World Cup profiles, reproduced the first resumed CPU replay byte for byte with known seeds, and verified all 12 CPU profiles in the mobile Team Cup save. All **496 tests** passed and the production build succeeded. [Setup clock verification](#clock-seeds-for-new-cup-rosters)

### Wind between cup jumps

At EXE `0x1ca7d`, each jump calls Turbo Pascal's `Randomize` at `0x2754d`. The routine stores the hour, minute, second and hundredths returned by DOS. The cup jump wrapper runs the controller initializer at `0x18860` for CPU entrants. Human entrants start directly with the clock seed. A mixed World Cup capture observes both paths on Finland K105.

The capture follows two human timeouts and two CPU jumps in slots 1, 2, 9 and 10. The next jumper always starts with the same five binary32 weather fields that the previous jumper finished with. The production jump runner matches all **443 sampled wind states** across those four jumps, along with each starting seed, endpoint and both scored results. The CPU jumps measure **102.81 m** for **113.5 points** and **99.61 m** for **109.0 points**. Three additional DOS runs substitute known seeds at the clock routine and confirm the initial weather calculation, including both wind speed clamps and negative zero in the horizontal component. [DOS observations](fixtures/world-cup-weather-dos.json.gz) · [Regression](../web/cup-weather.test.mjs)

Northline uses the native wind initializer to start a cup hill and carries wind through both rounds. Each attempt seeds from the local clock and stores the effective seed and initial weather in its JSON replay. Chromium checked both cup modes, a downloaded replay, and the same watched and immediate CPU jump.

### Cup save and resume

The native save and load routines at EXE `0x6c97` and `0x6b8e` serialize competition records, CPU profiles and hill indices. Their field lists omit weather and the random seed. The native standings screen between hills exposes **S** to save. In a registered Finland K105 → Switzerland K170 World Cup, the key wrote a 1,606-byte save with Player 1 at **−258.0** for the first hill and **100 cup points**. An uninterrupted run finished with **−168.0** for K170 and **200 cup points**. Pressing **S** on the final results left the earlier save byte-identical.

Resuming that save after the cup ended or in a fresh DOS process restored the **−258.0** first-hill score and **100 cup points**. Both resumed on K170, round one, slot one. A four-team Team Cup on the same schedule wrote a 1,462-byte save. Its fresh-process resume restored the human team's **−1,032.0** first-hill total, **100 cup points**, and first turn on K170. In both modes, the next hill used newly initialized weather in regular play and on resume. Two additional fresh-process probes substituted known seeds only at the DOS clock routine. The browser initializer matched all five binary32 weather fields on the resumed hill. [Native capture and save hashes](fixtures/cup-checkpoints-dos.json) · [Checkpoint regression](../web/cup-checkpoint.test.mjs)

Northline now saves explicitly from the standings between hills, keeps the two cup checkpoints separate, and starts the next hill with newly initialized wind. Checkpoints preserve standings and schedule. Replays retain their own weather and RNG. Previous browser saves can still be loaded, including a partially completed hill from the earlier per-turn autosave. Chromium verified the World Cup flow on desktop and the Team Cup flow on mobile. All **464 tests** passed and the production build succeeded.

### Gate timeout dismissal

In live cups, DOS posts the gate timeout on tick **1085**. The timeout branch at EXE `0x19b66–0x19b7f` stores tick **1055** in the last-judge field. The shared result handler at `0x1cf7d–0x1cfaa` accepts input strictly after that value plus 60. At rest, the wrapper at `0x1cb71–0x1cbe8` advances the display tick and polls input while motion, wind and RNG stay frozen.

Three Finland K105 captures match **571 sampled states** through dismissal. A held right button in Team Cup exits at **1116**. In World Cup, mouse movement alone keeps the result on screen, and a later right press exits at **1551**. A keyboard case ignores an early **A** press and exits at **1142** on a second press. The two World Cup runs start the next round with the same five wind fields measured at dismissal and a new clock seed. The earlier K170 observation at tick **1576** measured an advancing display tick during this wait. The newer captures show that the wind itself stays frozen from the timeout. [Native traces](fixtures/finland-k105-cup-timeouts-dos.json.gz) · [Earlier K170 observation](fixtures/cup-checkpoints-dos.json) · [Regression](../web/cup-timeout.test.mjs)

Northline keeps a human cup timeout result on screen until an accepted input. The replay stores input changes and elapsed ticks during the wait. Old replays still end on the physical result tick. Chromium exercised a wait longer than 65 seconds, replayed the stored wait, and verified the next jumper's starting wind.

### Scored result dismissal

Human Practice and Cup attempts accept dismissal on the first input poll strictly after the latest of the five judge ticks plus 60. The threshold is based on the latest reveal even when the last judge's mark is discarded. The physics advances through the dismissal tick. If the jumper stops first, the wrapper advances the display tick while holding motion, wind and RNG fixed until dismissal. The Northline live runner matches the previous 14 Practice traces, including an input that DOS read after drawing on the same tick. [Practice traces](fixtures/finland-k105-practice-dismissal-dos.json.gz) · [Regression](../web/result-dismissal.test.mjs)

Six new Finland K105 World Cup and Team Cup runs match **4,082 sampled states**. They cover early dismissal after a fall or an upright landing, and delayed dismissal after full stop. World Cup passed the terminal wind to the next round under both timing paths. The early Team Cup fall exited at **756** while airborne. A clean World Cup jump below the previous record exited at **861**, before full stop. The clean World Cup jump that set a new record stopped on **1140** and dismissed on **1217** with the same wind and RNG. Each cup comparison includes all five marks, scored distance and total. [Cup traces](fixtures/finland-k105-cup-dismissal-dos.json.gz)

The registered cup record branch at EXE `0x1b1f5–0x1b22e` runs after the judge draws. A human upright landing beyond the stored record calls the registration check, which calls the clock seeder at `0x1f35e`. The resulting seed drives the live rollout. New-record World Cup and Team Cup captures supply independently observed clock seeds. Two World Cup probes set the previous record to **100 m** at the comparison. Those jumps kept the judging seed. Northline stores cup records per hill and samples the clock on a new record. Practice and CPU competitors keep the normal judging seed.

Northline exports the live dismissal tick and inputs, plus the rollout seed if a new cup record triggered a second clock sample. Playback follows Replay Studio's full rollout and leaves the cup records alone. Chromium verified early fall dismissal, the next jumper's wind, replay through full stop, delayed Practice dismissal, and storage of both clock seeds for a clean World Cup record. All **488 tests** passed and the production build succeeded.

### Practice starts and buttons held on entry

The DOS Practice routine loads terrain and initializes weather at EXE `0x6446`. The hill loader seeds from the clock at `0x185c2` and makes 18 draws for snow and weather. The jump wrapper separately seeds from the clock at `0x1ca7d` before updating the gate. Both native Practice attempts that reached a timeout returned to the hill selector after dismissal on tick **1116**. Selecting Finland K105 again generated fresh weather, as did switching to Switzerland K170.

The Practice regression matches all five binary32 weather fields and the RNG on **202 gate samples** across those three starts. It also matches the two timeout scores and the weather and RNG at dismissal. The executable samples the clocks separately even when both calls fall within the same DOS clock interval. A regression with distinct clock values verifies that Northline uses the first value for weather and the second for the jump. [DOS Practice observations](fixtures/dos-practice-starts.json.gz) · [Practice regression](../web/practice-start.test.mjs)

Live Practice now waits for the left jump control, uses fresh weather on each start, and exports its starting weather and jump seed. If a jump control is held on entry, the native mouse routine at EXE `0x249ff–0x24a29` suppresses both buttons until a poll reads both released. Northline applies that rule in live Practice and human cup attempts. The replay preserves the initial held state and observed button changes. The production sampler matches **278 sampled states** from the two archived Finland K105 menu-hold cases, with push-off at tick **100** in both.

Chromium verified a Practice gate timeout with buttons held on entry, playback of the exported timeout, fresh wind when starting again on the same hill, and manual starts with a pointer-locked mouse and mobile touch. All **500 tests** passed and the production build succeeded.

### Gate light and result timing

The DOS gate draws red on ticks **2–34** and green from tick **35**. The first accepted push-off remains tick **65**. Once the countdown reaches ten seconds on tick **385**, green is on when `tick mod 70 < 25`. Timeout on tick **1085** changes the light to red. The draw branches are at EXE `0x157b7–0x15918`. A Practice timeout probe and three Finland K105 Replay Studio probes matched **3,742** gate-light samples. Northline shows the same signal timing and uses the simulation's countdown in its own HUD.

DOS first shows each judge's mark on the tick after its stored reveal time. It distinguishes the counted and discarded marks 45 ticks after the latest stored reveal and draws the total after 50 ticks. The clean replay reached those last two stages on ticks **911** and **916**. The one-button fall reached them on ticks **746** and **751**. The inrun disqualification posted points on tick **120** and displayed no marks. A gate timeout left the score blank throughout the native wait even though it had already computed the −129 penalty. The result driver observes the branches at EXE `0x15bf0–0x15d4a` and `0x1c4cc–0x1c576`. Northline shows the finalized score in its summary after dismissing the timeout. [Native observations](fixtures/dos-jump-presentation.json) · [Display regression](../web/jump-presentation.test.mjs)

Chromium verified the countdown on desktop and mobile, the judge marks before and after settling, and the points shown after dismissing a timeout. All **504 tests** passed and the production build succeeded.

### Pausing and resuming a jump

For a live jump, DOS invokes the game menu at EXE `0x1cf0a`. The menu keeps the guest tick, jumper state, wind and RNG fixed. Returning at `0xdf9d–0xdfca` resumes on the next tick and sets the mouse latch. Both buttons stay suppressed until a game poll observes them released. A temporary DOSBox guest copy supplied ASCII 27 at the post-poll boundary so the tests could exercise the branch at controlled ticks. The mouse and menu code then ran unmodified.

At the gate on Finland K105, the native Practice probe paused on tick **90**. It resumed with the left button held and then received a right hold and another left press. The latch stayed set through tick **124**, cleared on tick **125**, and accepted a fresh left press on tick **136**. Mouse movement sent during the pause produced zero sampled pitch movement after resuming. The comparison verifies the countdown, jump phase, position, speed, wind and RNG. A second Practice pause during the inrun returned to the hill selector. Ending World Cup or Team Cup from the native menu returned to the main menu without completing the current jump. [Native observations](fixtures/dos-jump-pause.json.gz) · [Input and replay regression](../web/jump-pause.test.mjs)

Northline supports **Pause** and **P**, freezes the 70 Hz timeline during the menu, and stores the rearm marker in its replay on resumption. Ending a cup drops the active competition and keeps its saved checkpoint. Chromium verified a 66-second Practice pause, held buttons across resume, playback, restoration of mouse lock, a World Cup exit with the checkpoint intact, and the mobile pause controls. All **506 tests** passed and the production build succeeded.

### Cup totals and provisional places during a jump

At the result reveal, DOS reads the cumulative score and provisional place from the World Cup player tables or the Team Cup team tables. It draws them on the same tick at EXE `0x1c4eb–0x1c615`. Temporary guest probes read the accumulator at jump entry, the updated standings after judging, and the values used by the draw call. The native display tick was 50 ticks after the last stored judge reveal in all seven observations.

On Finland K105, the observed World Cup player went from **54.0** in round one to **105.8** after round two. In the four-team capture, Team 1 went from **−31.5** after its first jumper to **−60.8** with its second jumper and displayed **place 4**. The other three teams each had one completed jump. The browser regression matches the binary32 total, provisional place, and standings for each observation. The existing timeout fixture verifies shared places and the rank when a player has already posted a jump in the current round. [Native observations](fixtures/dos-cup-result-display.json) · [Regression](../web/cup-result-display.test.mjs)

Northline calculates the result-panel total with the same scoring code used to record the jump in the standings. The provisional result leaves the roster and score history untouched until the attempt finishes. Practice and standalone replays show the individual score. Chromium verified all six jumps of a tied three-player World Cup, a scored second-round result before dismissal, individual scoring on replay, and provisional results in a mobile Team Cup. All **508 tests** passed and the production build succeeded.

### Watched and simulated CPU turn endings

At EXE `0x1cb19` the native wrapper skips drawing an unwatched CPU turn. The mode sets the exit flag in advance, so the loop at `0x1cffd–0x1d00e` returns when the result first exists. A Finland K105 Team Cup probe recorded contact and return on tick **641** at a surface speed of **24.89**. The watched CPU path uses the shared result handler, which accepts input after the last judge reveal plus 60 ticks. A separate Team Cup CPU jump was still waiting at tick **1288**, with its result posted and speed below **0.01**. [Native observations](fixtures/dos-cpu-turn-endings.json)

Northline passes the weather at contact to the next jumper after simulating an unwatched CPU. A watched CPU advances through rollout until dismissal and passes the weather at that point. Both paths produce the same five marks and jump score from equal starting conditions. Opening either replay plays through full stop. The regressions exercise both endpoints on the archived clean and fall CPU inputs and verify that a long wait after stopping keeps wind and RNG fixed. [Regression](../web/cpu-turn-endings.test.mjs)

Chromium started watched and unwatched CPU jumps with the same wind and clock seed. The results matched. The next player's replay recorded the distinct terminal wind from each mode, and both CPU replays played through full stop. All **510 tests** passed and the production build succeeded.

### Cup gate targets

The native World Cup and Team Cup routines at EXE `0x91af–0x924a` and `0x7f9f–0x804a` calculate the points needed to tie the current hill leader. For a returning player or team, the calculation deducts points already scored on the hill. The gate displays positive targets after tick 1 and estimates the distance using 57 style points. The distance routine at EXE `0x3d98–0x3e67` applies the hill's scoring band and clamps the distance at zero. It displays the estimate rounded to a whole metre.

The regression matches **nine native Cup starts** and **21 native distance probes**, including both scoring-band boundaries, the clamp at zero, and half-metre rounding. A second-round World Cup player needed **5.0 points**, shown as **43 m**. The second jumper for a Team Cup team needed **149.3 points**, shown as **123 m**. The existing tied World Cup captures also confirm that a zero or negative target stays hidden. [Native observations](fixtures/dos-cup-lead-targets.json) · [Regression](../web/cup-lead-target.test.mjs)

Northline shows the points and estimated distance at the gate and clears them once the jumper leaves. Chromium verified the desktop World Cup and mobile Team Cup displays. All **513 tests** passed and the production build succeeded.

### CPU controls across hill sizes

Eight live DOS World Cup jumps cover both ends of the difficulty scale on England K50, Switzerland K170, Belarus K220 and Slovenia K250. The captures cover **10,089 consecutive input samples** summed from the gates through full stop. Each of the eight jumps invokes the landing impact prediction. The regression matches both buttons, signed mouse counts, the input sampler's RNG and all ten controller fields at every tick. Scoring also matches when supplied the native scoring distance and all five observed marks with their counting flags.

The probe publishes the sample tick after writing the fields at EXE `0x1982d`. It also records the native height and slope at the jumper's position and the surface angle five units ahead when the controller predicts landing impact. The regression uses these terrain readings and the observed motion to test the controller. The K50 opponents landed at **46.91 m** and **44.30 m**. The K250 opponents landed at **271.83 m** and **233.38 m**. [DOS traces](fixtures/cross-hill-cpu-dos.json.gz) · [Controller regression](cpu-controls.test.mjs)

All **521 tests** passed and the production build succeeded.

### CPU trajectories and ski wobble between jumps

The DOS gate initializer at EXE `0x209d4–0x209ec` clears `DS:4c70` and `DS:4c74`. The ski wobble fields at `DS:4c78` and `DS:4c7c` carry over. On K250, the second CPU jumper entered with **0.006258759181946516** and **0.021337002515792847**, the preceding jumper's final values. These fields contribute to the flight-style calculation at EXE `0x1a03c–0x1a063`. Three native Practice sequences also carried both values from Finland K105 to Switzerland K170 after dismissal.

Northline carries the ski pair between live jumps in Practice and Cup. Its JSON replay stores the initial pair when either value is nonzero. Older Northline replays start with zero for both fields. The compact DOS replay format has no starting ski wobble field. Chromium verified the carried values in downloaded replays after both watched and skipped CPU jumps and after switching to Practice on another hill.

Eight end-to-end CPU jumps on K50, K170, K220 and K250 match through full stop across **10,143 consecutive ticks**. The production runner gets the initial weather, seed, CPU profile, ski wobble and measured terrain queries. It computes the controls, motion, animation, style and all five judge marks. Distance calculation integrates **10,465 native midpoint slopes** from zero. The controlled-seed K170 case landed at **171.92 m** on tick **884**, fell with type 2, and stopped on tick **1392**. The eight Northline replays reproduce every computed state and score. [DOS traces](fixtures/cross-hill-cpu-motion-dos.json.gz) · [End-to-end regression](cross-hill-cpu-motion.test.mjs)

All **531 tests** passed and the production build succeeded.

### Ski wobble after replay playback

Unmodified DOS Replay Studio carried the two values after a Finland K105 replay ended at tick **1131** and after the viewer was closed in flight at tick **520**. Reopening the same `.RPL` restored its recorded RNG seed. The motion, ski pitches, wobble and score match the simulator across **3,909 consecutive ticks** summed over both sequences. In the repeated full replay, the carried value first changes the flight-style cost on tick **349**, from `0.002624999964609742` to `0.002649432048201561`. The replay still lands at **109.25 m** and scores **126.6**. A separate native run supplies **2,259** style and timing samples from the two completed playbacks.

After another replay was stopped on tick **527**, the session carried `0.00114980130456388` and `0` through the menus to tick **2** of Switzerland K170 Practice. Returning to the main menu reseeded the native RNG from the clock. Northline starts each imported JSON replay from its recorded values and passes the playback's last wobble state to the next live jump. Chromium verified repeatable distance and score on successive imports and verified the Practice handoff after both full playback and stopping in flight. [Native traces](fixtures/replay-wobble-dos.json.gz) · [Regression](replay-wobble.test.mjs)

All **534 tests** passed and the production build succeeded.

### Clock seeds for new Cup rosters

Four native starts cover World Cup and Team Cup after a fresh DOS launch and after closing Replay Studio in flight. A clock probe records the caller and seed when `Randomize` stores the DOS time. The final Cup menu redraw after configuring hills ends with the call at EXE `0x1f35e`. Its seed stays fixed while the pointer rests over Start. The base CPU roster loops at EXE `0x8a7b` and `0x777a` begin with that value in all four captures. The first hill then samples a separate clock at EXE `0x185c2` for wind, and the RNG continues into the hill's CPU tendencies.

The comparisons match the final RNG, resolved difficulties, base biases and hill tendencies for **40 CPU profiles**. They also match all five first-hill wind values in each case. Northline combines roster and hill settings in one setup form. Opening the form or committing a settings change samples the setup seed. Starting the Cup uses that stored seed for the roster and samples the clock separately for the hill. Chromium reproduced the native first-hill wind and saved CPU profiles in all four sequences, with different clocks at setup and Start. [Native observations](fixtures/dos-cup-setup-clock.json) · [Regression](../web/cpu-profile-setup.test.mjs)

All **538 tests** passed and the production build succeeded.

### Sustained jump and landing controls

Five Finland K105 DOS Practice runs match across **5,978 consecutive ticks** from the gate through full stop, including both ski angles, landing posture, rollout, all 25 judge marks and the five totals. A temporary guest hook supplied button states and signed mouse counts at the input sampler at EXE `0x1982d`. The original game then clamped the mouse counts and ran the jump. The captures use the starting wind from the bundled replay and the RNG observed on the first completed draw. Each archived run contains a completed drawing sample for every tick. [DOS and Chromium evidence](fixtures/finland-k105-held-controls-dos.json.gz) · [Regression](finland-held-controls.test.mjs)

| Input schedule | Observed transition | Distance | Contact | Full stop |
| --- | --- | ---: | ---: | ---: |
| Hold the gate button, then swap buttons | The inrun release latch stays set until a type-5 fall | 24.62 m | 431 | 1235 |
| Hold both takeoff buttons until just before contact | Landing preparation becomes available one tick before a type-4 fall | 79.79 m | 636 | 1235 |
| Hold both buttons through contact | Landing preparation stays locked through a type-4 fall | 80.83 m | 633 | 1224 |
| Release and press the same landing button again | Preparation continues until the opposite button triggers landing | 79.04 m | 633 | 1162 |
| Swap which button is held during flight | The release latch clears only when a tick samples both buttons up | 81.29 m | 620 | 1127 |

Chromium pointer-lock recordings preserve the full button and mouse timelines. The swap case preserves raw vertical counts of −300 and +300 in the Northline JSON replay and applies DOS's −128 and +127 limits when sampling them for physics. Each Northline replay reproduces its live state on every tick.

Four schedules cannot round-trip through the compact DOS format with the same jump phase. The repeated landing-button schedule can because the extra samples have no effect on the simulated state. Fresh playback of its Chromium export in unmodified DOS matches **123 state fields at every one of 1,161 ticks**. The compact playback keeps only the button and motion samples consumed by the jump controller.

All **543 tests** passed and the production build succeeded.

### World Cup ties across hills

A three-player DOS World Cup covered all **12 attempts** on Finland K105 and Switzerland K170. Each hill had two scored falls for its winner and four inrun disqualifications. A temporary guest hook set the roster and hill selection at EXE `0x89b3` before the native counts. The observed schedule count stayed at two through the final awards. Scripted mouse presses went through the original input handler. The regression matches every turn, cumulative hill score, provisional place and positive gate target against the native observations. [DOS observations](fixtures/dos-world-cup-two-hill-ties.json) · [Regression](../web/world-cup-ties.test.mjs)

Player 1 won Finland and Players 2 and 3 shared second with −258.0 each. Switzerland started in slot order **3, 2, 1**. Its second round started **3, 1, 2** after Player 2 took the lead. Players 1 and 2 finished tied for first on **180 Cup points**, and Player 3 took third with **160**. The final sorted slots and shared places match the native standings table.

Chromium completed the same outcomes on Raven Ridge K105 and Iron Ledge K170. It saved after the first hill, reloaded the page and verified the resumed starting order, the second-round order and the final tie.

All **544 tests** passed and the production build succeeded.

### Replay exit between browser frames

Two DOS Replay Studio captures supplied Escape at the keyboard polling boundary at EXE `0x1cdc0`. The game finished tick **520**, then returned to the replay menu and held that state. The independent captures agree across all **519 completed draws** before the return. The next Switzerland K170 Practice gate retained the ski wobble pair from tick 520 and reset the other two wobble fields. [DOS traces](fixtures/dos-replay-escape.json.gz) · [Replay regression](replay-wobble.test.mjs)

Northline now consumes elapsed replay ticks through the Escape event before switching sessions. Chromium suppressed rendering between ticks **500 and 520** and verified that the next Practice recording carries tick 520's ski wobble. Stopping through the pause menu after a 60-second wait carries the same pair from the frozen tick. [Chromium verification](browser-replay-exit-check.mjs)

All **545 tests** passed and the production build succeeded.

### Airflow when forward speed nearly matches the wind

Five Finland K105 replays use a one-tick, two-button takeoff at tick **91** and vary the initial tailwind around **3.40774 m/s**. All five leave the inrun on tick **101**. On the first airborne integration at tick 102, the observed forward speed relative to the wind ranges from approximately **−0.000100136 to +0.000100136 m/s**, including exact cancellation. At or below a magnitude of **0.0001**, DOS uses **+π/2** for the airflow angle. Just outside the cutoff it uses the signed arctangent. The negative case switches to **−1.570762 radians** and reverses all three signed force magnitudes on that tick. [DOS traces and replay bytes](fixtures/finland-k105-airflow-cutoff-dos.json.gz) · [Regression](airflow-cutoff.test.mjs)

The production simulator matches **6,940 consecutive native draws** summed across the five cases. The comparison checks airflow angle, airspeed, and all five force outputs on **2,225 airborne integration steps**, including rebounds. All five contact the inrun on tick **112**, score **−129**, and stop on tick **1389**. Two Chromium pointer-lock runs reproduce the exact-cancellation and negative-outside trajectories and export byte-identical DOS replays.

To repeat the native measurements, extract a case's replay bytes and pass them to the reference capture driver with `--replay path/to/case.RPL --through-rollout --judging --landing-side --airflow --frame-samples`. The airflow option reads the two stored binary32 values at `DS:426a` and `DS:426e`. An independent replay of the exact-cancellation case reproduced all **1,388** draws with this option. [Reference capture driver](reference-capture.cjs)

All **550 tests** passed and the production build succeeded.

### Lift cap and near-zero vertical velocity

Two DOSBox runs supplied seven airborne input states immediately before the native motion branch at EXE `0x20bc2`. A second hook read the stored lift at `0x21140`, before the game compared it with the jumper's weight. Both runs agreed on the lift before the cap and all eleven airborne outputs. One case retained **588.5999145507812** units of lift and the adjacent case capped **588.6000366210938** at **588.5999755859375**. [Native observations](fixtures/dos-airborne-lift-cap.json) · [Airborne regression](airborne.test.mjs)

The old airborne calculation differed in four cases where gravity nearly canceled the incoming upward velocity. On tick **353** it stored approximately `1.0861e-16` instead of the native `8.3235e-17`. Airborne integration now shares the measured DOSBox gravity constant with ground movement. An additional check matches all **17 capped ticks** and **12 adjacent ticks** from six archived registered jumps. [Registered replay regression](registered-hill-replays.test.mjs)

### Half-point marks and scores near zero

Seven Finland K105 DOS captures exercised the final judging arithmetic on tick **693**. Temporary hooks supplied the scoring distance and prior total at EXE `0x1aba2`, then supplied binary32 marks at `0x1af03` before DOS applied its rounding bias. The probes read the subtotal at `0x1b34b` and the final score's raw bits after conversion. Adjacent binary32 inputs on both sides of five rounding thresholds produced the expected half-point marks, and the highest and lowest judges were discarded in both cases. Independent captures reproduced the upper-boundary marks and the two-round zero-score case. [DOS observations](fixtures/dos-judging-boundaries.json) · [Regression](judging-boundaries.test.mjs)

DOS converts the subtotal to an integer number of tenths before storing it as a float. A subtotal of `−0.0000019073486328125` therefore stores **+0** with bits `0x00000000`. Hill Size Deluxe now stores and displays **0** for that case and preserves the adjacent **−0.1** and **0.1** scores. The World Cup regression feeds the two measured results through its standard accumulator and checks the second-round preview and final standings.

All **556 tests** passed and the production build succeeded.

### Contact at the takeoff lip and distances near zero

Two independent DOSBox runs per case captured **129 consecutive tick samples** summed across six Finland K105 probes. The local replay runs normally through tick **350**. At EXE `0x20bc2`, the probe sets the airborne inputs for tick **351**. The hook at `0x211dc` records the integrated position and velocity before the terrain check and restores the original body-force scale. The captures then follow the native motion, animation, judging and rollout through full stop. [DOS observations](fixtures/finland-k105-contact-boundary-dos.json.gz) · [Regression](contact-boundary.test.mjs)

At exactly the lip, DOS tests for contact against the inrun height and snaps a contacting jumper to the lower ground surface. One binary32 step above the inrun height delays touchdown until tick **352**. The case immediately before the lip lands on tick **351**, falls with type **1**, and stops on tick **467**. A vertical touchdown probe also confirms the existing **π minus the incoming surface angle** calculation when horizontal velocity is zero.

Immediately after the lip, the landing offset can make the measured arc length slightly negative. DOS converts it to an integer number of centimetres before storing the measured distance, and to an integer number of half-metres for scoring (EXE `0x1aadb–0x1ab22`). The simulator now matches the raw **+0** bits when either conversion truncates to zero. The reverse-motion case retains its displayed **−0.01 m** and scores at **0 m**.

All **562 tests** passed and the production build succeeded.

### Rendered skis and body joints

The pose capture reads the local landmarks produced by the DOS draw routine at EXE `0x22808–0x230fd` alongside the stored joint values. The unmodified Finland K105 clean replay supplies **1,130** consecutive draws through tick **1131**. The one-button fall supplies **1,204** through tick **1205**. Repeated DOSBox runs corroborate the captured points and fill polling gaps. The archive contains numeric observations and source hashes. [DOS pose traces](fixtures/finland-k105-skier-pose-dos.json.gz) · [Rendering regression](skier-pose.test.mjs)

The browser uses signed ski yaw and carries the measured joint targets and rates through takeoff, contact and rollout. The renderer follows the resulting torso lean, head, knees, arms and boots, including changes in the leading leg at landing. Both normalized ski directions and all compared relative landmarks in the Three.js meshes match every native draw within **10⁻⁷**. This compares the pose relative to the skier's origin. The browser applies its own whole-model clearance correction against the snow.

The Finland distances remain **109.25 m** on tick **693** and **54.59 m** on tick **529**. Chromium played a clean landing and a fall on Raven Ridge K105 through full stop and switched between Classic and First person during playback. All **564 tests** passed and the production build succeeded.

For a fresh capture, add `--skier-pose --through-rollout --frame-samples` to the [DOS capture driver](reference-capture.cjs). Add `--one-button` to capture the fall.

### Rendered height during a fall

The Finland K105 one-button fall supplied **255** sampled draws after contact. The capture reads the final skier projection at EXE `0x234d1` after the playfield draw, including the camera tracking offset. The comparison converts the DOS screen rows to heights relative to the reference slope at each landmark. A native screen row resolves about **0.086 game units per pixel**. [Screen observations](fixtures/finland-k105-fall-screen-y-dos.json.gz) · [Height regression](skier-pose.test.mjs)

The previous renderer raised the whole model to clear its deepest point. Clearance now moves the torso and head, each ski, and the limb joints according to their own contact. The knee, elbow, and boot connections stay attached. The clearance check includes triangle edges at every track segment boundary and at the takeoff lip. The model still receives the clearance needed for its solid parts when the corresponding DOS landmarks fall below the snow.

Across the captured draws, average absolute height error fell from **0.52 to 0.35** at the hip and from **0.49–0.50 to 0.25–0.27** at the ski tips. On tick **681**, DOS draws the hip approximately **0.96** units above the slope. The browser now draws it at **0.99**, down from **1.94**. The all-hill sweep checked **236,541** poses across **96 falls**, including tick endpoints and midpoints. Every body and ski mesh cleared the rendered slope. All **565 tests** and the production build passed.

The capture driver includes the projection fields with `--skier-pose`. Use completed playfield draws after EXE `0x15447` for the skier's final screen coordinates.

### Touchdown and rebound heights across fall types

Four more Finland K105 probes provide **2,777 consecutive rendered draws** from first contact through full stop. A temporary DOSBox hook recorded the output of the unchanged skier projection routine at EXE `0x234d1`. Independent runs with the unmodified executable reproduced the draw coordinates, motion, and local pose on all **1,121** overlapping samples. The comparison uses the projected hip, head, both ski bindings, and both ski tips, with a height resolution of about **0.086 game units per pixel**. [Numeric DOS observations](fixtures/finland-k105-fall-heights-dos.json.gz) · [Height regression](skier-pose.test.mjs)

| DOS fall | First contact | Full stop | Binding height error near touchdown and rebounds |
| --- | ---: | ---: | ---: |
| 1 — Impact | 557 | 1260 | 0.315 → 0.150 |
| 2 — Landing timing | 667 | 1165 | 0.286 → 0.103 |
| 3 — Posture mismatch | 444 | 1239 | 0.480 → 0.136 |
| 5 — Missed takeoff | 431 | 1208 | 0.314 → 0.127 |

The table averages absolute error for both bindings within two ticks of touchdown, rebound takeoff, and recontact. Those windows cover **57 event ticks**. All six landmarks also have lower mean error across the full rollout of each replay.

The rendered ski now pivots toward the terrain only when its saved pitch would raise the binding above the clearance required by the blade and shin. The ski retains its yaw and stays rigid and attached to the leg. The fall renderer also uses the snow mesh's height offset and allows for the painted lines with a smaller margin. At the type-3 recontact on tick **665**, the right binding dropped from **1.50** to **0.16** above the slope. DOS projects the point about **0.02** below the slope. The final clearance pass protects the solid body and skis where DOS draws their landmarks below snow.

The all-hill sweep checked **236,541** rendered poses over **96 falls**, including tick endpoints, midpoints, and triangle edges at track segment boundaries and the takeoff lip. The minimum clearance was **0.028 game units**. Chromium replayed a clean landing and a fall through full stop on Raven Ridge K105. All **569 tests** and the production build passed.

### Ski-tip and body clearance during rebounds

A dense capture of the one-button unprepared landing adds **677 consecutive draws** from tick **529** through **1205**. The unmodified executable matched all **295** overlapping draws. The consolidated archive covers **3,454 draws** across all five fall types. The rebound comparison uses **1,410 frames** that are airborne or within two ticks of a rebound takeoff or recontact. [Numeric DOS observations](fixtures/finland-k105-fall-heights-dos.json.gz) · [Height regression](skier-pose.test.mjs)

| Landmark | Mean absolute rebound height error before and after |
| --- | ---: |
| Hip | 0.258 → 0.182 |
| Head | 0.248 → 0.236 |
| Both ski tips | 0.239 → 0.222 |

During head-first contact, the rendered torso pivots about the hips until it begins to share the load with the helmet. The arm and leg attachments follow the corrected body. When the shin has to raise the binding, the ski can pitch down toward its original tip height within the available clearance. On type-3 tick **660**, the hip drops from **0.745** to **0.240** above the slope, compared with **0.040** in DOS. On type-1 tick **698**, the left tip drops from **0.189** to **0.039**, compared with **0.021** in DOS. DOS places **1,289 of 2,820** sampled rebound tips below the slope, so the browser still shows a height difference in those poses.

The renderer keeps a **0.003**-unit margin above the snow and retains the larger margin for parts that can reach raised paint. The maximum measured rise of the paint across all 32 hills is **0.0277**. The **236,541-pose** sweep across **96 falls** found no clipping at mesh vertices or along triangle edges. Chromium played both a clean landing and a fall through full stop on Raven Ridge K105. All **570 tests** and the production build passed.

### Animation as the skier leaves the snow

The Finland K105 archive contains **26 rebound takeoffs** across the five fall types. The comparison checks the last grounded frame, the first airborne frame and the following frame for each rebound. The browser check samples **33,410 poses** around those transitions at 256 subdivisions per tick. The DOS launch tick and the skier's motion match the reference for every rebound. [DOS observations](fixtures/finland-k105-fall-heights-dos.json.gz) · [Continuity regression](skier-pose.test.mjs)

Finer contact-angle fitting and a continuous terrain tangent removed steps in the torso correction. On the missed-takeoff rebound at tick **575**, a shin edge crossed the midpoint between two joints. The old solver switched the entire height correction to the other joint, dropping the ski in a single subframe. The solver now shares the necessary correction near the midpoint and avoids sending a tiny remainder to a distant joint.

The largest extra subframe height step fell from **0.0080 to 0.00044** at the hip and **0.0025 to 0.00045** at the ski tips. Mean height above the DOS landmarks for the hip, helmet and tips at the 78 boundary frames changed from **0.32303 to 0.32280**. Meshes retained at least **0.003** units of clearance.

The playable-hill sweep covers **551 rebound takeoffs**. The inrun grooves and landing line now follow the same strips as the snow surface, removing the jump from the old paint clearance. A K60 lip contact previously raised a binding by **0.140** in a single subframe when the knee reached its correction ceiling. The correction now stays near the knee. An early fall on K200 can still pitch sharply while crossing the physical takeoff lip. The **236,541-pose** clipping sweep found no intersections across **96 falls on all 32 hills**. Chromium replayed a clean landing and a fall through full stop. All **573 tests** and the production build passed.

### Early fall across the K200 takeoff lip

A one-tick left press on DOS Russia K200 at tick **346** produced inrun contact on tick **364**. The falling skier crossed the lip and became airborne on tick **511**. Both skis pitched down about **0.325°** on that tick and continued at nearly the same rate on tick **512**. Two DOSBox projection runs agreed on all **21 draws** around the lip. The unmodified executable reproduced the four overlapping screen and local-coordinate samples. [Numeric DOS observations](fixtures/russia-k200-lip-dos.json) · [Reference regression](skier-pose.test.mjs)

Storm Canyon K200 left the lip on tick **618** after an inrun fall. The old pitch fitter estimated clearance from the ski and shin vertices. When a vertex crossed the ledge, the fit changed sharply while the rest of the edge still needed to clear the upper slope. It now includes these edge intersections and eases back to the saved pitch as the required correction diminishes. Both skis reach their saved pitch at the end of the crossing tick. The motion and no-score result still come from the same simulation.

At **1,000 subdivisions** of the crossing tick, the largest pitch step fell from **11.83° to 0.64°**. The left binding and tip sat **0.058** and **0.034** game units lower on average, respectively. All **1,001 crossing poses** passed the vertex and lip-edge checks. The **236,541-pose** sweep across **96 falls on all 32 hills** found no clipping and retained a minimum **0.003**-unit margin. Chromium replayed the early fall through full stop and displayed **No score**. All **575 tests** and the production build passed. [K200 rendering regression](../web/slope-view.test.mjs)

### Early falls across the remaining takeoff lips

The other **31 DOS hills** supplied **403 draws** in contiguous 13-frame windows around their lip crossings. All cases followed early landings on the inrun. The largest native ski pitch change on the crossing tick was **1.24°**. On Ukraine K60, a left press on tick **249** led to inrun contact on tick **265** and lip release on tick **301**. Both skis pitched down **0.81°** on that tick. Two projection runs reproduced all **13** Ukraine frames, and the unmodified executable matched three overlapping frames. [Numeric DOS observations](fixtures/dos-early-fall-lips.json.gz) · [Native projection regression](skier-pose.test.mjs)

In the browser, the ski pitch fit treated the last corner of a shin's binding ring as full support until it cleared the ledge. That made the nose correction jump, including on K75 where the rest of the shin continued to need clearance. The fitter now tapers the binding ring's influence as it leaves the inrun and blends the visual height offset used by the pitch calculation. The final mesh pass retains the exact snow surface and the same clearance margin.

The browser sweep sampled **82,080 poses** across five ticks per hill at **512 subdivisions per tick**. The largest Frost Creek K60 pitch step fell from **1.87° to 0.46°**, and Larch Pass K75 fell from **3.91° to 0.31°**. Average and peak binding and torso heights did not increase on any hill. Rotation changes individual ski-tip heights. On K60, both tip peaks stayed unchanged and the mean rose by at most **0.007** game units. At Pine Shelf K85 the nearly sideways ski still turns rapidly as it clears the physical ledge. Increasing the sampling from **512 to 32,768** subdivisions reduced the observed pitch step there from **6.70° to 0.11°**, consistent with continuous motion. [K60 and K75 rendering regression](../web/slope-view.test.mjs)

All sampled lip poses and the **236,541** poses in the full 32-hill fall sweep cleared the slope. Chromium replayed both K60 and K85 through full stop and displayed **No score**. All **578 tests** and the production build passed.

### Sideways ski release on K85

A one-tick left press on DOS Kazakhstan K85 at tick **175** landed back on the inrun at tick **193**. The skier was already airborne at the lip on tick **372**, with the right ski yawed **90.72°** from straight ahead. Its tip-to-tail pitch changed by **0.073°** on the crossing tick. Two projection runs reproduced all **13** frames around the lip. The unmodified executable matched five overlapping frames. [DOS observations](fixtures/kazakhstan-k85-sideways-lip-dos.json) · [Native projection regression](skier-pose.test.mjs)

The left ski on Pine Shelf K85 had a comparable sideways heading and saved pitch. The browser clearance fit held it much flatter until it cleared the high inrun edge. The new fit lets a nearly transverse, nose-down ski turn toward travel by up to **10°** as it passes the lip. It accepts the turn and the downward pitch only within the prior pose's clearance requirement, checked at vertices and at every snow segment the edges cross. The temporary yaw unwinds as the ski leaves the ledge.

| Frame relative to the lip | DOS right ski | Browser left ski before | Browser left ski after |
| ---: | ---: | ---: | ---: |
| −2 | −45.00° | −14.24° | −15.81° |
| −1 | −45.06° | −13.73° | −29.82° |
| 0 | −45.14° | −45.26° | −45.26° |
| +1 | −45.22° | −45.27° | −45.27° |
| +2 | −45.29° | −45.27° | −45.27° |

The largest pitch step at the simulation ticks fell from **31.53° to 15.45°**. At 1,024 subdivisions per tick it fell from **3.39° to 0.06°**. Across 60 Hz render phases, the worst step fell from **32.08° to 27.59°**. Neither binding, ski tip nor torso rose above its previous height at any of the **13,325** sampled K85 poses. [K85 rendering regression](../web/slope-view.test.mjs)

The **82,080** lip poses and **236,541** full-fall poses across the 32 playable hills retained the minimum **0.003**-unit margin. Chromium replayed the K85 fall through full stop and displayed **No score**. All **580 tests** and the production build passed.
