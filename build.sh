#!/bin/sh
# Package the extension as an .xpi (a zip of this folder's extension files).
set -e
cd "$(dirname "$0")"
version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' manifest.json)
out="dist/timezone-per-site-$version.xpi"
mkdir -p dist
rm -f "$out"
zip -qr -X "$out" manifest.json background.js content shared popup options icons
echo "$out"
