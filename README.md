# Hill Size Deluxe

Hill Size Deluxe is a free 3D ski jumping game for your browser. Its jump physics and competition rules are inspired by Deluxe Ski Jump 2.10 for DOS. Time your takeoff, adjust your pitch in flight, and go for distance and a clean telemark landing.

Chase your personal best on 32 original hills from K50 to K250, or compete in World Cup and Team Cup events.

**[Play Hill Size Deluxe in your browser](https://davidzenz.github.io/hill-size-deluxe/)**

![A ski jumper in flight over Raven Ridge K105 in the Classic camera view](docs/gameplay.png)

## Your first jump

Choose **Watch demo** to see the timing on your current hill. In **Practice**, leave **Timing cues** on while you learn the takeoff and landing.

1. Select **Start jump**, then press **Z** to leave the gate.
2. At the takeoff lip, press **Z** and **X** together. Hold through takeoff, then release.
3. In the air, make small pitch adjustments with **↑** and **↓**.
4. Just before touchdown, press **Z** or **X** for a telemark, or both for a two-footed landing. Check your distance and the five judges’ marks after you land.

On a German QWERTZ keyboard, use **Y** for the left ski control.

**Mouse.** Select **Use mouse** after starting a jump. Left-click to leave the gate, hold both buttons at takeoff, and move the mouse up or down to steer. Use one button or both to land, and press **Esc** to release the pointer.

**Touchscreen.** Use the on-screen **Z**, **X**, and arrow buttons. Hold **Z** and **X** with two fingers at takeoff.

Press **C** to cycle through Follow, Wide, Classic, and First person. Press **P** to pause.

## Game modes

- **Practice.** Jump any hill, turn off the timing cues when you’re ready, and chase your personal best.
- **World Cup.** Pick your hills and jump two rounds on each. Enter up to 16 competitors, including up to eight CPU jumpers. Watch their jumps or let the game simulate them.
- **Team Cup.** Compete with up to four teams of four jumpers. Set each team to local or CPU control and jump for the team standings.

Between hills, use **Save cup** or press **S** on the standings screen. Resume from the same cup’s menu. Personal bests and cup saves are stored in your browser.

## Replays

Open **Replays** to watch your last completed jump. Download it as a JSON file to share, or open a replay someone sends you. You can switch camera views during playback.

## Developer notes

Use Node.js 24 to run the game locally.

```sh
npm ci
npm run dev
```

Run `npm run test:web` to check the browser game logic. Use `npm run build` to generate `dist/` and `npm run preview` to try the production build locally. Pushes to `main` run the web tests and publish the build to GitHub Pages.

The 3D view uses WebGL 2. The hill profile and simulation remain playable when WebGL 2 is unavailable.

To add a hill, give it a unique name, K-point, inrun steepness factor, and terrain bank parameter in [the hill roster](web/hills.mjs). Keep the replay ID when renaming a released hill.

For the full reference suite, put `DSJ.EXE` and `EXAMPLE.RPL` from your copy of DSJ 2.10 in the workspace root and run `npm test`. See the [project goal](GOAL.md) and [DOS verification log](analysis/PROGRESS.md) for the parity targets and reference evidence.

## The game that inspired us

When I was a kid, I played Jussi Koskela’s Deluxe Ski Jump 2.10 for DOS with friends. We made Hill Size Deluxe to bring back the fun of taking turns and trying to outjump each other, with a new set of hills you can play in your browser.

We aimed for a 1:1 match with the original game’s jump physics, controls, scoring, and competition rules.

Thanks to Jussi for making the game that inspired this one. The original DOS version is available from [Mediamond’s Deluxe Ski Jump 2 download page](https://www.mediamond.fi/dsj2/downloads/).
