# Deluxe Ski Jump 2.10 in a browser

The supplied DOS release runs in a browser with its original simulation. On 29 November 2026 I launched a temporary local copy, played a shipped replay and exercised a live practice attempt. A desktop web app can use this approach to preserve the game's physics and scoring routines. Exact input response and real-time speed still require comparison against a specified DOS reference.

## What ran

The test used the js-dos `emulators` 8.5.3 WebAssembly DOSBox worker. I mounted copies of the four files below on DOS drive C, selected English, accepted the sound setup and launched the game through its normal menus. The emulator used a fixed 40,000-cycle setting with audio output disabled. Later measurements found about 26–27 guest ticks per host second at 40,000 cycles and about 68–69 during full replays at 100,000 cycles on the tested Mac. Both settings preserved the original nominal 70 Hz simulation timestep. Timing on physical DOS hardware remains unmeasured. [Host-clock measurements](PROGRESS.md#dos-guest-ticks-against-the-host-clock) · [Cycle sweep](PROGRESS.md#dosbox-cpu-cycles-and-replay-pace)

| File | Role in this test | Bytes |
| --- | --- | ---: |
| DSJ.EXE | Original 16-bit DOS MZ executable. Contains a Borland runtime copyright string and references to the data, config, replay and cup-save files. | 168,128 |
| DSJ.DAT | Indexed resources. The file contains 83 occupied directory entries, including menu text in 11 languages and two complete 320 × 200 indexed images. | 574,508 |
| DSJ.CFG | Original binary configuration copied into the emulator. The running game identified itself as the demo. | 993 |
| EXAMPLE.RPL | Shipped jump used for the playback test. | 1,222 |

Executable SHA-256: `4565152f18f3de25cae3fe220a2d19ce96744ba70b9b5c4eeb5ea5d338e65e30`

| Test | Observed result |
| --- | --- |
| Boot and menu navigation | The executable switched to a 320 × 200 framebuffer and accepted mouse selections in the language, sound and game menus. |
| Replay Studio | The game identified the bundled replay as Finland K105, player EXAMPLE, 109.25 m. Playing it showed the jumper moving down the inrun. The distance is the value displayed by Replay Studio. |
| Interactive practice | On Finland K105 the game accepted the start click, processed a timed two-button input, and displayed a disqualification and an automatic replay of the attempt. |

[Replay details screenshot](sample-replay.png) · [Live practice result screenshot](practice-result.png)

## Feature coverage

The practice selector showed Finland K105, Switzerland K170, Czech Republic K135 and Belarus K220 as available. Mediamond lists 28 additional hills for the registered version, along with hot-seat multiplayer, Team Cup, cup saves and web hill records. The manual gives a maximum of 16 players and a hill range of K50–K250. The test covered the supplied demo configuration. Full-edition play, save persistence across a browser restart, sound output and external record submission remain untested. [Included manual](../READ-ENG.TXT) · [Publisher's full-version feature list](https://www.mediamond.fi/dsj2/buy/)

## Fidelity and implementation

For original gameplay, run the executable and resources unchanged in a browser worker, capture relative mouse motion and both button transitions, present the original framebuffer and audio, and persist the game's writable DOS files. This keeps the original decisions about wind, posture, hill contact, judging, cup standings and records inside the game. Mouse delivery is particularly important. The manual specifies that pressing both buttons together initiates takeoff, while staggering the landing presses changes telemark width. [Game controls](../READ-ENG.TXT) · [js-dos player controls and storage](https://js-dos.com/player-api.html)

A standalone rewrite would have to recover the simulation step, arithmetic and rounding, input sampling, wind and random state, hill geometry, landing and collision conditions, and judge calculations. The folder contains the compiled release and no source project. REA recognized the DOS MZ target, but its Ghidra 16-bit analysis provider was unconfigured. This investigation did not recover the physics equations or establish the replay's internal encoding.

A subsequent investigation configured Ghidra and reproduced the Finland K105 jump from replay inputs through first contact in standalone JavaScript. Chrome and the original DOS game both produced 109.25 m on the bundled replay and 54.59 m when the same takeoff used one button. [Standalone recovery results](finland-recovery.md)

To test equivalence, choose a reference DOS installation with fixed emulator settings or a specified physical PC. Start both runs with the same hill, initial state and wind. Feed the same mouse deltas and button transitions at the same simulation ticks. Compare takeoff and first ground contact, sampled jumper positions, distance, individual judge marks and any fall or disqualification. Measure elapsed time and physical mouse response separately. Replay Studio and the publisher's historical jumps provide playback fixtures. Live input comparisons establish whether the browser delivers the same jump. [Publisher's replay archive](https://www.mediamond.fi/dsj2/replays/) · [Emulator input and capture API](https://js-dos.com/command-interface.html)
