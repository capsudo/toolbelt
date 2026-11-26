{
  description = "Shared Pi configuration with cloud and local setups";

  outputs = _: {
    pi = import ./pi/module.nix;
  };
}
