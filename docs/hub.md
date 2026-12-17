# Hub setup

## Scope

This doc covers one-time hub/tailscale prerequisites and template image builds.

[worker.md](worker.md) covers worker overview and worker updates.
[create-worker skill](../skills/create-worker/SKILL.md) covers routine project worker creation, startup, and repair.

> Do not commit, push, modify live hub containers, or rotate tailscale keys without explicit approval. Never store tailscale auth keys, OAuth secrets, or project credentials inside incus profile files, nix flakes, or published template images.

## Prerequisites on the hub

Confirm that the hub has:
- `incus-base` initialized with storage pool `default` (`btrfs`) and NAT bridge `incusbr0`.
- An admin account in group `incus-admin` reachable over SSH (`ssh <hub-host>`).
- Host firewall rules allowing DHCP and DNS from `incusbr0` and outbound NAT only (blocking `incusbr0` from host SSH, `tailscale0`, and sibling containers).
- Swap enabled if `nixos-rebuild switch` exceeds available RAM during template builds.

## Tailscale ACLs and scoped enrollment

[tailscale-policy.example.json](../worker/config/tailscale-policy.example.json) is not applied automatically by any script in `toolbelt`; apply it to the tailnet policy before enrolling project workers:

1. Enable MagicDNS and HTTPS certificates in the tailscale admin console so `tailscale serve` issues TLS certificates for each worker hostname.
2. Apply the ACL policy (substituting existing workstation and hub tag names if they already exist on the tailnet):
   - **Admin console:** open Tailscale Admin Console -> Access controls, merge `tagOwners` and `grants` from [tailscale-policy.example.json](../worker/config/tailscale-policy.example.json) into the existing policy, verify no broader grant allows `tag:worker` to initiate outbound tailnet connections, and save.
   - **Tailscale API:** fetch the current policy with `GET /api/v2/tailnet/<tailnet>/acl`, merge `tagOwners` and `grants` while keeping existing rules, and submit with `POST /api/v2/tailnet/<tailnet>/acl`.
3. Create a non-expiring Tailscale OAuth client and save its secret outside git at `~/.config/toolbelt/worker-tailscale-authkey` (mode `0600`):
   - In Tailscale Admin Console -> Settings -> OAuth clients, "+ Credential" > Keys > `Auth Keys` > check "Write" then select tag `tag:worker` then "Generate credential".
   - Save `<client-secret>?ephemeral=false&preauthorized=true` to `~/.config/toolbelt/worker-tailscale-authkey` (`tailscale up --authkey` accepts it directly with `--advertise-tags=tag:worker` and keeps worker nodes persistent and auto-approved).

> [!NOTE]
> Auth keys are passed over SSH stdin to a temporary mode-0600 file inside the container and removed on exit. Never place auth keys in `cloud-init` user-data or incus profile config.

## Build the template image

Build or refresh the local nixos incus template image on the hub once before creating project workers (and again whenever [worker/nix/](../worker/nix/) or `toolbelt` config changes):

```sh
worker/build-template.sh --host <hub-host>
```

Set `HUB_HOST` to omit `--host`, and pass `--ssh-config <path>` (or set `SSH_CONFIG`) if the hub SSH alias is defined outside `~/.ssh/config`.

Pass `--docker` to also publish `toolbelt-worker-docker` (pairs with [worker-docker.json](../worker/profiles/worker-docker.json) for [nested unprivileged docker](worker.md#configuration-files)).

## Install worker update script

Install [update-workers.sh](../worker/update-workers.sh) on the hub once so worker updates can be triggered over SSH without a local `toolbelt` checkout:

```sh
ssh <hub-host> 'install -d -m 755 ~/.local/bin && cat > ~/.local/bin/update-workers.sh && chmod 755 ~/.local/bin/update-workers.sh' < worker/update-workers.sh
```

A newer version of `update-workers.sh` is downloaded automatically from github on each run (pass `--skip-self-update` to skip).

## Provision a project worker

Use the [create-worker skill](../skills/create-worker/SKILL.md) (`worker/provision-worker.sh`) from a workstation to create, start, or repair a `<project>-worker` container.

## Tailscale certificate cache

During provisioning, `/var/lib/tailscale/certs/` (the Let's Encrypt TLS certificate, private key, and ACME account key<sup>[1]</sup>) is cached on the hub under `~/.local/share/toolbelt/tailscale-certs/<project>-worker` (mode `0700` directory, `0600` files).<br/>
This allows to reuse the Let's Encrypt certificates when a container is deleted and later recreated with the same name<sup>[2]</sup> because Let's Encrypt limits to 5 certificates per week (on free plan).

> Pass `--no-cert-cache` to bypass caching, and delete `~/.local/share/toolbelt/tailscale-certs/<project>-worker` on the hub when permanently retiring a worker.

[1] Key used by `tailscaled` to authenticate certificate requests to Let's Encrypt under the [ACME protocol (RFC 8555)](https://datatracker.ietf.org/doc/html/rfc8555).<br/>
[2] Files in `/var/lib/tailscale/certs/` are restored before tailscale enrollment.