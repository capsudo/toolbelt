# Agent instructions

## Scope

Keep [docs/worker.md](../docs/worker.md) focused on human usage and stack overview. Keep agent setup constraints, tailscale enrollment rules, and test commands here.

Do not commit, push, modify live hub containers, or rotate tailscale keys without explicit approval. Never store tailscale auth keys, OAuth secrets, or project credentials inside incus profile files, nix flakes, or published template images.

## Prerequisites on the hub

Confirm that the hub has:
- `incus-base` initialized with storage pool `default` (`btrfs`) and NAT bridge `incusbr0`.
- An admin account in group `incus-admin` reachable over SSH (`ssh <hub-host>`).
- Host firewall rules allowing DHCP and DNS from `incusbr0` and outbound NAT only (blocking `incusbr0` from host SSH, `tailscale0`, and sibling containers).
- Swap enabled if `nixos-rebuild switch` exceeds available RAM during template builds.

## Tailscale ACLs and scoped enrollment

[tailscale-policy.example.json](config/tailscale-policy.example.json) is not applied automatically by any script in `toolbelt`; apply it to the tailnet policy before enrolling project workers:

1. Enable MagicDNS and HTTPS certificates in the tailscale admin console so `tailscale serve` issues TLS certificates for each worker hostname.
2. Apply the ACL policy (substituting your existing workstation and hub tag names if they already exist on the tailnet):
   - **Admin console:** open Tailscale Admin Console -> Access controls, merge `tagOwners` and `grants` from [tailscale-policy.example.json](config/tailscale-policy.example.json) into the existing policy, verify no broader grant allows `tag:worker` to initiate outbound tailnet connections, and save.
   - **Tailscale API:** fetch the current policy with `GET /api/v2/tailnet/<tailnet>/acl`, merge `tagOwners` and `grants` while keeping existing rules, and submit with `POST /api/v2/tailnet/<tailnet>/acl`.
3. Save a scoped `tag:worker` enrollment credential at `~/.config/toolbelt/worker-tailscale-authkey` (mode `0600`, outside git):
   - **Reusable auth key (simplest):** in Tailscale Admin Console -> Settings -> Keys, generate a **reusable**, **pre-authorized**, non-ephemeral key tagged `tag:worker` and save it to `~/.config/toolbelt/worker-tailscale-authkey` (expires after at most 90 days).
   - **OAuth client secret (no expiry):** in Tailscale Admin Console -> Settings -> OAuth clients, create a client with `Auth Keys: Write` scoped to `tag:worker`, and save `<client-secret>?ephemeral=false&preauthorized=true` to `~/.config/toolbelt/worker-tailscale-authkey` (`tailscale up --authkey` accepts it directly with `--advertise-tags=tag:worker`).

> [!NOTE]
> Auth keys are passed over SSH stdin to a temporary mode-0600 file inside the container and removed on exit. Never place auth keys in `cloud-init` user-data or incus profile config.

## Build the template image

Build or refresh the local nixos incus template image on the hub once before creating project workers (and again whenever [worker/nix/](nix/) or `toolbelt` config changes):

```sh
worker/build-template.sh --host <hub-host>
```

Pass `--docker` to also publish `toolbelt-worker-docker` (pairs with [worker-docker.json](profiles/worker-docker.json) for nested unprivileged docker).

## Provision a project worker

Create or reuse a persistent `<project>-worker` container from the workstation:

```sh
worker/provision-worker.sh <project> \
  --host <hub-host> \
  --open
```

Optional flags:
- `--docker`: attach `worker-docker` profile and launch from `toolbelt-worker-docker`.
- `--cpu <n>`, `--memory <limit>`, `--disk <size>`: override base [worker.json](profiles/worker.json) quotas.
- `--ssh-key <path>`: authorize a specific public key for `worker` (defaults to `~/.ssh/id_ed25519.pub`, `~/.ssh/id_rsa.pub`, or `ssh-add -L`).
- `--tailscale-authkey-file <path>`: override the default `~/.config/toolbelt/worker-tailscale-authkey` path (or set `TAILSCALE_AUTHKEY`).

Set `HUB_HOST` to omit `--host` on repeated calls, and pass `--ssh-config <path>` (or set `SSH_CONFIG`) if the hub SSH alias is defined outside `~/.ssh/config`. After pairing `T3` over HTTPS, connect with `ssh worker@<project>-worker` to clone the project repository into `~/workspace` and add project-scoped credentials.

## T3 settings and updates

- [worker/nix/apply-t3-settings.mjs](nix/apply-t3-settings.mjs) runs in `t3-server.service` `ExecStartPre` (declared in [worker/nix/hm.nix](nix/hm.nix)) to merge `~/.config/toolbelt/t3-settings.json` into `~/.t3/userdata/settings.json` atomically without overwriting unmanaged saved settings.
- To update new containers, re-run `worker/build-template.sh --host <hub-host>`.
- To update an existing `<project>-worker` in place, copy [worker/nix/](nix/) into `/etc/nixos/toolbelt-worker` and run `sudo nixos-rebuild switch --flake /etc/nixos/toolbelt-worker#worker` (or `#worker-docker`).

## Tests

Run local unit tests without connecting to the hub:

```sh
node --test worker/tests/*.test.mjs skills/tests/*.test.mjs pi/tests/*.test.mjs ai-memory/tests/*.test.mjs
```
