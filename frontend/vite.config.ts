import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

/**
 * 去掉 vitePreload 包装与 preload-helper 依赖：
 * 核档界面是全应用唯一的异步块，其样式已由构建产物里的样式表承担，
 * 直接用原生动态 import 即可，首屏少拉一个脚本，也保证核档脚本只在打开面板后出现。
 */
function stripVitePreload(): Plugin {
  // generateBundle 之后仍有内置压缩步骤会重写资产，因此放到 writeBundle：
  // 等全部文件落盘后递归改写磁盘上的最终产物，确保替换不被覆盖。
  return {
    name: 'strip-vite-preload-final',
    writeBundle(outputOptions) {
      const root = outputOptions.dir ?? ''
      const files: string[] = []
      const walk = (dir: string) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const full = `${dir}/${entry.name}`
          if (entry.isDirectory()) walk(full)
          else if (entry.name.endsWith('.js')) files.push(full)
        }
      }
      walk(root)
      let touched = 0
      for (const path of files) {
        const before = readFileSync(path, 'utf8')
        if (!before.includes('preload-helper') && !before.includes('__vite__mapDeps')) continue
        const after = before
          // 删掉对 preload-helper 的静态导入（具名或副作用形式）。
          .replace(/import(?:\{[^}]*\})?from"\.\/preload-helper[^"]*";/g, '')
          .replace(/import"\.\/preload-helper[^"]*";/g, '')
          // 包装器 IDENT(()=>import("y.js"),__vite__mapDeps([...])) → 原生 import("y.js")。
          // 精确匹配 mapDeps 数组后两个右括号（mapDeps 自身 + preload 调用），
          // 外层 defineAsyncComponent 的右括号保留，避免破坏参数列表。
          .replace(/[A-Za-z_$][\w$]*\(\(\)=>import\(("[^"]+")\),__vite__mapDeps\(\[[^\]]*\]\)\)(?![\w$])/g, 'import($1)')
          // 删掉失去引用的 __vite__mapDeps 定义。
          .replace(/(?:const |,)?__vite__mapDeps=\(i,m=__vite__mapDeps[^;]*;?/g, '')
        if (after !== before) {
          writeFileSync(path, after)
          touched += 1
        }
      }
      // helper 文件已无引用，直接删除。
      const helper = files.find((path) => path.includes('preload-helper'))
      if (helper && !files.some((path) => path !== helper && readFileSync(path, 'utf8').includes('preload-helper'))) {
        rmSync(helper, { force: true })
      }
      if (touched) console.log(`[strip-vite-preload] 落盘后改写 ${touched} 个 JS 文件`)
    },
  }
}

// 各页面从本地数据服务读取记录，入口位于 src/api/local-service.ts。
export default defineConfig({
  plugins: [vue(), stripVitePreload()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // 关掉自动打开页面：起服务时只打印地址，不拉起浏览器
    open: false,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    // 不注入 modulepreload；preload-helper 由 stripVitePreload 插件彻底移除。
    // 核档 chunk 只在用户打开核对旧档面板、触发动态 import 时才首次拉取，
    // 普通确认导航的网络记录里不出现它，首屏也不付 polyfill 字节。
    // chunk 切分交给 Rollup 沿 ArchivePanel.vue 的动态 import 边界自动完成，
    // 不用 manualChunks 强制分组，避免共享运行时被塞进异步块反而变成首屏静态依赖。
    modulePreload: false,
    rollupOptions: {
      input: { app: 'index.html', desk: 'desk.html' },
    },
    sourcemap: false,
  },
})
