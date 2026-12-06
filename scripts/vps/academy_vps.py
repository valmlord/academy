#!/usr/bin/env python3
"""Host tool for the VPS stack (docs/adr/0014-vps-deployment.md, docs/deploy-vps.md).

  python3 -I academy_vps.py [--config <path>] check-config | backup [--timer] | restore <file> [--yes]
"""
import os
import sys

if sys.version_info < (3, 12):
    sys.exit("academy-vps: refused: Python 3.12 or later is required")

# -I leaves the script's own directory off sys.path, and the package lives beside this file.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from academyvps import cli

sys.exit(cli.main(sys.argv[1:], os.environ, sys.stdin, sys.stdout, sys.stderr))
