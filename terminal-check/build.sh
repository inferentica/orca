set -euo pipefail
d=$RUNNER_TEMP/check
out=$RUNNER_TEMP/results
cd "$RUNNER_TEMP"
curl -fsSL --retry 2 -o package.zip https://github.com/stablyai/orca-hourly/releases/download/v1.4.328-hourly.202612300801/Orca-1.4.328-hourly.202612300801-arm64-mac.zip
echo 'fc9b5197845cbe700520a87d4e4db4a79376eb67031d4ec866e53128f486793c  package.zip' | shasum -a 256 -c -
unzip -jo package.zip '*/Resources/bin/orca-terminal-host'
chmod +x orca-terminal-host
shasum -a 256 package.zip orca-terminal-host > "$out/checksums"
cd "$GITHUB_WORKSPACE"
git fetch --quiet --depth=1 https://github.com/stablyai/orca.git refs/tags/v1.4.327
git checkout -q --detach "$1"
names="base head"
for name in $names; do
  if [ "$name" = head ]; then git checkout -q --detach "$2"; fi
  git rev-parse HEAD >> "$out/checksums"
  if ! VITE_EXPOSE_STORE=true pnpm run build:electron-vite --mode e2e > "$RUNNER_TEMP/build.log" 2>&1; then
    tail -30 "$RUNNER_TEMP/build.log" | sed -E 's|/Users/[^/]+|<home>|g'
    exit 1
  fi
  if [ "$name" = head ]; then pnpm run build:cli > "$RUNNER_TEMP/cli.log" 2>&1 || echo "CLI unavailable"; fi
  mv out "$RUNNER_TEMP/$name"
done
dest=native/orca-terminal-host/.build/darwin-arm64
mkdir -p "$dest"
cp "$RUNNER_TEMP/orca-terminal-host" "$dest/"
cmp "$RUNNER_TEMP/orca-terminal-host" "$dest/orca-terminal-host"
