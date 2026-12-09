/**
 * 极简 Chrome DevTools Protocol 客户端：只用 Node 内置 WebSocket/fetch，
 * 不引入 puppeteer/playwright，保证试验脚本与被测应用依赖隔离。
 */
import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { mkdtemp, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.nextId = 1
    this.pending = new Map()
    this.eventWaiters = new Map()
    this.events = []
    // 自会话建立起的全部网络响应，requestId -> 响应元数据。
    this.networkResponses = new Map()
  }

  async open() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true })
      this.ws.addEventListener('error', (event) => reject(event.error ?? new Error('websocket error')), { once: true })
    })
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id)
        this.pending.delete(message.id)
        if (message.error) reject(new Error(`${message.error.message} ${JSON.stringify(message.error.data ?? '')}`))
        else resolve(message.result)
        return
      }
      if (message.method) {
        this.events.push(message)
        if (message.method === 'Network.responseReceived') {
          this.networkResponses.set(message.params.requestId, message.params.response)
        }
        const waiters = this.eventWaiters.get(message.method)
        if (waiters) {
          for (const waiter of waiters) waiter(message.params)
          this.eventWaiters.set(message.method, waiters.filter((w) => !w.settled))
        }
      }
    })
  }

  send(method, params = {}) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  waitForEvent(method, predicate = () => true, timeoutMs = 15000) {
    const already = this.events.find((event) => event.method === method && predicate(event.params))
    if (already) return Promise.resolve(already.params)
    return new Promise((resolve, reject) => {
      const waiter = (params) => {
        if (predicate(params)) {
          waiter.settled = true
          resolve(params)
        }
      }
      waiter.settled = false
      const list = this.eventWaiters.get(method) ?? []
      list.push(waiter)
      this.eventWaiters.set(method, list)
      setTimeout(() => {
        waiter.settled = true
        reject(new Error(`等待 CDP 事件 ${method} 超时`))
      }, timeoutMs)
    })
  }

  close() {
    this.ws.close()
  }
}

export async function launchChromium({ extraArgs = [] } = {}) {
  const profileRoot = await mkdtemp(join(tmpdir(), 'patrol-profile-'))
  const userDataDir = join(profileRoot, 'data')
  await mkdir(userDataDir, { recursive: true })
  const port = 9300 + Math.floor(Math.random() * 200)
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--disable-application-cache',
    ...extraArgs,
    'about:blank',
  ]
  const child = spawn(process.env.CHROMIUM_BIN ?? 'chromium', args, {
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stderr = ''
  child.stderr.on('data', (chunk) => { stderr += chunk.toString() })
  const base = `http://127.0.0.1:${port}`
  const deadline = Date.now() + 20000
  for (;;) {
    try {
      const response = await fetch(`${base}/json/version`)
      if (response.ok) break
    } catch {
      // 浏览器尚未起来
    }
    if (Date.now() > deadline) {
      child.kill('SIGKILL')
      throw new Error(`Chromium 启动超时\n${stderr}`)
    }
    await delay(150)
  }
  const version = await (await fetch(`${base}/json/version`)).json()
  return { child, base, profileRoot, browserWs: version.webSocketDebuggerUrl, userDataDir }
}

export async function newPage(browser) {
  const response = await fetch(`${browser.base}/json/new?about:blank`, { method: 'PUT' })
  const target = await response.json()
  const client = new CdpClient(target.webSocketDebuggerUrl)
  await client.open()
  await client.send('Page.enable')
  await client.send('Runtime.enable')
  await client.send('Network.enable')
  return { client, targetId: target.id }
}

export async function closeBrowser(browser) {
  browser.child.kill('SIGTERM')
  await delay(300)
  if (!browser.child.killed) browser.child.kill('SIGKILL')
  rmSync(browser.profileRoot, { recursive: true, force: true })
}
