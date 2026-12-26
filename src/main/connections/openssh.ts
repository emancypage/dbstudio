import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, isIPv6, type AddressInfo } from 'node:net'

const tunnels = new Set<ChildProcess>()

export function stopOpenSshTunnels(): void {
  for (const child of tunnels) child.kill()
}

async function unusedPort(): Promise<number> {
  const listener = createServer()
  return new Promise((resolve, reject) => {
    listener.once('error', reject)
    listener.listen(0, '127.0.0.1', () => {
      const { port } = listener.address() as AddressInfo
      listener.close(() => resolve(port))
    })
  })
}

export async function openSystemTunnel(alias: string, host: string, port: number, onExit: () => void) {
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(alias)) throw new Error('Invalid OpenSSH host alias')
  if (!isIPv6(host) && !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(host)) throw new Error('Invalid database host')
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid database port')

  const localPort = await unusedPort()
  const destination = isIPv6(host) ? `[${host}]` : host
  // Only ssh can confirm it authenticated and bound the port. Never probe a port another process could own.
  const child = spawn('ssh', [
    '-N', '-T', '-a', '-x',
    '-o', 'StrictHostKeyChecking=yes', '-o', 'PreferredAuthentications=publickey',
    '-o', 'IdentitiesOnly=yes', '-o', 'UpdateHostKeys=no',
    '-o', 'ControlMaster=no', '-o', 'ControlPath=none', '-o', 'ForkAfterAuthentication=no',
    '-o', 'GatewayPorts=no', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=30',
    '-o', 'PermitLocalCommand=yes', '-o', 'LocalCommand=echo DBSTUDIO_READY',
    '-L', `127.0.0.1:${localPort}:${destination}:${port}`, '--', alias
  ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  tunnels.add(child)

  const closed = new Promise<void>(resolve => child.once('close', () => resolve()))
  const close = () => {
    child.kill()
    return closed
  }

  return new Promise<{ port: number; close: () => Promise<void> }>((resolve, reject) => {
    let ready = false
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('OpenSSH timed out. Check the host and touch your security key when prompted.'))
    }, 60000)

    child.stderr.on('data', data => { stderr = (stderr + data).slice(-2000) })
    child.stdout.on('data', data => {
      stdout = (stdout + data).slice(-256)
      if (!ready && stdout.includes('DBSTUDIO_READY')) {
        clearTimeout(timer)
        ready = true
        resolve({ port: localPort, close })
      }
    })
    child.once('error', err => {
      clearTimeout(timer)
      reject(err)
    })
    child.once('close', () => {
      clearTimeout(timer)
      tunnels.delete(child)
      if (ready) onExit()
      else reject(new Error(stderr.trim() || 'OpenSSH closed before the tunnel was ready.'))
    })
  })
}
