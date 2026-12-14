# 批量计算结果保留原表顺序（双视图）设计

日期：2026-12-14
状态：已与用户确认（方案 A：计算链不动，排序只在呈现层）

## 背景与问题

客户提供的批量名单，行序本身就是核对依据。当前程序在四处重排序，导致结果无法与原表逐行对照：

| 位置 | 现状 | 影响 |
| --- | --- | --- |
| `js/batch-calc.js:37-41` `groupPersons` | `personKeys` 按 `name.localeCompare` 排序 | 结果按姓名输出，原名单顺序丢失 |
| `js/page-batch.js:190-203` `compareBatchRecordOrder` | 组内按月份 → sortTime → sourceRowIndex 排序 | 同一人的多行不按原表行序 |
| `js/batch-view.js:470-496` `renderBatchResults` | 按 `personKeys` 分块 + 按年分组 | 结果页必然是"按人分块"单一形态 |
| `js/batch-export.js:20-25` `exportBatchCSV` | 按 `idCard|month` 排序后导出 | CSV 顺序与上传表无关 |
| `js/print-report.js:103-111` `buildBatchReportData` | 人员节按姓名排序、节内行按月份排序 | 打印报告按姓名输出 |

`js/exporter.js` 的 Excel 公式明细不自行排序，跟随传入的 `window._batchResults` 顺序。

数据侧已有抓手：每条解析记录带 `sourceRowIndex` / `sourceSheet` / `sourceFile`，只是缺一个跨文件、跨 Sheet 的全局顺序号。

## 用户决策（已确认）

1. 覆盖出口：**页面结果表格、CSV 导出、Excel 公式明细、打印报告**，四个全要。
2. 数据形态：**每人一行（单月/单笔）与同一人多行跨月份，两种都有**。
3. 呈现方式：**双视图切换**，默认原表顺序平铺，可切回按人分组看累计链。
4. 导出顺序：**跟随当前视图**，所见即所得，不额外增加选择项。

## 方案选择

- **A（采用）**：计算链完全不动。给每行打全局 `sourceOrder`，展示/导出/打印统一从"当前视图排序函数"取顺序。改动集中在呈现层，已验证的计税结果零风险。
- B（不采用）：计算阶段生成两份结果数组。内存翻倍，年终奖合成行等衍生行需维护两份，状态同步易错。
- C（不采用）：只把默认排序改为首次出现顺序、不做视图切换。不满足已确认的双视图；多月表累计链会乱。

## 设计

### 1. 排序键与继承

- `js/page-batch.js` 的 `parseRowsWithMap`：每条推入 `parsedRows` 的记录增加 `sourceOrder = parsedRows.length`（0 起）。
- 该编号是**解析顺序号**，不是源表行号。多文件多选时，顺序 = `selectedSources` 的选中顺序 → 各 Sheet 内的行序，与 `parsed` 数组的 push 顺序一致。
- `js/batch-calc.js` 各 `rows.push` 已有 `...d` 展开，`sourceOrder` 自动继承到结果行；年终奖合成行由原始行复制，继承同一键值。计税逻辑一行不改。

### 2. 唯一排序入口

排序规则收口到纯函数 `BatchCalc.orderBatchResults(results, mode)`（放 `js/batch-calc.js`，零 DOM，可 Node 直测）：

- `mode === 'source'`：`results.slice().sort((a, b) => sourceOrderOf(a) - sourceOrderOf(b))`，完全按解析顺序平铺。
- `mode === 'grouped'`：按 `personKey` 的**首次出现顺序** → 月份 → `sortTime` → `sourceRowIndex`。组内比较复用现有 `compareBatchRecordOrder` 的规则。
- `sourceOrderOf(r)`：优先 `r.sourceOrder`；缺失时回退 `r.sourceRowIndex`，再缺失回退 0。缺键记录不会被甩到末尾而造成静默错位。

`js/batch-calc.js` 的 `groupPersons` 中 `personKeys` 从姓名排序改为**首次出现顺序**：遍历 `parsed` 时按插入顺序记 key，不再调用 `localeCompare`。这是 `grouped` 视图人员块顺序的来源，也保证人员块顺序等于原表首次出现顺序。

### 3. 视图状态与统一取数

- `window._batchViewMode = 'source' | 'grouped'`，默认 `'source'`。
- `PageBatch.getOrderedBatchResults()` 返回 `orderBatchResults(window._batchResults || [], window._batchViewMode)`，作为**四个出口的唯一取数口**。
- `runBatchCalc` 编排顺序：计税得到 `allResults` → 先写入 `window._batchResults = allResults`（计算顺序）→ 再调用 `renderBatchResults(getOrderedBatchResults(), ...)`。不能反过来，否则统一入口拿到的是上一次的结果。
- `renderBatchResults` 保持现状：把传入数组写回 `window._batchResults`。因此视图切换后该全局变量是当前视图顺序；这是预期行为，不是副作用。
- 视图切换按钮只改 `_batchViewMode` 并调用 `renderBatchResults(getOrderedBatchResults(), ...)` 重渲染，不重新计税、不重建 `window._batchParsed`。`orderBatchResults` 对已排序数组幂等（`sourceOrder` 升序 / personKey 首次出现序 + 月序均是稳定序），重复排序不改变结果。

### 4. 各出口落地

