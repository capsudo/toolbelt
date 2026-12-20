{
  description = "pi setup for workers/workstation";

  outputs = _: {
    agy = import ./agy/module.nix;
    codex = import ./codex/module.nix;
    pi = import ./pi/module.nix;
    t3 = import ./t3/module.nix;
    ruler = ./ruler/module.nix;
    rules = ./rules/module.nix;
    skills = ./skills/module.nix;
    git = ./git/module.nix;
    instructions = ./instructions/module.nix;
  };
}
