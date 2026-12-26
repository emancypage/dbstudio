import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { connect, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Server, utils } from 'ssh2'
import { SSHTunnel } from '../src/main/connections/ssh-tunnel'

const ssh = { authType: 'openssh', host: 'test-alias', user: '', port: 22 } as const
const loopback = '127.0.0.1'

test('OpenSSH rejects invalid aliases and forwarding destinations', async () => {
  const tunnel = new SSHTunnel()
  await assert.rejects(tunnel.open({ ...ssh, host: '-V' }, loopback, 3306), /invalid/i)
  await assert.rejects(tunnel.open(ssh, 'bad:host:1234', 3306), /invalid/i)
  await assert.rejects(tunnel.open(ssh, loopback, 70000), /invalid/i)
})

test('OpenSSH tunnel', { skip: !existsSync('/usr/bin/ssh') && 'Requires /usr/bin/ssh' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dbstudio-ssh-'))
  const originalPath = process.env.PATH
  const hostKey = utils.generateKeyPairSync('ed25519')
  const clientKey = utils.generateKeyPairSync('ed25519')
  const publicKey = utils.parseKey(clientKey.public)
  if (publicKey instanceof Error) throw publicKey
  const server = new Server({ hostKeys: [hostKey.private] }, (client) => {
    client.on('error', () => client.end())
    client.on('authentication', (ctx) => {
      if (ctx.method !== 'publickey' || !ctx.key.data.equals(publicKey.getPublicSSH())) return ctx.reject(['publickey'])
      if (ctx.signature && (!ctx.blob || publicKey.verify(ctx.blob, ctx.signature) !== true)) return ctx.reject()
      ctx.accept()
    })
    client.on('tcpip', (accept, reject, info) => {
      if (info.destIP !== loopback || info.destPort !== 3306) return reject()
      const stream = accept()
      stream.pipe(stream)
    })
  })
  t.after(() => {
    process.env.PATH = originalPath
    server.close()
    rmSync(dir, { recursive: true, force: true })
  })
  server.listen(0, loopback)
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  const knownHosts = join(dir, 'known_hosts')
  writeFileSync(join(dir, 'key'), clientKey.private, { mode: 0o600 })
  writeFileSync(join(dir, 'config'), `Host test-alias
    HostName ${loopback}
    Port ${port}
    User test
    IdentityAgent none
    IdentitiesOnly yes
    IdentityFile "${dir}/key"
    GlobalKnownHostsFile none
    UserKnownHostsFile "${knownHosts}"
    StrictHostKeyChecking accept-new
`)
  writeFileSync(join(dir, 'ssh'), '#!/bin/sh\nexec /usr/bin/ssh -F "${0%/*}/config" "$@"\n', { mode: 0o700 })
  process.env.PATH = `${dir}:${originalPath}`

  await t.test('rejects unknown hosts even when the alias permits new keys', async () => {
    const tunnel = new SSHTunnel()
    try {
      await assert.rejects(tunnel.open(ssh, loopback, 3306), /host key|known_hosts/i)
      assert.equal(existsSync(knownHosts), false)
    } finally {
      await tunnel.close()
    }
  })

  writeFileSync(knownHosts, `[${loopback}]:${port} ${hostKey.public}\n`)

  await t.test('forwards a stream through the alias and stops listening on close', async () => {
    let lost = false
    const tunnel = new SSHTunnel(() => { lost = true })
    const localPort = await tunnel.open(ssh, loopback, 3306)
    const socket = connect(localPort, loopback)
    try {
      socket.write('ping')
      const [reply] = await once(socket, 'data', { signal: AbortSignal.timeout(3000) })
      assert.equal(reply.toString(), 'ping')
    } finally {
      socket.destroy()
      await tunnel.close()
    }
    assert.equal(lost, false)
    const probe = connect(localPort, loopback)
    try {
      await assert.rejects(once(probe, 'connect'), { code: 'ECONNREFUSED' })
    } finally {
      probe.destroy()
    }
  })

  await t.test('reports a lost tunnel when the SSH server disconnects', async () => {
    const events = new EventEmitter()
    const tunnel = new SSHTunnel(() => events.emit('lost'))
    const connected = once(server, 'connection')
    await tunnel.open(ssh, loopback, 3306)
    try {
      const [client] = await connected
      const lost = once(events, 'lost', { signal: AbortSignal.timeout(3000) })
      client.end()
      await lost
      assert.equal(tunnel.localPort, 0)
    } finally {
      await tunnel.close()
    }
  })
})
