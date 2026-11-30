# Hill Size Deluxe

Hill Size Deluxe is a standalone Three.js browser game with 32 independently designed hills from K50 to K250. Raven Ridge K105 is the starting hill. Practice runs include inrun, takeoff, flight, telemark or two-footed landing, falls, and rollout to a full stop with five judge marks.

The [project goal](GOAL.md) defines the target for physics and game-rule parity.

## Run locally

```sh
npm ci
npm run dev
```

Open the address printed by Vite. The 3D view uses WebGL 2. The hill profile and simulation remain playable if WebGL 2 is unavailable.

- **Keyboard** — Select **Start jump**, then press **Z** to leave the gate. Hold **Z + X** together at the lip, then release after takeoff. Use **↑ / ↓** for pitch. Press **Z** or **X** for a telemark, or both for a two-footed landing.
- **Mouse** — After starting a jump, select **Use mouse** to lock the pointer. Click the left button to leave the gate. Use both buttons to take off and vertical movement to steer. Press **Esc** to release the pointer.
- **Touchscreen** — Tap the on-screen **Z** to leave the gate. Press **Z** and **X** with two fingers to take off.

Use **Watch demo** to see the timing on the selected hill. Personal bests save in the browser. **Replays** plays the last completed jump and downloads or opens 70 Hz JSON replay files. Existing browser saves and Northline replay files still work.

The camera selector offers **Follow**, **Wide**, **Classic** and **First person**. Use **C** to cycle views during a jump or replay. Classic tracks the jumper from the side with framing measured from the DOS game. First person follows the skier's head and shows the skis and slope ahead.

**World Cup** supports up to sixteen competitors, including up to eight CPU opponents. **Team Cup** supports up to four teams of four jumpers, with local or CPU controls per team. Pick the hills and complete two rounds at each hill. Press **Z** or click the left mouse button with mouse lock to leave the gate. You can watch CPU opponents or simulate their jumps immediately. **By opponent** uses the DOS difficulty assignments and draws a level for each random opponent at cup setup.

The cup gate shows the points and estimated distance needed to tie the current hill leader when there is a positive target. The jump result shows the cumulative score for the current hill and the provisional place. A saved replay shows the individual jump score.

A watched CPU jump stays on its result until you continue. Simulating a CPU jump advances the cup at first contact. Either kind of replay shows the full rollout.

On the standings screen between hills, choose **Save cup** or press **S**. Open the cup menu and choose **Resume saved World Cup** or **Resume saved Team Cup** to return to those standings. Each cup has its own save, and the next hill starts with fresh wind.

After a live result, press either jump control or choose **Continue** when it becomes available. You can advance while a jumper is still rolling out. Replay playback continues through full stop.

Choose **Pause** or press **P** during a jump. The menu lets you resume or end the current Practice attempt, replay, or cup. Saved cup checkpoints remain available.

## Build and verify

```sh
npm run test:web
npm run build
npm run preview
```

The production build is in `dist/` and can be served by a static web server.

The browser tests verify a clean landing and a fall on each of the 32 hills. Replays play through full stop. The export preserves the live inputs and the tick when a result was dismissed.

### DOS reference checks

For the full reference suite, place `DSJ.EXE` and `EXAMPLE.RPL` from your copy of DSJ 2.10 in the workspace root and run `npm test`. See the [DOS verification log](analysis/PROGRESS.md) for the archived traces and capture tools. The DOS installation, configuration, and registration stay local.

## Add a hill

Add a roster entry in [web/hills.mjs](web/hills.mjs) with a unique name, K-point, inrun steepness factor and terrain bank parameter. The course generator supplies the starting gate, inrun, lip, landing slope, outrun and K-point marker to both the renderer and simulation. Roster entries derive their replay IDs from their names, so preserve the ID when renaming a previously released hill.
