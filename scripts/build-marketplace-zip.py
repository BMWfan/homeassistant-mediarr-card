"""Package the unchanged standalone card and canonical icon for Marketplace."""
import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    # Read both inputs before opening the destination, so a missing source
    # cannot produce a partial package that could be published.
    members = (
        ("mediarr-card.js", (ROOT / "mediarr-card.js").read_bytes()),
        ("icon.png", (ROOT / "brand/icon.png").read_bytes()),
    )
    with ZipFile(args.output, "w") as archive:
        for name, content in members:
            info = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, content, compress_type=ZIP_DEFLATED, compresslevel=9)


if __name__ == "__main__":
    main()
