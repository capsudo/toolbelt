{
  description = "Shared Pi configuration and rules with cloud and local setups";

  outputs = _: {
    pi = import ./pi/module.nix;
    rules = ./rules/module.nix;
  };
}
