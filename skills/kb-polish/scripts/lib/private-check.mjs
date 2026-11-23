/**
 * private-check.mjs — frontmatter.private 硬约束
 *
 * frontmatter.private: true 表示该文章仅供个人阅读，**禁止发布**。
 * 这是用户**主观意图**标记，与平台规则（可被 KB_POLISH_FORCE=1 绕过）不同 —— FORCE 不可绕过。
 *
 * 用法：
 *   import { checkPrivateBlock } from "./lib/private-check.mjs";
 *   checkPrivateBlock(data);  // data.private === true → process.exit(4)
 *
 * 退出码：4（与 CONVENTIONS.md 退出码表一致："凭证缺失/无效"）—— 这里复用 4 表示"用户显式拒绝发布"
 *
 * 设计：作为独立模块，避免 polish.mjs 顶层副作用影响测试
 */

export function checkPrivateBlock(data) {
  if (data?.private === true) {
    console.error(`\n✗ 拒绝发布：frontmatter.private: true`);
    console.error(`  该文章标记为私人阅读，禁止发布到任何平台。`);
    console.error(`  如需发布，请删除 frontmatter.private 字段或设为 false。`);
    console.error(`  （注：此约束不可被 KB_POLISH_FORCE=1 绕过——private 是用户意图，不是平台规则）`);
    process.exit(4);
  }
}
