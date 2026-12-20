lib:
lib.mkOption {
  type = lib.types.nullOr (lib.types.strMatching "https?://[^/@?#[:space:]]+(/[^?#[:space:]]*)?");
  default = null;
  example = "http://127.0.0.1:49374";
  description = "ai-memory server URL without credentials. Stored in the Nix store. Null leaves ai-memory unmanaged.";
}
