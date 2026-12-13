#!/usr/bin/env bash
# Trellis: local Synapse for the browser check (seed.mjs, check.mjs).
# SPDX-License-Identifier: AGPL-3.0-only
#
# Run with `devbox run synapse`. The first run installs matrix-synapse into
# trellis-e2e/.venv-synapse and creates the server in trellis-e2e/.synapse (both ignored by
# git); later runs only start it. Users alice, bob, carol (password pass1234) on
# http://127.0.0.1:8008. Start afresh: stop it and delete trellis-e2e/.synapse.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
VENV="${SYNAPSE_VENV:-$HERE/.venv-synapse}"
DIR="${SYNAPSE_DIR:-$HERE/.synapse}"
if [ ! -x "$VENV/bin/register_new_matrix_user" ]; then
  python3 -m venv "$VENV"
  "$VENV/bin/pip" install --quiet matrix-synapse
fi
export PATH="$VENV/bin:$PATH"
mkdir -p "$DIR" && cd "$DIR"
if [ ! -f homeserver.yaml ]; then
  python3 -m synapse.app.homeserver --server-name localhost --config-path homeserver.yaml --generate-config --report-stats=no >/dev/null
  python3 - <<'PY'
import re
s=open('homeserver.yaml').read()
s=re.sub(r'  - bind_addresses:\n(    - .*\n)+','  - bind_addresses: ["127.0.0.1"]\n',s) if '    - ::1' in s else s
s=s.replace("trusted_key_servers:\n  - server_name: \"matrix.org\"","trusted_key_servers: []")
s+="""enable_registration_without_verification: true
rc_message: {per_second: 1000, burst_count: 1000}
rc_login: {address: {per_second: 1000, burst_count: 1000}, account: {per_second: 1000, burst_count: 1000}, failed_attempts: {per_second: 1000, burst_count: 1000}}
rc_registration: {per_second: 1000, burst_count: 1000}
rc_joins: {local: {per_second: 1000, burst_count: 1000}}
rc_key_requests: {per_second: 1000, burst_count: 1000}
rc_invites: {per_room: {per_second: 1000, burst_count: 1000}, per_user: {per_second: 1000, burst_count: 1000}}
"""
open('homeserver.yaml','w').write(s)
PY
fi
# seed.mjs creates five rooms per run; also added to servers created before this line
grep -q '^rc_room_creation:' homeserver.yaml ||
  echo 'rc_room_creation: {per_second: 1000, burst_count: 1000}' >>homeserver.yaml
python3 -m synapse.app.homeserver -c homeserver.yaml -D
sleep 6
for u in alice bob carol; do register_new_matrix_user -c homeserver.yaml -u $u -p pass1234 --no-admin http://127.0.0.1:8008 2>/dev/null || true; done
echo "Synapse running on http://127.0.0.1:8008 (data in $DIR). Stop: kill \$(cat $DIR/homeserver.pid)"