| 出口 | 改动 |
| --- | --- |
| 页面结果表格 `js/batch-view.js` | `renderBatchResults` 增加 mode 分支：`grouped` 沿用现有按人分块 + 按年分组；`source` 平铺为一张表，去掉人员块头与年份分隔行，保留断月/旧政策/城市告警行标记，序号列连续编号。两种视图共用同一套单元格渲染，避免列口径漂移。 |
| CSV `js/batch-export.js` | 删除函数内 `sorted = [...results].sort(...)`；取数改为运行时调用 `window.PageBatch.getOrderedBatchResults()`（加载期不解构，避免与 `page-batch.js` 形成循环依赖）。 |
| Excel 公式明细 `js/exporter.js` | 只改取数来源：`const results = window._batchResults` → `window.PageBatch.getOrderedBatchResults()`（运行时调用）；排序、公式、样式逻辑全部不动。 |
| 打印报告 `js/print-report.js` | `printReport` 取数改为 `getOrderedBatchResults()`；`buildBatchReportData` 删除人员节按姓名排序与节内按月份排序，改为消费传入顺序。 |

**打印报告的结构特例**：报告版式固定为"按人分节（工资条块）+ 总计"，不做平铺改造。`source` 视图下，节顺序 = 原表首次出现顺序、节内行序 = 原表行序；`grouped` 视图下，节顺序 = 首次出现顺序、节内行序 = 月份升序。这是"跟随当前视图"在该出口的等价落地，不额外增加导出选项。

### 5. 异常兜底

- 缺 `sourceOrder` 的记录（旧缓存、手工构造数据）：按上述回退链处理，不抛错。
- 视图切换不重算；无结果时导出仍按现有提示，不新增空态。
- `getOrderedBatchResults()` 在 `_batchResults` 为空时返回空数组，调用方既有空态判断不变。

## 边界（不做的）

- 不改任何计税公式、累计链、年终奖择优政策判定。
- 不重命名任何公开函数；`window.PageBatch` 导出面只增不减。
- 不改上传/解析/列映射流程，只给解析记录加一个键。
- 不新增导出时的顺序选择项（视图切换即选择）。
- 不重构打印报告的"按人分节"版式。

## 已知行为（非 bug）

`source` 视图平铺时，同一人的多行可能不相邻，累计应发/累计减除/累计税额展示会跳跃。累计链仍按人按月正确计算，税额不受影响；切到 `grouped` 视图即为连续的按人累计链。

## 影响文件

| 文件 | 改动 |
| --- | --- |
| `js/page-batch.js` | 注入 `sourceOrder`；视图状态与 `getOrderedBatchResults()`；切换事件；传排序结果给渲染/导出 |
| `js/batch-calc.js` | `groupPersons` 改首次出现顺序；新增纯函数 `orderBatchResults` |
| `js/batch-view.js` | `renderBatchResults` 双视图分支 |
| `js/batch-export.js` | 删除 CSV 内部排序，取数走统一入口 |
| `js/exporter.js` | 仅改 Excel 明细取数来源，排序/公式/样式不动 |
| `js/print-report.js` | 打印取数走统一入口，删除二次排序 |
| `index.html` | 结果区增加视图切换控件（沿用现有按钮样式） |
| `tests/run.js` | 无需改加载清单（新函数在已加载模块内） |
| `js/self-tests.js` | 新增批量顺序断言 |

## 测试与验收

在 `node tests/run.js` 现有 230 项基础上新增：

1. 乱序 + 多人 + 多月样本，`source` 视图顺序严格等于解析索引顺序。
2. 两种视图下每行 `currentTax` / `postTax` 逐行一致——证明排序不影响计税。
3. `grouped` 视图人员块顺序 = 首次出现顺序，块内月份升序。
4. `sourceOrder` 缺失时回退 `sourceRowIndex` 不丢行、不错位。
5. CSV 导出顺序与当前视图一致；打印报告人员节顺序与当前视图一致。
6. 回归门全绿（230 → 约 235 项）。

浏览器侧验证按既有口径：视图切换后结果区重渲染、税额不变、CSV/Excel/打印顺序跟随当前视图。

## 实施记录（2026-12-14）

已实施并验收通过：

- 改动：`batch-calc.js`（`groupPersons` 改首次出现顺序 + 新增 `orderBatchResults`/`sourceOrderOf`）、`page-batch.js`（注入 `sourceOrder`、视图状态、统一取数口、编排顺序）、`batch-view.js`（双视图复用同一套表格渲染）、`batch-export.js` / `exporter.js` / `print-report.js`（三个出口改走统一取数口，删除二次排序）、`self-tests.js`（新增 9 条断言）。
- 回归门：`node tests/run.js` 316 → **319/319 全绿**，`NODE_EXIT=0`。新增断言覆盖纯排序、首次出现顺序、缺键回退、端到端视图切换税额一致。
- **实施偏差**：视图切换控件放在 `batch-view.js` 动态生成的 `#batch-result` 内容里，`index.html` 零改动——该容器本就是空壳，所有按钮由 JS 渲染，静态加控件不符合现有结构。
- **未验证项**：本机 agent-browser daemon 冲突，无法做真实浏览器 UI 冒烟。需用户硬刷新后手动确认：两个视图按钮可点、切换后税额不变、四个出口顺序跟随当前视图。
- 残留排序核查：仅剩 `page-batch.js` 计税链的月份排序（累计必需）与报告抬头月份区间计算，四个出口无二次重排。
