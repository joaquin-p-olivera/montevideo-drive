#!/usr/bin/env bash
# GitHub-hosted Ubuntu runner. Never log the signed storage redirect.
set -euo pipefail
[[ "$INDEX_ARTIFACT_ID" =~ ^[1-9][0-9]*$ ]]
[[ "$GITHUB_REPOSITORY" == joaquin-p-olivera/montevideo-drive ]]
base="https://api.github.com/repos/$GITHUB_REPOSITORY/actions/artifacts/$INDEX_ARTIFACT_ID"
umask 077
dir="$RUNNER_TEMP/municipal-input"
mkdir "$dir"
# curl drops Authorization across hosts. Forbid non-HTTPS and multiple redirects.
get() {
  curl -q --silent --fail --proto '=https' --proto-redir '=https' --max-time 90 \
    --header "Authorization: Bearer $GH_TOKEN" --header "Accept: application/vnd.github+json" \
    --header "X-GitHub-Api-Version: 2022-11-28" --write-out '%{http_code}' "$@"
}
[[ "$(get --max-filesize 65536 --output "$dir/meta.json" "$base")" == 200 ]]
python -I - "$dir/meta.json" <<'PY'
import json, os, re, sys
with open(sys.argv[1]) as f:
    meta = json.load(f)
pin = os.environ["INDEX_ARCHIVE_SHA256"].removeprefix("sha256:")
if not (re.fullmatch("[a-f0-9]{64}", pin) and meta.get("digest") == "sha256:" + pin
        and meta["id"] == int(os.environ["INDEX_ARTIFACT_ID"]) and meta["expired"] is False
        and 0 < meta["size_in_bytes"] <= 12582912):
    raise SystemExit("Unexpected artifact metadata")
PY
[[ "$(get --location --max-redirs 1 --max-filesize 12582912 --output "$dir/index.zip" "$base/zip")" == 200 ]]
