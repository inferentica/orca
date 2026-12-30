#!/bin/bash
# Stand-in for opencode, opencode2, devin and muse: logs its start, reports one conversation, then echoes.
name=$(basename "$0")
RIG_RUN=$(cd "$(dirname "$0")/.." && pwd -P)
echo "$name pane=${ORCA_PANE_KEY:+yes} acct=${XDG_DATA_HOME:+yes}" >> "$RIG_RUN/calls"
if [ "$1" = "--version" ]; then echo "1.0.0"; exit 0; fi
case "$name" in opencode*) sid=ses_ca7888ffce2361de710c60f2bc ;; *) sid=f09f1ce1-826e-4aed-8f01-1efd6ca911b5 ;; esac
case "$XDG_DATA_HOME" in */aaaaaaaa-*) acct=A ;; */bbbbbbbb-*) acct=B ;; *) acct=system ;; esac
[ -n "$ORCA_PANE_KEY" ] || exit 0
store=${XDG_DATA_HOME:-$HOME/.local/share}
mkdir -p "$store"
prior=none
if test -f "$store/$name-$sid"; then prior=$(cat "$store/$name-$sid"); fi
printf "%s" "$ORCA_TERMINAL_HANDLE" > "$RIG_RUN/$name.handle"
echo "{\"prior\":\"$prior\",\"t\":$(date +%s),\"agent\":\"$name\",\"pane\":\"$ORCA_PANE_KEY\",\"account\":\"$acct\",\"leak\":\"${ORCA_DATA_ACCOUNT_ID:-}\",\"argc\":$#,\"pid\":$$}" >> "$RIG_RUN/starts.jsonl"
echo "$name stand-in, account $acct"
echo "args: $*"
[ -f "$store/$name-$sid" ] && echo "conversation found: $(cat "$store/$name-$sid")" || echo "new conversation"
echo blue > "$store/$name-$sid"
post() { printf '{"paneKey":"%s","launchToken":"%s","tabId":"%s","worktreeId":"%s","env":"%s","version":"%s","payload":%s}' "$ORCA_PANE_KEY" "$ORCA_AGENT_LAUNCH_TOKEN" "$ORCA_TAB_ID" "$ORCA_WORKTREE_ID" "$ORCA_AGENT_HOOK_ENV" "$ORCA_AGENT_HOOK_VERSION" "$1" |
  curl -s --max-time 3 -o /dev/null -w "%{http_code} $name\n" -X POST -H 'Content-Type: application/json' -H "X-Orca-Agent-Hook-Token: $ORCA_AGENT_HOOK_TOKEN" --data-binary @- "http://127.0.0.1:$ORCA_AGENT_HOOK_PORT/hook/$name" >> "$RIG_RUN/hooks.log"; }
case "$name" in
  opencode*) post "{\"hook_event_name\":\"SessionBusy\",\"sessionID\":\"$sid\"}"; post "{\"hook_event_name\":\"SessionIdle\",\"sessionID\":\"$sid\"}" ;;
  *) post "{\"hook_event_name\":\"UserPromptSubmit\",\"session_id\":\"$sid\",\"prompt\":\"remember blue\"}"; post "{\"hook_event_name\":\"Stop\",\"session_id\":\"$sid\"}" ;;
esac
while read -r x; do echo "pong $x"; done
