# Plugin-specific adjustments to otherwise self-contained npm packages.
{
  # by default pi-permission-system does 2 passes for one action, with 2 different surfaces. this does not make sense when used with pi-permission-auto-review
  # this fix skips the 2nd pass and disable the check that happens after auto-review using hardocded rules for each surface.
  # ask = result of pi-permission-auto-review, allow and deny skip auto-review.
  "@gotgenes/pi-permission-system" = ''
    substituteInPlace "$out/src/handlers/gates/tool-call-gate-pipeline.ts" \
      --replace-fail 'import { type GateResult, orderDenyFirst } from "./descriptor";' \
        'import { type GateResult, isGateDescriptor, orderDenyFirst, preResolvedCheckOf } from "./descriptor";' \
      --replace-fail '    for (const gate of orderDenyFirst(gates)) {
          const outcome = await runner.run(gate, tcc.agentName);
          if (outcome.action === "block") {
            return outcome;
          }
        }

        return { action: "allow" };' \
        '    const orderedGates = orderDenyFirst(gates);
        const actionGate = orderedGates.find((gate) =>
          isGateDescriptor(gate) && preResolvedCheckOf(gate)?.state !== "allow"
        ) ?? orderedGates.find((gate) => gate !== null);

        return runner.run(actionGate ?? null, tcc.agentName);'

    # honor the registered reviewer's allow/deny/defer unchanged, including for outside-directory and path requests
    substituteInPlace "$out/src/authority/authorizer-selection.ts" \
      --replace-fail 'import { encloseInDelegationEnvelope } from "./delegation-envelope";' "" \
      --replace-fail 'authorize: encloseInDelegationEnvelope(name, authorize),' 'authorize,'
  '';

  # register auto-review during startup, immediately when permission-system becomes available (by default it registers onlt after first message is sent)
  "@mzwing/pi-permission-auto-review" = ''
    substituteInPlace "$out/dist/index.js" \
      --replace-fail 'generation = createGeneration(ctx, result.config);' \
        'generation = createGeneration(ctx, result.config);
        const service = sessionId === void 0 ? void 0 : getPermissionsService(sessionId);
        if (service !== void 0) {
          try {
            register(generation, service);
          } catch (error) {
            warn("failed to register " + AUTHORIZER_NAME + ": " + describeError(error));
          }
        }'
  '';

  # remove the subagents installer (it creates another installation at ~/.pi/agent/extensions/subagent/ but it's not needed)
  pi-subagents = ''
    # pi-subagents: remove its installer command
    rm -f "$out/node_modules/.bin/pi-subagents"
  '';

  # remove incomplete executable (it tries to run files under skills/agent-browser/scripts/ but they are missing)
  pi-skill-agent-browser = ''
    # pi-skill-agent-browser: remove its incomplete launcher
    rm -f "$out/node_modules/.bin/agent-browser"
  '';

  # generate diagrams from packaged skills in the working directory instead of in nix store
  pi-superpowers = ''
    substituteInPlace "$out/skills/writing-skills/render-graphs.js" \
      --replace-fail "path.join(skillDir, 'diagrams')" \
        "(skillDir.startsWith('/nix/store/') ? path.join(process.cwd(), 'diagrams', skillName) : path.join(skillDir, 'diagrams'))" \
      --replace-fail 'fs.mkdirSync(outputDir);' 'fs.mkdirSync(outputDir, { recursive: true });'
  '';
}
