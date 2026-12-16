# system-level nixos configuration for unprivileged project worker containers.
{ lib, pkgs, ... }:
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
    settings = {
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

  # create the private T3 and SSH state directories; /<project> and /<project>.worktrees are created during provisioning.
  systemd.tmpfiles.rules = [
    "d /home/worker/.t3 0700 worker users -"
    "d /home/worker/.ssh 0700 worker users -"
  ];

  environment.systemPackages = with pkgs; [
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
