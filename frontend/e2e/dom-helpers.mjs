/** 基于 Runtime.evaluate 的页面操作助手，全部在被测页面上下文里执行。 */

export async function evalJs(client, expression, awaitPromise = true) {
  const result = await client.send('Runtime.evaluate', {
    expression,
    awaitPromise,
    returnByValue: true,
  })
  if (result.exceptionDetails) {
    const detail = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text
    throw new Error(`页面脚本异常：${detail}`)
  }
  return result.result.value
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function waitForSelector(client, selector, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const found = await evalJs(client, `!!document.querySelector(${JSON.stringify(selector)})`)
    if (found) return
    if (Date.now() > deadline) throw new Error(`等待选择器超时：${selector}`)
    await sleep(120)
  }
}

export async function clickSelector(client, selector) {
  await waitForSelector(client, selector)
  await evalJs(
    client,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)})
      if (!el) throw new Error('缺少元素 ' + ${JSON.stringify(selector)})
      el.scrollIntoView()
      el.click()
    })()`,
  )
  await sleep(150)
}

export async function typeInto(client, selector, value) {
  await waitForSelector(client, selector)
  await evalJs(
    client,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)})
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      setter.call(el, ${JSON.stringify(value)})
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })()`,
  )
}

export async function textOf(client, selector) {
  return evalJs(client, `document.querySelector(${JSON.stringify(selector)})?.textContent?.trim() ?? ''`)
}

export async function rowStatus(client, rowId) {
  return evalJs(
    client,
    `document.querySelector('[data-testid="row-${rowId}"]')?.getAttribute('data-status') ?? ''`,
  )
}

export async function rowCount(client) {
  return evalJs(client, `document.querySelectorAll('.data-table tbody tr[data-testid]').length`)
}

/** 在页面里登记一条现行记录，返回新行 id。 */
export async function createEntryViaUi(client, fields) {
  await clickSelector(client, '[data-testid="open-create"]')
  await waitForSelector(client, '[data-testid="create-modal"]')
  for (const [field, value] of Object.entries(fields)) {
    await typeInto(client, `[data-testid="create-${field}"]`, value)
  }
  await clickSelector(client, '[data-testid="submit-create"]')
  await waitForGone(client, '[data-testid="create-modal"]')
  return evalJs(client, `Math.max(0, ...Array.from(document.querySelectorAll('.data-table tbody tr[data-testid]')).map((tr) => Number(tr.dataset.testid.replace('row-', ''))))`)
}

export async function waitForGone(client, selector, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const gone = await evalJs(client, `!document.querySelector(${JSON.stringify(selector)})`)
    if (gone) return
    if (Date.now() > deadline) throw new Error(`元素仍未消失：${selector}`)
    await sleep(120)
  }
}

/**
 * 收集同源 JavaScript 网络记录，解码字节数取响应体实际长度（与传输压缩无关）。
 * sinceEventIndex 之后发生的请求才计入，便于把「开始导航」作为计时/计流量起点。
 */
export async function scriptRequests(client, origin, sinceEventIndex = 0) {
  const windowEvents = client.events.slice(sinceEventIndex)
  const requestIds = new Set()
  const finishedIds = new Set()
  for (const event of windowEvents) {
    if (event.method === 'Network.responseReceived') {
      requestIds.add(event.params.requestId)
    }
    if (event.method === 'Network.loadingFinished') {
      finishedIds.add(event.params.requestId)
    }
  }
  const results = []
  for (const requestId of requestIds) {
    const response = client.networkResponses.get(requestId)
    if (!response) continue
    const url = new URL(response.url)
    if (url.origin !== origin) continue
    if (response.mimeType !== 'application/javascript' && response.mimeType !== 'text/javascript' && response.type !== 'Script' && !url.pathname.endsWith('.js')) continue
    let decoded = 0
    if (finishedIds.has(requestId)) {
      const body = await client.send('Network.getResponseBody', { requestId })
      decoded = body.base64Encoded
        ? Buffer.from(body.body, 'base64').length
        : Buffer.byteLength(body.body, 'utf8')
    }
    results.push({ url: response.url, decoded, status: response.status, finished: finishedIds.has(requestId) })
  }
  return results
}

/** 按 URL 子串判定某脚本是否曾被请求。 */
export function hasScript(records, substring) {
  return records.some((record) => record.url.includes(substring))
}
