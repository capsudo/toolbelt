{
  description = "Shared Pi configuration and rules with cloud and local setups";

  outputs = _: {
    pi = import ./pi/module.nix;
    t3-pi-ai-memory = import ./t3-pi-ai-memory/module.nix;
    t3 = import ./t3/module.nix;
    ruler = ./ruler/module.nix;
    rules = ./rules/module.nix;
    skills = ./skills/module.nix;
    git = ./git/module.nix;
    instructions = ./instructions/module.nix;
  };
}
