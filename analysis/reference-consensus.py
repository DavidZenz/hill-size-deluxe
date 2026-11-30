"""Select one repeated guest-memory observation per replay tick from two raw CSVs."""

import argparse
import csv
import hashlib
import struct
from collections import defaultdict
from pathlib import Path


def read_observations(path):
    with path.open(newline="") as source:
        reader = csv.DictReader(source)
        fields = [name for name in reader.fieldnames if name not in ("cs", "ip")]
        by_tick = defaultdict(dict)
        for row in reader:
            values = tuple(row[name] for name in fields)
            tick = int(row["tick"])
            # The replay update and drawing code share this segment. Limit the
            # priority to the drawing address range following the update.
            rendering = int(row["cs"]) == 0x0E58 and 0x2AF8 <= int(row["ip"]) < 0x59D8
            by_tick[tick][values] = by_tick[tick].get(values, False) or rendering
    return fields, by_tick


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("first", type=Path)
    parser.add_argument("second", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--one-button", action="store_true", help="Save compact takeoff and contact checkpoints")
    args = parser.parse_args()
    fields, first = read_observations(args.first)
    other_fields, second = read_observations(args.second)
    if fields != other_fields:
        raise ValueError("Raw capture schemas differ")

    selected = []
    for tick in range(2, 701):
        shared = [row for row in first[tick] if row in second[tick]]
        if not shared:
            raise ValueError(f"No identical full state at tick {tick}")
        # Ties prefer the later observed candidate in the first capture.
        best = max(reversed(shared), key=lambda row: first[tick][row] + second[tick][row])
        selected.append(best)
    if args.one_button:
        digest_fields = [
            "x", "height", "vx", "vy_down", "angle1", "angle2", "body_scale",
            "pose", "phase", "distance", "scoring_distance",
        ]
        digest_indices = [fields.index(column) for column in digest_fields]
        digest = hashlib.sha256()
        for row in selected[:528]:
            digest.update(struct.pack("<11f", *(float(row[i]) for i in digest_indices)))
        print("Ticks 2–529, little-endian float32 trajectory SHA-256:", digest.hexdigest())
        probes = {2, 64, 65, 85, 335, 336, 347, 348, 349, 350, 400, 500, 600, 672, 693, 700}
        previous = None
        for row in selected:
            values = dict(zip(fields, row))
            tick = int(values["tick"])
            flags = (values["phase"], values["airborne"], values["distance"] != "0")
            if flags != previous:
                probes.update([tick - 1, tick, tick + 1])
            previous = flags
        columns = [
            "tick", "phase", "airborne", "left", "right", "motion_y", "x", "height",
            "vx", "vy_down", "distance", "scoring_distance", "p525c", "p4c84",
            "p4c88", "p52b0", "p4c8e", "p5299", "p529d", "pose", "angle1",
            "angle2", "body_scale", "p52c0", "p52aa", "p52ac", "p52ec", "rng",
            "p5330", "p5354", "p5378", "p539c", "p4ca8", "p4caa", "p4cac", "p4cb0", "p4cb4",
        ]
        indices = [fields.index(column) for column in columns]
        tick_index = fields.index("tick")
        selected = [[row[i] for i in indices] for row in selected if int(row[tick_index]) in probes]
        fields = columns
    with args.output.open("x", newline="") as target:
        writer = csv.writer(target, lineterminator="\n")
        writer.writerow(fields)
        writer.writerows(selected)
    print(f"Wrote {len(selected)} independently reproduced snapshots")


if __name__ == "__main__":
    main()
