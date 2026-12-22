#!/usr/bin/env bash
# Source files stay short enough to read in one go. Generated files are left out.
set -euo pipefail
long=$(find "$@" -type f \( -name '*.py' -o -name '*.ts' -o -name '*.tsx' \) ! -name 'schema.d.ts' ! -path '*/migrations/*' \
  -exec awk 'END { if (NR > 400) print FILENAME ": " NR " lines" }' {} \;)
[ -z "$long" ] || { echo "Split these files (limit 400 lines):"; echo "$long"; exit 1; }
