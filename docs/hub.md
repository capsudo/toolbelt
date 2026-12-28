# Hub setup

## Scope

This doc covers one-time hub/tailscale prerequisites and template image builds.

[worker.md](worker.md) covers worker overview and worker updates.
[create-worker skill](../skills/create-worker.md) covers routine project worker creation, startup, and repair.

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
   - **Admin console:** in [Access controls](https://login.tailscale.com/admin/acls), merge `tagOwners` and `grants` from the example into the existing policy. Check grants and ACLs for `tag:worker` and `tag:ai-memory-client`, including wildcard rules. Limit outbound tailnet access to `tag:ai-memory-server` on TCP 49374.
   - **Tailscale API:** fetch the current policy with `GET /api/v2/tailnet/<tailnet>/acl`, merge `tagOwners` and `grants` while keeping existing rules, and submit with `POST /api/v2/tailnet/<tailnet>/acl`.
3. In [OAuth clients](https://login.tailscale.com/admin/settings/oauth), configure **two shared clients for all workers**. Reuse the existing enrollment client. Select exactly `tag:worker` and `tag:ai-memory-client` for each client.

## ai-memory credentials

Each worker gets a separate client token (API) for the ai-memory account `cap`.<br/>
[worker-memory.py](../worker/worker-memory.py) is a script that runs on hub and reads server URL and admin token from `~/.config/toolbelt/ai-memory.json` to create and revoke these tokens.

> The admin token stays on the hub. Only the worker client token is copied into the container.

1. Confirm python 3 is installed on the hub and `cap` exists on the ai-memory server.
2. Allow `tag:hub` and `tag:ai-memory-client` to reach `tag:ai-memory-server` on TCP 49374 per the [tailscale policy](../worker/config/tailscale-policy.example.json).
3. In [Machines](https://login.tailscale.com/admin/machines), confirm the ai-memory server (`worker`) has `tag:ai-memory-server`. Use its full MagicDNS name without the trailing dot as `<DNSName>`.
4. As the hub SSH user, create `~/.config/toolbelt/ai-memory.json` (mode `0600`). Set `serverUrl` to `http://<DNSName>:49374` and `rootToken` to the ai-memory admin token.


## Workstation Setup

### Requirements

- bash, python 3.9+, curl, jq and tar.
- OpenSSH 10.6+ for the ML-DSA-44 + Ed25519 worker host key<sup>[1]</sup>.
- Tailscale<sup>[2]</sup>
- github CLI<sup>[3]</sup>
- rclone<sup>[4]</sup>

[1] Only `ssh-mldsa44-ed25519` is accepted for the worker host key. OpenSSH 10.6+ is needed for validation in step 9.b of [create-worker](../skills/create-worker.md) and for SSH access.<br/>
[2] connected to the tailnet with `tag:workstation`.<br/>
[3] so worker can clone, pull and push to its repository over SSH (without copying personal github credentials to it).<br/>
[4] cf. [pCloud credentials](#pcloud-credentials).

### Tailscale credentials

Save both files from step 3. of [Tailscale setup](#tailscale-acls-and-scoped-enrollment) under `~/.config/toolbelt/` on the workstation with mode `0600`.

> Never paste secrets into chat or put them in incus profiles, templates or flakes.

| Client | [Write scope](https://tailscale.com/docs/reference/trust-credentials#scopes) | File and contents |
| --- | --- | --- |
| Enrollment | Auth Keys (`auth_keys`) | `worker-tailscale-authkey` — `<client-secret>?ephemeral=false&preauthorized=true` |
| Management | Devices Core (`devices:core`) | `worker-tailscale-management.json` — `{"clientId":"<client-id>","clientSecret":"<client-secret>"}`<sup>[1]</sup> |

> Only the enrollment credential is sent over SSH stdin. It is saved temporarily in `/run/tailscale-authkey` inside the worker and removed after `tailscale up` exits.<br/>
The management credential is not, it's kept on the workstation because it's used for device removal during [delete worker](../skills/delete-worker.md).

[1] "Copy the management client secret exactly as shown in tailscale, without appending `?ephemeral=false&preauthorized=true`."

### pCloud credentials

On worker `/<project>/codesync/` is synced with `pcloud:codesync/<project>` using a `rclone` config file `worker-pcloud.conf`.
This file is copied from workstation (`~/.config/toolbelt/worker-pcloud.conf`) on worker creation (cf. skill create-worker).

To create it on a workstation:

1. run `rclone config --config ~/.config/toolbelt/worker-pcloud.conf`<sup>[1]</sup> and select **New remote**.
2. Enter `pcloud` as the remote name, select **pCloud** as the storage provider, and keep the default root folder.
3. Authorize access in the browser, save the remote, and quit `rclone`.
4. Restrict file permissions: `chmod 600 ~/.config/toolbelt/worker-pcloud.conf`.

[1] `rclone` is only needed once on the workstation to generate this file. use `nix run nixpkgs#rclone -- config --config ~/.config/toolbelt/worker-pcloud.conf` on nix to avoid installing it.

### Home Manager module

Import and enable [`toolbelt.hub`](../hub/module.nix) in HM configuration to:
- set HUB_HOST env var to "hub"
- set alias from "hub" (or `sshAlias`) to module option `host`

```nix
imports = [ inputs.toolbelt.hub ];
programs.toolbelt-hub = {
  enable = true;
  # optional; defaults to "hub"
  sshAlias = "hub";
  # optional; when set, mapped to programs.ssh.settings.<sshAlias>.HostName
  host = "hub.tailnet.ts.net";
};
```

> when HUB_HOST is set, skills like create-worker can be used without `--host`.

## Build the template image

Build or refresh the local nixos incus template image on the hub once before creating project workers (and again whenever [worker/nix/](../worker/nix/) or `toolbelt` config changes):

```sh
worker/build-template.sh --host <hub-host>
```

Set `HUB_HOST` to omit `--host`, and pass `--ssh-config <path>` (or set `SSH_CONFIG`) if the hub SSH alias is defined outside `~/.ssh/config`.

Pass `--docker` to also publish `worker-template-docker` (pairs with [worker-docker.json](../worker/profiles/worker-docker.json) for [nested unprivileged docker](worker.md#configuration-files)).

## Install worker update script

Install [update-workers.sh](../worker/update-workers.sh) on the hub once to run updates over SSH without a local copy of `toolbelt`:

```sh
ssh <hub-host> 'install -d -m 755 ~/.local/bin && cat > ~/.local/bin/update-workers.sh && chmod 755 ~/.local/bin/update-workers.sh' < worker/update-workers.sh
```

A newer version of `update-workers.sh` is downloaded automatically from github on each run (pass `--skip-self-update` to skip).

## Provision a project worker

Use the [create-worker skill](../skills/create-worker.md) (`worker/provision-worker.sh`) from a workstation to create, start, or repair a `<project>-worker` container.

## Tailscale certificate cache

During provisioning, `/var/lib/tailscale/certs/` (the Let's Encrypt TLS certificate, private key, and ACME account key<sup>[1]</sup>) is cached on the hub under `~/.local/share/toolbelt/tailscale-certs/<project>-worker` (mode `0700` directory, `0600` files).<br/>
This allows to reuse the Let's Encrypt certificates when a container is deleted and later recreated with the same name<sup>[2]</sup> because Let's Encrypt limits to 5 certificates per week (on free plan).

> Pass `--no-cert-cache` to bypass caching. On permanent deletion with [delete-worker](../skills/delete-worker.md), the cached directory is removed after the container.

[1] Key used by `tailscaled` to authenticate certificate requests to Let's Encrypt under the [ACME protocol (RFC 8555)](https://datatracker.ietf.org/doc/html/rfc8555).<br/>
[2] Files in `/var/lib/tailscale/certs/` are restored before tailscale enrollment.