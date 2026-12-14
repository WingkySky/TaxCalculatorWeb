# 批量结果长表呈现优化（吸顶汇总 + 人员跳转）设计

日期：2026-12-14
状态：已与用户确认（方案 A：吸顶 + 跳转 + sticky 表头，纯呈现层）

## 背景与问题

批量结果目前有多少数据就渲染多少行：`js/batch-view.js` 的 `renderBatchResults` 一次性把汇总卡 + 按钮 + 所有人块拼成 `innerHTML` 塞进 `#batch-result`，渲染后调 `UI.enhanceScrollX()`。无分页、无虚拟滚动、无表头吸附。

用户反馈"数据太多"，但典型规模是 **100 行以内**（人数 × 月份），DOM 压力可忽略。真实痛点不是性能：

1. 页面太长，想看某人要一直往下滚。
2. 顶部汇总数字（累计税额/人数/金额）和按钮滚出视口，要往上翻。

设备：桌面与手机都常用，方案需同时兼顾。

## 用户决策（已确认）

1. 覆盖痛点：快速定位某人 + 汇总常驻可见。
2. 设备：桌面与手机同时解决。
3. 汇总区：**保留原位，额外加吸顶**，不压缩成细条、不重排。
4. 跳转条位置：**汇总卡下方常驻**，姓名 chip 一行排开，人多用横向滚动。

## 方案选择

- **A（采用）**：吸顶汇总 + 人员跳转条 + sticky 表头，纯 CSS + 少量 JS。不切碎数据，桌面手机通吃。
- B（不采用）：分页每页 20 条。100 行场景跨页核对要来回翻，人块被切断，收益为负。
- C（不采用）：虚拟滚动。100 行完全用不上，引入滚动位置管理复杂度与 bug 面，过度设计。

## 设计

### 1. 架构与数据流

不动渲染方式（仍是一次性 `innerHTML`），只加呈现层增强。三块改动，全部落在 `js/batch-view.js` 与 CSS：

- **吸顶汇总**：现有 `.summary-grid` + 按钮区外包一个容器，`position: sticky; top: 0; z-index`，背景 `var(--t-bg-container)` 防透字。卡片结构、数字、顺序全部不动。
- **人员跳转条**：按钮区下方、人块上方新增一行 chip，取自 `personKeys`（`grouped` 视图按首次出现顺序，`source` 视图按原表出现顺序）。每个 chip 显示姓名，点击 `scrollIntoView` 到对应人块锚点。人多用横向滚动，复用 `.scroll-x` 首列吸附能力。当前目标 chip 高亮。
- **~~表头 sticky~~（实施时放弃）**：`.result-table` 被 `.scroll-x { overflow-x: auto }` 包裹，该容器即 sticky 的滚动包含块，表头 sticky 只相对容器生效、不会吸附到页面视口，达不到预期。改为只用 `scroll-margin-top` 保证跳转落点不被吸顶区遮挡。**用户两个痛点（汇总可见、定位某人）已由吸顶条 + 跳转条解决，表头吸附非必需。**

**数据流零变化**：跳转/吸顶只读 `personKeys` 与 DOM id，不碰 `window._batchResults`、不碰导出、不碰计税。与上次双视图"视图切换不改数据"纪律一致。

**`source` 视图约束**：该视图同一人的行不相邻，"跳到某人"只能跳到首次出现行。因此 `source` 视图**不渲染跳转条**（单块无意义，假 chip 是噪音）。

### 2. 组件与锚点

- `renderBatchResults` 输出结构：`吸顶容器（汇总卡 + 按钮 + 跳转条[grouped only]）→ 人块列表`。
- 人块外层 `<div>` 加 `id="batch-person-<index>"`（用序号而非姓名/身份证，避开同名与特殊字符）。
- chip 用 `data-target` 指向对应 id；事件委托绑在跳转条容器上。因 `renderBatchResults` 每次整块重写 `innerHTML`，容器引用会失效，所以委托绑定放在每次渲染末尾（拿到新容器后绑定一次），不要绑到全局 document 上造成累积监听。
- 点击目标不存在时（`getElementById` 返回 null）静默返回，不抛错。
- `scrollIntoView({ behavior: 'smooth', block: 'start' })`；不支持 options 时降级 `scrollIntoView(true)`。

