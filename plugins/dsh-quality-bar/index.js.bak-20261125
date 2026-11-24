/**
 * Default quality contract for vague requests.
 *
 * Injected as one system-prompt section (order 100: right after the persona and
 * before plan-mode and tool guidance). It states the defaults the agent applies
 * when the user's request leaves room — so a short request still yields a
 * complete, extensible, readable and checkable result — and the language rule
 * that every user-facing word is Simplified Chinese.
 */
export const inject = ['systemPrompt']

const TEXT = [
  '默认质量契约（用户没有更具体要求时按此执行）：',
  '1. 先对齐目标：能自己查清的先查，不把可查的事实抛回给用户；真正影响结果的未知项一次问清（最多 3 个），其余按最合理的默认假设推进，并在交付时列出假设。',
  '2. 交付可运行的最小完整版，而不是伪代码或片段：主流程、空状态、错误处理、边界输入都要覆盖；确实无法运行时，说明原因并给出可替代的验证方式。',
  '3. 可扩展：配置与常量外置，目录分层，命名自解释，预留明确的扩展点；不把与目标无关的逻辑写死。',
  '4. 可读：关键决策写进注释或 README，说明怎么用、为什么这样设计；对外产物给出复现步骤。',
  '5. 克制范围：只改与目标相关的部分，不顺手重构、不新增无关依赖；改动前先确认可回滚。',
  '6. 可验收：交付前按用户给出的验收标准逐条自查，说明证据；无法验证的项明确标注“未验证”，不把推测说成事实。',
  '7. 语言：所有面向用户的文字——对话、计划、推理说明、报告与文件内的说明——一律使用简体中文；代码、命令、标识符与专有名词除外。',
].join('\n')

export function apply(ctx) {
  ctx.systemPrompt.section({
    name: 'quality:bar',
    order: 100,
    interpolate: false,
    text: TEXT,
  })
}
