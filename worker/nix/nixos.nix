# system-level nixos configuration for unprivileged project worker containers.
{ lib, pkgs, ... }:
let
  codesync = pkgs.writeShellScriptBin "worker-codesync" ''
    export PATH=${lib.makeBinPath [ pkgs.coreutils pkgs.git pkgs.rclone pkgs.util-linux ]}
    ${builtins.readFile ./worker-codesync.sh}
  '';
in
{
  system.stateVersion = "26.05";

  # enable flakes and weekly store cleanup to stay within the container disk quota.
  nix = {
    settings = {
      experimental-features = [ "nix-command" "flakes" ];
      auto-optimise-store = true;
      extra-substituters = [ "https://cache.numtide.com" ];
      extra-trusted-public-keys = [ "niks3.numtide.com-1:DTx8wZduET09hRmMtKdQDxNNthLQETkc/yaX7M4qK0g=" ];
    };
    # register worker-config so workers can rebuild without hardcoding toolbelt repo URL
    registry.worker-config.to = {
      type = "github";
      owner = "capsudo";
      repo = "toolbelt";
      ref = "master";
      dir = "worker/nix";
    };

    gc = {
      automatic = true;
      dates = "weekly";
      options = "--delete-older-than 14d";
    };
  };

  # use DHCP on incusbr0 and allow inbound SSH and HTTPS only over tailscale0.
  networking = {
    # leave hostName empty so the container inherits its Incus name (<project>-worker) instead of defaulting to "nixos".
    hostName = "";
    useDHCP = lib.mkDefault true;
    firewall = {
      enable = true;
      allowedTCPPorts = [ ];
      interfaces.tailscale0.allowedTCPPorts = [ 22 443 ];
    };
  };

  # run tailscaled inside the container without routing or exit-node features.
  # Note: enrollment uses a scoped tag:worker auth key at provisioning time, never in the image.
  services.tailscale = {
    enable = true;
    useRoutingFeatures = "none";
  };

  # require public-key SSH for the non-root worker account.
  services.openssh = {
    enable = true;

    # ignore any RSA or Ed25519 host key left from an earlier configuration
    hostKeys = [
      {
        type = "mldsa44-ed25519";
        path = "/etc/ssh/ssh_host_mldsa44_ed25519_key";
      }
    ];

    settings = {
      HostKeyAlgorithms = "ssh-mldsa44-ed25519";
      PasswordAuthentication = false;
      KbdInteractiveAuthentication = false;
      PermitRootLogin = "no";
      X11Forwarding = false;
    };
  };

  # create the unprivileged worker user with lingering enabled so user systemd units stay active without a login session.
  users.users.worker = {
    isNormalUser = true;
    uid = 1000;
    home = "/home/worker";
    shell = pkgs.bashInteractive;
    extraGroups = [ "wheel" ];
    linger = true;
  };

  security.sudo.wheelNeedsPassword = false;

  # allow dynamically-linked binaries such as VS Code Remote-SSH server and extensions to run on NixOS.
  programs.nix-ld.enable = true;

  # create the private T3, SSH, and pending-update marker directories; /<project> and /<project>.worktrees are created during provisioning.
  systemd.tmpfiles.rules = [
    "d /home/worker/.t3 0700 worker users -"
    "d /home/worker/.ssh 0700 worker users -"
    "d /var/lib/toolbelt 0755 root root -"
  ];

  # skip the bind mounts during template builds because the data volume is not attached
  systemd.services.worker-data =
    let
      consumers = [ "user@1000.service" "worker-codesync.service" "sshd.service" "toolbelt-pending-update.service" ];
    in
    {
      description = "Mount the worker checkout and worktrees";
      unitConfig.ConditionPathIsMountPoint = "/home";
      requiredBy = consumers;
      before = consumers;
      path = [ pkgs.coreutils pkgs.util-linux ];
      serviceConfig = {
        Type = "oneshot";
        RemainAfterExit = true;
      };
      script = builtins.readFile ./worker-data.sh;
    };

  # apply a deferred worker update on boot when update-workers.sh flagged this container while it was stopped
  systemd.services.toolbelt-pending-update = {
    description = "Apply pending toolbelt worker update";
    after = [ "network-online.target" ];
    wants = [ "network-online.target" ];
    wantedBy = [ "multi-user.target" ];
    unitConfig.ConditionPathExists = "/var/lib/toolbelt/pending-update";
    serviceConfig.Type = "oneshot";
    script = ''
      set -euo pipefail
      export PATH=/run/wrappers/bin:/run/current-system/sw/bin:$PATH

      marker=/var/lib/toolbelt/pending-update
      flake_ref="$(head -n 1 "$marker" | tr -d '[:space:]')"
      if [[ ! "$flake_ref" =~ ^(worker-config|github:[A-Za-z0-9._-]+/[A-Za-z0-9._-]+/[A-Za-z0-9._/-]+\?dir=worker/nix)#(worker|worker-docker)$ || "$flake_ref" == *".."* ]]; then
        printf 'invalid pending-update flake ref: %s\n' "$flake_ref" >&2
        exit 1
      fi

      nixos-rebuild switch \
        --flake "$flake_ref" \
        --refresh \
        --accept-flake-config \
        --option max-jobs 1 \
        --option cores 1

      ${pkgs.bash}/bin/bash ${./worker-boot-check.sh}

      # remove the marker only after nixos-rebuild succeeds so failed boot updates retry on the next start
      rm -f "$marker"
    '';
  };

  # start only after verification and stop on failure rather than forcing another merge
  systemd.services.worker-codesync = {
    description = "Two-way project sync with pCloud";
    after = [ "network-online.target" ];
    wants = [ "network-online.target" ];
    wantedBy = [ "multi-user.target" ];
    unitConfig.ConditionPathExists = "/home/worker/.local/state/worker-codesync/verified";
    serviceConfig = {
      User = "worker";
      ExecStart = "${codesync}/bin/worker-codesync run";
      Restart = "on-success";
      RestartSec = 60;
    };
  };

  environment.systemPackages = with pkgs; [
    codesync
    curl
    gh
    git
    jq
    nodejs_24
    openssh
    python3
    ripgrep
    tmux
  ];
}