### 3. 吸顶高度联动

吸顶容器高度随视口变化（手机按钮换行），跳转落点的 `scroll-margin-top` 不能写死：

- 渲染后量一次吸顶容器 `getBoundingClientRect().height`，写入 CSS 变量 `--t-sticky-head`。
- resize 时重算，搭车现有 `UI.enhanceScrollX` 的 resize 监听，不新增全局监听。`ui.js` 暴露一个轻量 `measureStickyHead()` 供渲染后与 resize 时调用。
- CSS 里给 `--t-sticky-head` 一个合理默认值（132px），避免 JS 未执行时跳转落点被吸顶区遮挡。

### 4. 异常处理

- 无 `personKeys` 或结果为空：跳转条不渲染。
- 视图切换后人块 id 变化：点击时目标不存在则静默返回。
- 吸顶高度测量失败：用 CSS 默认值，不阻断渲染。

## 边界（不做的）

- 不加虚拟滚动、不加分页、不加列折叠。
- 不改导出（CSV / Excel 公式 / 打印）/ 计税 / 统一取数口 `getOrderedBatchResults()`。
- 不改 `source` / `grouped` 双视图语义。
- 不改汇总卡的数字口径与文案。

## 影响文件

| 文件 | 改动 |
| --- | --- |
| `js/batch-view.js` | `renderBatchResults` 输出结构加吸顶容器与人块锚点；新增跳转条渲染与事件委托；渲染后触发吸顶高度测量 |
| `js/ui.js` | 新增 `measureStickyHead()` 量高写 CSS 变量，并入 resize 监听；对外导出 |
| `css/components.css` | 吸顶容器、跳转 chip 样式、默认 `--t-sticky-head` 变量 |
| `js/self-tests.js` | 新增呈现结构断言 |
| `docs/superpowers/specs/` | 本文档 |

## 测试与验收

在 `node tests/run.js` 当前 319 项基础上新增：

1. `renderBatchResults` 输出含吸顶容器 class、跳转条容器、人块锚点 id。
2. `grouped` 视图 chip 数 = 人数，`data-target` 与人块 id 一一对应。
3. `source` 视图下跳转条不渲染（单块无意义）。
4. 事件委托函数存在，且对缺失目标安全返回不抛错。
5. 回归现有 319 项全绿——尤其"结果表 scroll-x 容器"断言不能被吸顶包装破坏。

浏览器侧：用户手动确认桌面与手机下吸顶生效、点 chip 能定位、跳转落点不被吸顶区遮挡。

## 实施记录（2026-12-14）

已实施并验收通过：

- 改动：`batch-view.js`（吸顶容器包装、人块锚点 `batch-person-<index>`、跳转条仅 grouped 渲染、事件委托 + `jumpToBatchPerson`、渲染后量高）、`ui.js`（`measureStickyHead` 并入 resize）、`components.css`（吸顶/chip/`--t-sticky-head`）、`self-tests.js`（+7 断言）。
- 回归门：`node tests/run.js` 319 → **326/326 全绿**。
- **实施偏差 1**：放弃 sticky 表头。`.result-table` 被 `.scroll-x { overflow-x: auto }` 包裹，该容器是 sticky 的滚动包含块，表头不会吸附页面视口。用户两个痛点已由吸顶 + 跳转解决，非必需。
- **实施偏差 2**：JS 模板新增样式全部走 CSS class（遵守 components.css "禁止 JS 模板写视觉 inline style" 规范），没有加 inline style。
- 未验证：本机浏览器自动化受平台 daemon 干扰，需用户手动确认桌面与手机吸顶/跳转/落点。
- 浏览器侧：用户手动确认桌面与手机下吸顶生效、点 chip 能定位、跳转落点不被吸顶区遮挡。
