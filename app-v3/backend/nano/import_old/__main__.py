"""The command line of the import; see ``nano.import_old``."""

from __future__ import annotations

import argparse
import logging
import sys
from collections import Counter
from pathlib import Path

from nano import storage
from nano.as_user import drop_root
from nano.import_old import old_catalogue, write
from nano.import_old.read import OldFolder, OldPhoto, read_folder
from nano.settings import REPO_ROOT


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m nano.import_old", description="Import the old app's photos.")
    parser.add_argument("folder", type=Path, help="a copy of the old `outputs` folder")
    parser.add_argument("--dry-run", action="store_true", help="only say what would happen")
    parser.add_argument("--costs", type=Path, help="the old costs.db, when it is not in the folder")
    parser.add_argument("--replace-catalogue", action="store_true", help="also when the new catalogue was changed")
    options = parser.parse_args()
    logging.basicConfig(level="WARNING")
    drop_root()
    sys.exit(run(options.folder, options.dry_run, options.costs, options.replace_catalogue))


def run(folder: Path, dry_run: bool = False, costs: Path | None = None, replace_catalogue: bool = False) -> int:
    """→ exit code: 0 done, 1 not started or not finished."""
    if not folder.is_dir():
        print(f"There is no folder {folder}. Give the full path of the copied `outputs` folder.")
        return 1
    if str(REPO_ROOT) not in sys.path:
        sys.path.insert(0, str(REPO_ROOT))  # the old price list
    storage.make_folders()
    print(f"Reading {folder} (nothing in it will be changed) …", flush=True)
    found = read_folder(folder, costs)
    here = write.already_here(found.photos)
    new = [p for p in found.photos if p.stem not in here]
    size = sum(f.stat().st_size for p in new for f in p.files)
    free = storage.disk_usage()["free"]
    if size * 1.1 > free:
        print(f"Not started: the photos need {size / 1e9:.1f} GB, the disk has {free / 1e9:.1f} GB free.")
        return 1
    failed: list[tuple[str, str]] = []
    for number, photo in enumerate(new if not dry_run else [], start=1):
        try:
            write.add_photo(photo)
        except Exception as exc:
            failed.append((photo.result.name, f"{type(exc).__name__}: {exc}"))
        if number % 50 == 0:
            print(f"  {number} of {len(new)} …", flush=True)
    catalogue_note = old_catalogue.import_catalogue(folder, dry_run=dry_run, replace=replace_catalogue)
    done = [p for p in new if p.result.name not in dict(failed)]
    _summary(found, done, len(here), failed, size, dry_run)
    print(f"Catalogue: {catalogue_note}")
    return 1 if failed else 0


def _summary(
    found: OldFolder, done: list[OldPhoto], here: int, failed: list[tuple[str, str]], size: int, dry_run: bool
) -> None:
    print()
    print("DRY RUN, nothing was written. This would be imported:" if dry_run else "Imported:")
    print(f"  {len(done)} photos and films, {size / 1e6:.1f} MB")
    for kind, count in Counter(p.kind for p in done).most_common():
        print(f"    {count:5}  {kind}")
    if done:
        print(f"  made between {done[0].created_at:%Y-%m-%d} and {done[-1].created_at:%Y-%m-%d}")
        print(f"  their cost: ${sum(p.cost for p in done):.2f}")
        for source, count in Counter(p.cost_from for p in done).most_common():
            if source != "old records":
                print(f"    {count} of them without a record; cost from: {source}")
    if here:
        print(f"Already here, left alone: {here}")
    if found.cost_rows:
        print(f"The old cost list has {found.cost_rows} renders for ${found.cost_total:.2f} (also deleted ones).")
    for reason, count in found.skipped.most_common():
        print(f"Not needed: {count} {reason}")
    bad = found.broken + failed
    if bad:
        print(f"Skipped, because something is wrong with them: {len(bad)}")
        for name, why in bad:
            print(f"  {name}: {why}")


if __name__ == "__main__":
    main()
