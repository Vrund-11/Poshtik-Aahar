#!/bin/sh
set -eu
mkdir -p /tmp/foodmart-ci
cp /src/package.json /src/package-lock.json /tmp/foodmart-ci/
for manifest in /src/apps/*/package.json /src/backend/package.json /src/packages/*/package.json /src/prisma/package.json; do
  target="/tmp/foodmart-ci/${manifest#/src/}"
  mkdir -p "$(dirname "$target")"
  cp "$manifest" "$target"
done
cd /tmp/foodmart-ci
npm ci --ignore-scripts --no-audit
node -e "require.resolve('@esbuild/linux-x64/package.json'); require.resolve('@next/swc-linux-x64-gnu/package.json');"
echo LINUX_NPM_CI_OK
