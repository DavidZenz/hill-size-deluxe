# Finland K105 hill geometry

The DOS executable builds the Finland hill from constants embedded in code. The standalone [geometry module](finland-k105.mjs) evaluates the inrun, the ground under and beyond it, the combined surface angle and the measured distance along the slope. It uses internal game coordinates.

## Locating Finland in the executable

All file addresses below are hexadecimal offsets in the unmodified 168,128-byte DSJ.EXE, SHA-256 `4565152f18f3de25cae3fe220a2d19ce96744ba70b9b5c4eeb5ea5d338e65e30`. A far target below uses its original MZ segment relative to the load image. Convert it to a file offset using `0x36E0 + segment * 16 + offset`. DS offsets refer to the game's active data segment.

- The first entries in the two parallel tables at `0x28E54` and `0x28F54` are the Pascal strings `rec-fin` and `K105`. Those tables have 32 slots of 8 and 5 bytes, respectively.
- At `0x16659` the game loads the hill ID and compares it with 1 at `0x1665C`. The selected branch passes its parameters to `2009:051F` and `2009:06E1` at `0x16696` and `0x166CE`. The second call takes the K-point argument 105 at `0x166BE` and writes it to `DS:45FC`. The next three branches pass 170, 135 and 220, matching Switzerland, Czech Republic and Belarus on the demo's hill selector.
- The bundled replay identifies the course as Finland K105. The game displays 109.25 m for that replay. This result is a distance reference only. [Replay details](sample-replay.png)

## Where the full hill roster is defined

`DSJ.EXE` contains the geometry inputs for all 32 original hills. The dispatcher checks IDs 1 through 32 in order from file offset `0x1665C` through the common continuation at `0x185B8`. Each branch pushes 20 immediate words before calling the inrun initializer and 21 before calling the ground initializer. The ground initializer covers the landing slope and outrun and stores the K-point at `DS:45FC`. The parameters are embedded in the instructions of each branch.

| Hill | Selector | Inrun call | Ground call |
| --- | --- | --- | --- |
| Finland K105 | `0x1665C` | `0x16696` | `0x166CE` |
| England K50 | `0x1718E` | `0x171C9` | `0x17202` |
| Italy K230 | `0x17A31` | `0x17A6B` | `0x17AA6` |
| Slovenia K250 | `0x184C1` | `0x184F9` | `0x18534` |

The original bytes and the DOS MZ relocation table confirm all 64 far calls. They resolve to the two shared initializers at file offsets `0x23C8F` and `0x23E51`. The K-point argument in each branch agrees with the corresponding label in the executable's 32-entry K-point table at `0x28F54`. The saved REA/Ghidra observation of the dispatcher independently shows 32 calls to each initializer (`ev_f03d1d5aec6e7f139ac41c468e6c1416a353ccc0843a8410de5dff2c931387f8`). This identifies the records in the DOS executable. The standalone profile verification below covers Finland K105.

Fresh Replay Studio sessions in the unmodified registered game matched the bytes of all **14 direct fields on each of the 32 hills**. The fields include the K-point, inrun breakpoints and takeoff lip, landing curve parameters and outrun transition. Each capture includes a completed sample on tick 2. Across the sessions, all 163 distinct observed gate ticks agreed with their hill's initial values.

A second set of unmodified sessions reproduced the direct fields and added **five calculated fields per hill**. The regression starts from the embedded inputs and computes the two inrun join coefficients, the reciprocal landing width, and the two outrun join coefficients. All **160 calculated values** matched the native binary32 bytes over 173 distinct observed gate ticks. The fixture records hashes of the sampled state and capture files. These checks cover initialization. Finland K105 has a separate comparison of the evaluated terrain functions. [Runtime evidence](fixtures/hill-initializer-evidence.json) · [Initializer regression](hill-initializer-evidence.test.mjs)

Use `--terrain-parameters --until-tick 8 --frame-samples` with the native [capture driver](reference-capture.cjs) to repeat an initializer capture for a replay. Supply `--game-dir registered-dos` and the replay's `--hill-k`.

## Shape and arithmetic

Let `S` mean a store to IEEE-754 binary32. Original arguments and intermediate values explicitly stored to dword memory were rounded this way. The original executes x87 calculations between stores. The module uses JavaScript numbers between those same storage boundaries. Full numerical equivalence across all possible inputs has not been established.

| Region of the surface | Recovered height in game units |
| --- | --- |
| Inrun, x below 9 | Constant height `S(m*9 + 221)` |
| Inrun, x from 9 through 23 | `S(m*x + 221)`, where `m=S(-1.1)` |
| Curved inrun through the lip | `S(a*x*x + b*x + c)`, where `a=S(0.017)`, `b=S(m−2*a*23)`, and `c=S(m*23+221−a*23*23−b*23)` |
| Landing slope beyond the lip through x=220 | `S(132 − 48*tanh((x−132)*S(1/52)))`. The implementation retains the two exponentials and their quotient used by the original. |
| Outrun beyond x=220 | A quadratic with `a=S(0.003)`. The initializer fits its linear and constant coefficients to the stored height and slope at 220. |

