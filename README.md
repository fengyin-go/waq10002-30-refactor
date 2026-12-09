# 管线巡检台

巡检班组沿管线路线记录隐患点，按区段核对巡检完成状态。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 管线区段 | `segment` | 管线区段 | 区段编号、起点桩号、终点桩号 |
| 巡检路线 | `patrol` | 巡检路线 | 路线名称、覆盖区段、巡检频次 |
| 隐患记录 | `finding` | 隐患记录 | 隐患类型、发现时刻、所在桩号 |
| 泄漏检测 | `leak` | 泄漏检测 | 检测方式、浓度读数、检测时刻 |
| 压力记录 | `pressure` | 压力记录 | 压力数值、记录桩号、记录时刻 |
| 腐蚀评估 | `corrosion` | 腐蚀评估 | 评估位置、腐蚀等级、检测方法 |
| 维修登记 | `repair` | 维修登记 | 维修编号、维修内容、下达时刻 |
| 阴极保护 | `cathodic` | 阴极保护 | 保护点位、电位读数、测量时刻 |
| 阀门台账 | `valve` | 阀门台账 | 阀门编号、开关状态、所在桩号 |
| 标志桩 | `marker` | 标志桩 | 桩号名称、桩体类型、埋设位置 |
| 穿越记录 | `crossing` | 穿越记录 | 穿越类型、穿越位置、防护措施 |
| 廊道巡查 | `rightofway` | 廊道巡查 | 巡查段落、侵占类型、发现时刻 |
| 涂层检测 | `coating` | 涂层检测 | 检测段落、涂层类型、破损程度 |
| 清管记录 | `pigging` | 清管记录 | 清管器编号、收发站名称、运行时刻 |
| 应急演练 | `drill` | 应急演练 | 演练主题、参与班组、演练日期 |
| 作业许可 | `permit` | 作业许可 | 许可编号、作业内容、有效期至 |
| 承包商日志 | `contractor` | 承包商日志 | 承包商名称、工作内容、施工日期 |
| 班组交接 | `turnover` | 班组交接 | 交班人员、接班人员、交接地点 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `pipeline-patrol:entries` 这一项，或调用 `resetModule(模块)`。

## 档案保全与旧档恢复（承包商日志 / 班组交接共用）

承包商日志与班组交接共用一套档案能力，代码集中在
`frontend/src/domain/archive/`，界面为按需加载的
`frontend/src/views/ArchivePanel.vue`：

- **独立保全**：合成旧档保存在 `pipeline-patrol:archive:*` 系列 localStorage 键里，
  与现行台账 `pipeline-patrol:entries` 完全分开。现行台账的原编号、检索、登记、
  普通确认和导出行为都不变；未核对的原档记录不会进入现行清单。
- **完整性核对**：应急演练段被截断的模块、直达应急演练落入的样例数据、逐条的残缺/样例
  记载都不能充作旧档证据；只有完整且登记编号一致的记载才能核对通过，并带回原确认状态。
- **恢复写入**：核对通过的承包商旧档可恢复进现行承包商台账，沿用 `max(id)+1` 编号、
  保持原状态；同一登记编号重复恢复只生效一次；写入开关关闭时明确失败且不产生半写。
- **班组交接**：接班员在交接原单绑定旧档登记编号后核对确认。恢复写入可用时交接成立，
  实际采用的核对结果（旧档编号、原状态、核对结果）落到班组交接台账；写入不可用时交接
  保持未确认并写明原因，可从原单续做，恢复后重复交接只生效一次。
- **按需加载**：核档界面与逻辑通过动态 `import()` 拆成独立 chunk，普通确认流程不加载它；
  生产构建还去掉了 modulepreload 及其 polyfill，使核档脚本只在打开核对面板后才首次出现。

### 试验与验收

- 单元测试：`cd frontend && npm test`（含档案完整性、恢复幂等、交接续做、存储隔离等）。
- 端到端试验：`npm run e2e`，用本机 Chromium 经 CDP 驱动生产构建（`npm run build` 后
  由 `vite preview` 提供），覆盖空缓存三轮独立试验、152000 字节解码预算、核档脚本
  首次出现时机，以及截断/样例拦截、写入失败续做、常规交接照常确认等全链路。
