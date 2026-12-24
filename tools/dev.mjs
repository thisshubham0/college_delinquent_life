import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';

function getLanIp() {
  const nets = networkInterfaces();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return 'localhost';
}

const lanIp = getLanIp();
console.log('=== Campus Life Bengaluru — Dev Mode ===');
console.log(`Host LAN IP detected: ${lanIp}`);
console.log(`Open on this machine: http://localhost:5173`);
console.log(`Open on friend's Mac: http://${lanIp}:5173 (same Wi-Fi / hotspot)\n`);

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const server = spawn(npmCmd, ['run', 'dev:server'], { stdio: 'inherit', shell: false });
const client = spawn(npmCmd, ['run', 'dev:client'], { stdio: 'inherit', shell: false });

function shutdown(signal) {
  server.kill(signal);
  client.kill(signal);
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
