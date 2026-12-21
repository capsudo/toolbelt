# at boot the workstation may be offline, so check the local T3 endpoint and its HTTPS serve config separately
set -euo pipefail

for attempt in {1..20}; do
  if dns=$(tailscale status --json | jq -er '
      select(.BackendState == "Running")
      | .Self | select(.Tags | sort == ["tag:ai-memory-client", "tag:worker"])
      | .DNSName | rtrimstr(".") | select(length > 0)
    ') &&
    tailscale serve status --json | jq -e --arg host "$dns:443" '
      .TCP["443"].HTTPS == true and .Web[$host].Handlers["/"].Proxy == "http://127.0.0.1:3773"
    ' >/dev/null &&
    curl --silent --fail --max-time 5 http://127.0.0.1:3773/.well-known/t3/environment >/dev/null; then
    exit 0
  fi
  sleep 3
done

printf 'check tailscale tags, HTTPS serve and T3; rerun update-workers from the workstation\n' >&2
exit 1
