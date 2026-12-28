#!/bin/sh
set -eu
# Debian ARM64 / Python 3.13 only. Run in a separate clean staging directory.
test "$(uname -m)" = aarch64
test -x /usr/bin/python3.13
test -f Dockerfile.lan
test ! -e runtime.tar
python3 -I -B -c 'import sqlite3,http.server'
work=$(mktemp -d)
mkdir -p "$work/app/data"
ldd /usr/bin/python3.13 /usr/lib/python3.13/lib-dynload/*.so | awk '$2=="=>" && $3 ~ /^\//{print $3} $1 ~ /^\// && $1 !~ /:$/ {print $1}' | sort -u > "$work/libs"
tar --exclude='__pycache__' --exclude='*.pyc' -chf runtime.tar /usr/bin/python3.13 /usr/lib/python3.13 /etc/ssl/certs/ca-certificates.crt -T "$work/libs"
tar --owner=10001 --group=10001 -rf runtime.tar -C "$work" app
rm "$work/libs"
rmdir "$work/app/data" "$work/app" "$work"
