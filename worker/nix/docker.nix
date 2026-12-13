# enable nested docker inside opt-in project workers paired with the sandbox-docker incus profile.
{ ... }:
{
  virtualisation.docker.enable = true;

  users.users.worker.extraGroups = [ "docker" ];
}
