import type { ChildProcess } from 'node:child_process'
import { spawn } from 'node:child_process'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../..', import.meta.url))
const fixtures = join(root, 'test/fixtures')
const dirs: string[] = []
const children: ChildProcess[] = []

/** A throw-away copy, so tests can rename and edit content. */
export async function copyFixture(name = 'blog'): Promise<string> {
  const dir = await mkdtemp(join(fixtures, '.tmp-'))
  dirs.push(dir)
  await cp(join(fixtures, name), dir, { recursive: true, filter: s => !/[\\/](?:\.output|\.nuxt|\.data|\.wrangler|node_modules|seo-urls\.json)(?:$|[\\/])/.test(s.slice(join(fixtures, name).length)) })
  return dir
}

export function run(command: string, args: string[], cwd: string, env: Record<string, string> = {}): Promise<{ code: number, output: string }> {
  return new Promise((resolve) => {
    // Vitest sets these, and Nuxt would treat the build as a test run.
    const { VITEST: _v, TEST: _t, NODE_ENV: _n, ...clean } = process.env
    const child = spawn(command, args, { cwd, env: { ...clean, NO_COLOR: '1', ...env } })
    let output = ''
    child.stdout.on('data', d => output += d)
    child.stderr.on('data', d => output += d)
    child.on('close', code => resolve({ code: code ?? 1, output }))
  })
}

export const nuxt = (cwd: string, command = 'build', env = {}) => run(join(root, 'node_modules/.bin/nuxt'), [command], cwd, env)

export async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })
}

export async function serve(command: string, args: string[], cwd: string, port: number, env: Record<string, string> = {}): Promise<string> {
  const { VITEST: _v, TEST: _t, ...clean } = process.env
  const child = spawn(command, args, { cwd, env: { ...clean, ...env }, detached: true })
  children.push(child)
  let output = ''
  child.stdout.on('data', d => output += d)
  child.stderr.on('data', d => output += d)
  const url = `http://127.0.0.1:${port}`
  for (let i = 0; i < 240; i++) {
    if (child.exitCode !== null)
      throw new Error(`Server stopped:\n${output}`)
    try {
      await fetch(`${url}/robots.txt`, { redirect: 'manual' })
      return url
    }
    catch {
      await new Promise(r => setTimeout(r, 250))
    }
  }
  throw new Error(`Server did not start:\n${output}`)
}

export async function cleanup() {
  for (const child of children.splice(0)) {
    try {
      process.kill(-child.pid!, 'SIGKILL')
    }
    catch {
      // Already stopped.
    }
  }
  await Promise.all(dirs.splice(0).map(d => rm(d, { recursive: true, force: true })))
}

export async function hop(url: string, init: RequestInit = {}): Promise<[number, string | null]> {
  const response = await fetch(url, { redirect: 'manual', ...init })
  await response.arrayBuffer()
  const location = response.headers.get('location')
  return [response.status, location && location.replace(new URL(url).origin, '')]
}
