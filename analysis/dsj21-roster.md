# Original DSJ 2.1 hill roster and DOS evidence

Mediamond describes all 32 PC hills as fictional. The country names identify levels in the game. Finland K105 therefore has no corresponding venue named by the publisher whose survey can supply its profile. DSJ24.PL catalogs custom hills for DSJ4. [Mediamond release](https://www.mediamond.fi/press/dsj2-for-android/) · [DSJ2 hill labels](https://www.mediamond.fi/dsj2/hillrecords/?act=Show&group=0&list=a) · [DSJ4 custom hill database](https://dsj24.pl/)

Each result below gives the distance and the DOS ticks from first contact to full stop. The first four IDs use the Finland baseline and the three other demo hill comparisons. IDs 5–32 use the clean and fall cases whose exported replays were also played in DOS. The K-points in Mediamond's list match all 32 native initializer cases. [Finland regressions](dos-cycle-timing.test.mjs) · [Cross-hill regressions](cross-hill-browser.test.mjs) · [Native initializer evidence](fixtures/hill-initializer-evidence.json)

| DOS ID | Hill | K-point | Clean | Fall | Beyond the outrun join |
| ---: | --- | ---: | --- | --- | --- |
| 1 | Finland | K105 | 109.25 m · 693 → 1131 | 54.59 m · 529 → 1205 | Replay and probe |
| 2 | Switzerland | K170 | 99.55 m · 733 → 1384 | 101.18 m · 737 → 1532 | Replay and probe |
| 3 | Czech Rep. | K135 | 94.09 m · 657 → 1302 | 95.44 m · 660 → 1466 | Direct probe |
| 4 | Belarus | K220 | 101.10 m · 732 → 1439 | 102.50 m · 735 → 1561 | Replay and probe |
| 5 | Austria | K70 | 72.94 m · 562 → 980 | 22.77 m · 398 → 1033 | Direct probe |
| 6 | USA | K130 | 79.16 m · 715 → 1387 | 79.51 m · 716 → 1520 | Replay and probe |
| 7 | Latvia | K165 | 118.07 m · 783 → 1325 | 118.70 m · 785 → 1428 | Replay and probe |
| 8 | Poland | K80 | 91.15 m · 620 → 1006 | 22.67 m · 399 → 1011 | Direct probe |
| 9 | Japan | K210 | 233.44 m · 1083 → 1423 | 40.02 m · 562 → 1568 | Replay and probe |
| 10 | Belgium | K95 | 126.23 m · 759 → 1190 | 23.33 m · 452 → 1412 | Replay and probe |
| 11 | Iceland | K190 | 103.36 m · 756 → 1355 | 103.93 m · 758 → 1480 | Replay and probe |
| 12 | England | K50 | 52.56 m · 491 → 868 | 53.09 m · 493 → 848 | Direct probe |
| 13 | Germany | K120 | 135.51 m · 837 → 1237 | 27.86 m · 471 → 1288 | Replay and probe |
| 14 | Estonia | K155 | 93.24 m · 697 → 1366 | 93.85 m · 699 → 1495 | Replay and probe |
| 15 | Norway | K90 | 76.90 m · 613 → 1073 | 77.25 m · 614 → 1118 | Direct probe |
| 16 | Australia | K240 | 300.82 m · 1354 → 1615 | 49.99 m · 586 → 1664 | Replay and probe |
| 17 | Ireland | K125 | 81.86 m · 605 → 1069 | 82.19 m · 606 → 1157 | Replay and probe |
| 18 | Ukraine | K60 | 3.14 m · 323 → 1033 | 15.31 m · 363 → 1076 | Direct probe |
| 19 | Hungary | K180 | 226.40 m · 1037 → 1630 | 35.82 m · 529 → 1857 | Replay and probe |
| 20 | Sweden | K140 | 96.30 m · 705 → 1272 | 96.90 m · 707 → 1373 | Replay and probe |
| 21 | Italy | K230 | 123.97 m · 905 → 1519 | 250.89 m · 1215 → 1456 | Replay and probe |
| 22 | Denmark | K75 | 66.85 m · 573 → 1126 | 67.41 m · 575 → 1195 | Direct probe |
| 23 | Slovakia | K110 | 129.25 m · 783 → 1078 | 32.54 m · 514 → 1124 | Replay and probe |
| 24 | Canada | K185 | 204.26 m · 975 → 1323 | 37.91 m · 522 → 1473 | Replay and probe |
| 25 | Lithuania | K145 | 29.38 m · 514 → 1357 | 30.42 m · 516 → 1464 | Direct probe |
| 26 | Kazakhstan | K85 | 65.34 m · 565 → 988 | 65.94 m · 567 → 1071 | Replay and probe |
| 27 | China | K205 | 104.46 m · 765 → 1457 | 104.79 m · 766 → 1595 | Replay and probe |
| 28 | France | K160 | 108.93 m · 822 → 1429 | 109.46 m · 824 → 1513 | Direct probe |
| 29 | Holland | K100 | 75.04 m · 581 → 1069 | 75.59 m · 583 → 1175 | Replay and probe |
| 30 | Russia | K200 | 228.58 m · 1064 → 1391 | 32.90 m · 554 → 1552 | Replay and probe |
| 31 | Korea | K150 | 100.81 m · 740 → 1407 | 101.41 m · 742 → 1528 | Replay and probe |
| 32 | Slovenia | K250 | 283.14 m · 1233 → 1490 | 46.42 m · 601 → 1608 | Replay and probe |

The outrun column describes terrain evidence across the archives, including replays beyond the two examples listed. A grounded jumper crossed the join on 23 hills. Direct DOS queries measured points 5 and 15 game units past the join on each of the other nine hills. The terrain probe also checked the join and the adjacent binary32 coordinate on both sides on all 32 hills. [Outrun probes](fixtures/dos-outrun-boundaries.json) · [Interior outrun probes](fixtures/dos-outrun-interior.json) · [Inrun and lip probes](fixtures/dos-inrun-boundaries.json)

The Finland K105 reference also has a standalone profile checked against 359 distinct terrain coordinates and 347 inrun angle and height samples. The other hills' trajectory comparisons use the terrain readings taken during the recorded native runs. These are measurements of the original levels for verification. Northline's playable hill profiles are independently designed. [Finland profile verification](verify-finland-geometry.mjs) · [Checkpoint coverage](PROGRESS.md#checkpoint-verification-status)

## Geometry measurements

The [geometry CSV](dsj21-hill-geometry.csv) contains 672 measurements from DOS. Each of the 32 hills has the starting gate, 12 boundary samples, three landing heights, three landing slopes and two points past the outrun join. Each row identifies its source fixture, case and DOS tick.

- `x` and `height` are longitudinal game coordinates. `slope` is rise over run. `surface_angle_rad` is the native angle in radians.
- The boundary rows include the nearest binary32 coordinates before and after each join. At the exact takeoff lip the recorded height comes from the landing surface and the recorded angle comes from the inrun.
- The landing heights come from collision queries. The landing slopes come from the jump-distance midpoint probes and have their own coordinates. The quarter, midpoint and three-quarter samples are the nearest archived observations to those fractions of the measured span within each section. Blank cells indicate values absent for that row.
- Outrun rows marked `plus-5` and `plus-15` are direct queries at those offsets from the join. Two independent DOSBox runs reproduced both values at each coordinate.

The export checks the hill order and replay hashes across the initializer and boundary archives, checks the binary32 bytes of each boundary sample, and validates the landing slope query digests. Coverage is limited to the measured longitudinal points. [Export script](export-dos-hill-measurements.mjs)

```sh
node analysis/export-dos-hill-measurements.mjs > analysis/dsj21-hill-geometry.csv
```
