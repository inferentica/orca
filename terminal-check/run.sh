set -eu
test "$(id -g)" = "$EXPECTED_GID"
export HOME="$(mktemp -d /private/tmp/session.XXXXXXXX)"
export USERPROFILE="$HOME" APPDATA="$HOME" GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
node "$RUNNER_TEMP/check/drive.mjs" > "$RUNNER_TEMP/results/run.log" 2>&1
