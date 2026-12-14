/* ============================================================
 * tests/run.js — 零依赖 Node 回归门
 * 职责：无浏览器环境按 index.html 顺序加载源文件（子集，不含
 *       page-policy/page-rules/app），执行 TaxTest.runAll() 全部自检
 *       （计税与政策库 + 批量计税流水线 + 导出器组装 + 导出样式规格），任一失败退出码 1。
 * 运行：node tests/run.js（Git Bash / PowerShell 通用）。
 * 维护约定：js/ 源码加载期用到新 DOM API 时在此补桩吸收，不改源码。
 * ============================================================ */
'use strict';

globalThis.window = globalThis;

/** 宽松 element 桩：吸收 page-batch 等模块顶层的事件绑定与 DOM 属性写入 */
function stubEl() {
  return {
    addEventListener() {}, removeEventListener() {},
    classList: { add() {}, remove() {}, toggle() {} },
    style: {}, value: '', checked: false, files: [],
    innerHTML: '', textContent: '', appendChild() {},
    querySelector: () => null, querySelectorAll: () => [],
    add() {}, remove() {}, click() {}
  };
}
globalThis.document = {
  getElementById: () => stubEl(),
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: () => stubEl(),
  addEventListener() {},
  body: stubEl()
};
globalThis.location = { hash: '', href: '' };
/* ui.js 顶层绑定 resize/scroll 监听（window 上），Node 无此 API，补桩吸收 */
globalThis.addEventListener = globalThis.addEventListener || function () {};

/* 按序字面量加载（顺序敏感：数据 → 引擎 → 页面 → 自检；路径相对 tests/） */
require('../tax-policy-data.js');
require('../js/state.js');
require('../js/utils.js');
require('../js/tax-engine.js');
require('../js/policy-library.js');
require('../js/city-picker.js');
require('../js/social-insurance.js');
require('../js/export-style.js');
require('../js/exporter.js');
require('../js/ui.js');
require('../js/page-shared.js');
require('../js/annual-engine.js');
require('../js/page-multi.js');
require('../js/batch-parse.js');
require('../js/batch-calc.js');
require('../js/batch-source.js');
require('../js/batch-view.js');
require('../js/batch-export.js');
require('../js/page-batch.js');
require('../js/page-params.js');
require('../js/page-rules.js');
require('../js/page-annual.js');
require('../js/page-share.js');
require('../js/print-report.js');
require('../js/self-tests.js');

const r = window.TaxTest.runAll();

/* 隐私回归门：自检在用户每次打开页面时自动运行，源码里禁止出现真实身份信息，
   且 runAll() 结束后不得留下任何计算全局数据（2026-12-14 用户报告的数据泄露）。 */
const fs = require('fs');
const path = require('path');
const srcFiles = fs.readdirSync(path.join(__dirname, '..', 'js'))
  .filter(f => f.endsWith('.js') && f !== 'self-tests.js')
  .concat(['self-tests.js']);
const identityLeaks = [];
srcFiles.forEach(f => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');
  // 18 位身份证号：前 6 位地址码首位非 0，第 7-14 位是合法 YYYYMMDD（排除浮点常量误伤）
  const idRe = /\b[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx]\b/g;
  const m = text.match(idRe);
  if (m) identityLeaks.push(`${f}: ${m.slice(0, 3).join(', ')}`);
});
const leftover = ['_batchParsed', '_batchFilename', '_batchResults', '_batchViewMode', '_multiResults', '_colMappingState']
  .filter(k => window[k] != null);
const domLeftover = ['batch-preview', 'batch-result', 'multi-result']
  .filter(id => { const el = document.getElementById(id); return el && el.innerHTML; });
const privacyOk = identityLeaks.length === 0 && leftover.length === 0 && domLeftover.length === 0;
if (!privacyOk) {
  console.error('🧪 隐私回归门失败：');
  if (identityLeaks.length) console.error('  源码含身份证号 → ' + identityLeaks.join(' | '));
  if (leftover.length) console.error('  全局状态未清 → ' + leftover.join(', '));
  if (domLeftover.length) console.error('  DOM 未清 → ' + domLeftover.join(', '));
  process.exit(1);
}
console.log('🧪 隐私回归门：源码无身份信息、自检后状态与 DOM 已清零');

if (r.failed.length) {
  console.error(`🧪 回归门失败：${r.passed}/${r.total}（明细见上方各套件输出）`);
  process.exit(1);
}
console.log(`🧪 回归门全绿：${r.passed}/${r.total}`);
