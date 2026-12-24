/** Like ssh, it joins every word after the host into one command for the box's shell, and adds nothing of its own. */
export const FAKE_SSH_RUNS_DOCKER_ON_BOX = `if (!process.argv.includes('-N')) {
  const [host, ...command] = process.argv.slice(process.argv.indexOf('--') + 1);
  process.exit(process.getBuiltinModule('node:child_process').spawnSync('/bin/sh', ['-c', 'docker() { command docker -H "ssh://$0" "$@"; }; ' + command.join(' '), host], { stdio: 'inherit' }).status ?? 1);
}
`;