The game maintains separate functions for the inrun and the ground under it. Under the inrun the ground function applies a correction with factor `S(0.6)`. At the lip, the two physical surfaces have different heights. The combined height switches to ground at `x >= S(52.3)`, while the angle uses the inrun through equality. On the standalone implementation the inrun lip is about 178.06433 units high and ground at the same x is about 175.72244. Preserving these comparisons matters for sampling takeoff and surface contact.

| Routine in DSJ.EXE | Recovered role |
| --- | --- |
| `0x23770`, `0x23831` | Inrun height and its piecewise slope. The derivative returns zero before 9 and uses the straight-line slope at 9. |
| `0x238CE`, `0x23A82` | Ground height and slope, including the under-ramp correction. Height caches its previous binary32 x/y pair at `DS:14B4` and `DS:460A`. |
| `0x23C8F`, `0x23E51` | Store hill parameters and calculate continuity coefficients. |
| `0x23D97`, `0x23DE6` | Combined height and angle. The angle is the arctangent of the selected single-precision derivative in radians. |
| `0x1B6E3`, `0x1B70F`, `0x1B72F`, `0x1B73C` | A group of calls to the combined height routine that compares the profile to `DS:5250` and calculates a ratio using samples relative to `DS:5248`. This connects the geometric functions to the jumper update. |

The file encodes x87 operations using Borland's floating-point interrupt sequences. For example `CD 35 46 2A` in the first initializer loads a single from `[BP+0x2A]`, and `CD 35 1E 72 45` stores it into `DS:4572`. The runtime's conversion at `0x25F06` corroborates this interpretation. The landing curve calls `21FB:0CB1`. Its interrupt dispatch leads to `FLDL2E` at `0x25E1B` and the base-2 exponential calculation. The angle uses `21FB:0CA7`, whose implementation reaches `FPATAN` at `0x25D91`.

## Measuring a jump

At `0x1AA78` the result logic checks for states 11 or 12 and a still-clear result flag at `DS:4C58`. If the jumper's `DS:5248` exceeds the lip coordinate, it subtracts the current `DS:4C8E` offset and calls the integrator at `0x23FA0` with starting x equal to the lip, the adjusted endpoint, and step `S(0.1)`. For each step it evaluates the ground slope at the midpoint and accumulates `step * sqrt(1 + slope²)` into a binary32 total. The final step is shortened to reach the endpoint. For jumper x at or before the lip, the game writes zero to both distance fields on this path.

The length at `DS:523E` is `S(trunc(100*total)/100)`. The distance used for points at `DS:5242` is `trunc(2*length)/2`. The constants are at `0x19941` and `0x1985F`. Both conversions call `21FB:0C39`, which loads x87 control word `0x1F3F` (truncate toward zero) before `FISTP`. The function `measureLanding(playerX, offset)` expects the two inputs at the instant of measurement. It does not infer a first-contact tick from a later position.

During the example replay, tick 692 was in state 8. On tick 693, state 11, the captured x was 144.60879516601562 and the offset was 0.3142857253551483. The JS routine generated **109.25 m** and **109.0 m for scoring** from these two inputs. Both values match the original result fields once written. Later samples in state 11 show the skier continuing to move while those result fields stay fixed.

## Checks against the running game

A read of the unmodified executable's DOS memory during Finland play yielded the values below. These coefficients independently check the constants and the arithmetic used to join the inrun and landing sections.

| DS addresses | Captured binary32 values in address order |
| --- | --- |
| `456A, 456E, 4576, 457A, 457E` | −1.100000023841858, 221, 9, 23, 52.29999923706055 |
| `4582, 4586, 458A` | 0.017000000923871994, −1.8820000886917114, 229.9929962158203 |
| `45D8, 45DC, 45E0, 45E4, 45E8` | 132, 132, 48, 0.01923076994717121, 220 |
| `45EC, 45F0, 45F4` | 0.003000000026077032, −1.4370654821395874, 258.10125732421875 |

During playback, all 594 distinct cached ground coordinates in one 957-snapshot capture returned precisely the recorded binary32 heights. All 368 observations in states 1–4 also matched the jumper's height and slope angle. For example, at tick 348, x=52.22821807861328, the game reported inrun height 178.07186889648438, angle −0.10584355145692825 and ground below it at 175.73822021484375. Repeated video frames can sample the same simulation tick. The ground cache may contain a rendering query far from the jumper.

Run `node analysis/verify-finland-geometry.mjs` to compare the module to the [saved fixture](fixtures/finland-k105-example.csv), or pass the path to another capture with the same columns. The saved fixture retains observations shared by two runs. It verifies 359 distinct cached terrain coordinates, 347 approach height/angle observations, the 109.25 m result, and the 109.0 m scoring distance. Live inputs, aerodynamic forces, judging and collision response need their own comparisons.
