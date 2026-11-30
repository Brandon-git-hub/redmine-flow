"""Pack a staged VSIX directory into a standard .vsix archive."""
import sys
import zipfile
from pathlib import Path


def main() -> None:
    root = Path(sys.argv[1]).resolve()
    out_zip = Path(sys.argv[2]).resolve()
    with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:
        for p in sorted(root.rglob("*")):
            if p.is_file():
                zf.write(p, p.relative_to(root).as_posix())


if __name__ == "__main__":
    main()
