/** 启动 vite preview 静态服务（生产构建产物），试验结束即关闭。 */
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

export async function startPreview(port = 4173) {
  const child = spawn('npm', ['run', 'preview', '--', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: new URL('..', import.meta.url).pathname,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk.toString() })
  child.stderr.on('data', (chunk) => { output += chunk.toString() })
  const base = `http://127.0.0.1:${port}`
  const deadline = Date.now() + 20000
  for (;;) {
    try {
      const response = await fetch(`${base}/`)
      if (response.ok) break
    } catch {
      // 服务尚未就绪
    }
    if (Date.now() > deadline) {
      child.kill('SIGKILL')
      throw new Error(`vite preview 启动超时\n${output}`)
    }
    await delay(200)
  }
  return { child, base, stop: () => child.kill('SIGTERM') }
}
