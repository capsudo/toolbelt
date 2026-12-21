# Plugin-specific adjustments to otherwise self-contained npm packages.
{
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
