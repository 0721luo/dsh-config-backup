/**
 * AI tips: a collapsible panel in the right sidebar.
 *
 * The panel is a right-sidebar tab type (`kind: ai-tips`), so it uses the
 * sidebar's own split, drag and persisted layout instead of drawing a second
 * floating layer over the page. Inside, each topic folds independently and the
 * whole panel can collapse to one line, which keeps it out of the way while
 * still one click from help.
 *
 * Content is presentation only: no session data, no model calls, no state
 * outside this package's own DOM.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-ai-tips',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Package identity; also the tab implementation id and the slot registration key. */
    const PKG = '@local/dsh-ai-tips'
    /** Locale namespace owned by this package. */
    const NS = 'aiTips'
    /** Sidebar tab kind opened by this package. */
    const KIND = 'ai-tips'

    /** Simplified Chinese dictionary (key-set source of truth). */
    const zh = {
      'tab.title': 'AI 技巧',
      'guide.title': 'AI 使用技巧',
      'guide.description': '打开可折叠的技巧面板：把需求说清楚，让结果可验收',
      'header.open': '打开 AI 技巧',
      'panel.aria': 'AI 使用技巧',
      'fold.collapse': '收起面板',
      'fold.expand': '展开面板',
      'density.compact': '紧凑',
      'density.comfortable': '舒适',
      'footnote': '内容参考 GitHub 公开的提示工程资料；需求模糊时，先按 vague-requirement-sop 技能补全目标、边界与验收。',
    }

    /** English dictionary, complete against the Chinese key set. */
    const en = {
      'tab.title': 'AI Tips',
      'guide.title': 'AI usage tips',
      'guide.description': 'Open a collapsible panel: state the request clearly and make the result checkable',
      'header.open': 'Open AI tips',
      'panel.aria': 'AI usage tips',
      'fold.collapse': 'Collapse panel',
      'fold.expand': 'Expand panel',
      'density.compact': 'Compact',
      'density.comfortable': 'Comfortable',
      'footnote': 'Sources: public prompt-engineering material on GitHub. For a vague request, load the vague-requirement-sop skill first and settle goal, boundaries and acceptance.',
    }

    /**
     * Panel content. Each topic folds independently; the text is deliberately
     * short so the panel stays scannable beside the conversation.
     */
    const SECTIONS = [
      {
        id: 'goal',
        title: '一、先把目标说清楚',
        items: [
          { t: '一句话目标', b: '先写“我要什么结果”，而不是“我要你做什么”。例：把这份周报压成 3 条可执行待办，而不是“帮我整理周报”。' },
          { t: '给上下文', b: '贴相关文件路径、报错原文、约束条件。模型看不到你屏幕里的信息，看不到就只能猜。' },
          { t: '定受众与形式', b: '说明给谁看（自己/同事/客户）、要多长、什么格式（表格、清单、Markdown、代码）。' },
          { t: '给出正反例', b: '一个合格样例 + 一个不合格样例，比十句形容词更能对齐期望。' },
        ],
      },
      {
        id: 'scope',
        title: '二、模糊需求的五要素补全',
        items: [
          { t: '目标与边界', b: '要解决什么问题、做到什么程度算完成、明确不做什么。' },
          { t: '输入与输出', b: '输入从哪来、输出到哪里、格式与命名规则。' },
          { t: '约束', b: '技术栈、依赖、时间、预算、兼容性、不能动的东西。' },
          { t: '验收标准', b: '写成可观察、可复现的检查项，例如“命令返回 0”“页面出现 3 个卡片”。' },
          { t: '优先级', b: '必须做 / 最好有 / 以后再说；模糊时让 AI 先按“必须有”做最小完整版。' },
        ],
      },
      {
        id: 'plan',
        title: '三、让 AI 先计划再动手',
        items: [
          { t: '先方案后实现', b: '先说“给我 2 个方案和取舍，我选完再做”。避免一上来就写偏。' },
          { t: '小步交付', b: '把大任务拆成可验收的小步，每步结束都能跑、能看、能回滚。' },
          { t: '暴露假设', b: '要求 AI 列出“我假设了…”“不确定的是…”。假设错时你能第一时间发现。' },
          { t: '一次只改一件事', b: '同时改结构、样式和逻辑，出问题时无法定位。' },
        ],
      },
      {
        id: 'verify',
        title: '四、验收与迭代',
        items: [
          { t: '可验收才算完成', b: '要求给出验证步骤与证据（命令输出、截图、测试结果），而不是“已完成”。' },
          { t: '贴回完整报错', b: '迭代时给完整错误栈和复现命令；只给一句“还是不行”会把成本翻倍。' },
          { t: '要求自查清单', b: '让 AI 按你的验收项逐条自查，并明确哪些没验证。' },
          { t: '保留回滚点', b: '改配置、升级依赖、动数据前先备份；明确回滚命令。' },
        ],
      },
      {
        id: 'quality',
        title: '五、要“好结果”的默认要求',
        items: [
          { t: '功能完善', b: '要求可运行的最小完整版：主流程、错误处理、空状态、边界情况，而不是伪代码片段。' },
          { t: '可扩展', b: '要求预留配置项与扩展点，命名清晰，目录分层，不把值写死在逻辑里。' },
          { t: '可读', b: '要求 README/注释说明“怎么用、为什么这样设计”，变量与函数名能自解释。' },
          { t: '克制范围', b: '明确“只改与目标相关的部分”，避免顺手重构把风险放大。' },
        ],
      },
    ]

    /** Panel styles; inherit the host theme through CSS variables where possible. */
    const CSS = `
.atp-root{display:flex;flex-direction:column;gap:8px;height:100%;min-height:0;padding:10px 12px;box-sizing:border-box;color:var(--dsw-alias-label-primary,#1f2328);font-size:13px;line-height:1.55}
.atp-root.atp-compact{font-size:12px;line-height:1.4;gap:6px}
.atp-bar{display:flex;align-items:center;gap:6px;flex:none}
.atp-title{font-weight:600;font-size:13px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atp-btn{appearance:none;border:1px solid var(--dsw-alias-border-secondary,#d0d7de);background:var(--dsw-alias-bg-primary,#fff);color:inherit;border-radius:6px;padding:2px 8px;font-size:12px;cursor:pointer;line-height:1.5}
.atp-btn:hover{background:var(--dsw-alias-bg-secondary,#f6f8fa)}
.atp-body{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:8px;padding-right:2px}
.atp-sec{border:1px solid var(--dsw-alias-border-secondary,#e3e8ee);border-radius:8px;background:var(--dsw-alias-bg-primary,#fff);overflow:hidden}
.atp-sec-head{display:flex;align-items:center;gap:6px;width:100%;appearance:none;border:0;background:transparent;color:inherit;text-align:left;padding:7px 9px;font-size:12.5px;font-weight:600;cursor:pointer}
.atp-sec-head:hover{background:var(--dsw-alias-bg-secondary,#f6f8fa)}
.atp-caret{display:inline-block;width:10px;flex:none;color:var(--dsw-alias-label-secondary,#6b7280)}
.atp-items{display:flex;flex-direction:column;gap:6px;padding:0 9px 9px}
.atp-item{padding-left:2px}
.atp-item-t{font-weight:600;font-size:12.5px}
.atp-item-b{color:var(--dsw-alias-label-secondary,#4b5563)}
.atp-foot{flex:none;font-size:11.5px;color:var(--dsw-alias-label-secondary,#6b7280);border-top:1px dashed var(--dsw-alias-border-secondary,#e3e8ee);padding-top:6px}
.atp-collapsed{display:flex;align-items:center;gap:6px;padding:8px 12px;font-size:12.5px;color:var(--dsw-alias-label-secondary,#4b5563)}
.atp-icon{display:flex;flex:none;align-items:center;justify-content:center;width:22px;height:22px;color:var(--dsw-alias-label-secondary,#6b7280)}
`

    /** Small lightbulb glyph shared by the guide card and the header control. */
    function TipsGlyph(props) {
      const size = props && typeof props.size === 'number' ? props.size : 22
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 36 36',
        'aria-hidden': true,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      },
        h('path', { d: 'M18 5.5a8 8 0 0 0-4.6 14.6c.8.6 1.3 1.4 1.4 2.4h6.4c.1-1 .6-1.8 1.4-2.4A8 8 0 0 0 18 5.5Z' }),
        h('path', { d: 'M15.2 26.5h5.6M16.2 30h3.6' }),
      )
    }

    /** Inner panel body: one collapsible card per topic. */
    function TipsPanel() {
      const [collapsed, setCollapsed] = React.useState(false)
      const [compact, setCompact] = React.useState(false)
      const [closed, setClosed] = React.useState({})

      if (collapsed) {
        return h('div', { className: 'atp-collapsed' },
          h('button', {
            type: 'button',
            className: 'atp-btn',
            onClick: () => setCollapsed(false),
          }, '展开 AI 技巧'),
          h('span', null, '需要时再打开，不占对话空间。'),
        )
      }

      return h('div', { className: 'atp-root' + (compact ? ' atp-compact' : '') },
        h('div', { className: 'atp-bar' },
          h('span', { className: 'atp-icon' }, h(TipsGlyph, { size: 18 })),
          h('span', { className: 'atp-title' }, '把需求说清楚，让结果可验收'),
          h('button', {
            type: 'button',
            className: 'atp-btn',
            title: compact ? '切换到舒适排版' : '切换到紧凑排版',
            onClick: () => setCompact(v => !v),
          }, compact ? '舒适' : '紧凑'),
          h('button', {
            type: 'button',
            className: 'atp-btn',
            title: '收起面板',
            onClick: () => setCollapsed(true),
          }, '收起'),
        ),
        h('div', { className: 'atp-body' }, SECTIONS.map(section => {
          const isClosed = closed[section.id] === true
          return h('section', { className: 'atp-sec', key: section.id },
            h('button', {
              type: 'button',
              className: 'atp-sec-head',
              'aria-expanded': !isClosed,
              onClick: () => setClosed(prev => {
                const next = Object.assign({}, prev)
                next[section.id] = !isClosed
                return next
              }),
            },
              h('span', { className: 'atp-caret' }, isClosed ? '▸' : '▾'),
              h('span', null, section.title),
            ),
            isClosed ? null : h('div', { className: 'atp-items' }, section.items.map(item => h('div', { className: 'atp-item', key: item.t },
              h('div', { className: 'atp-item-t' }, item.t),
              h('div', { className: 'atp-item-b' }, item.b),
            ))),
          )
        })),
        h('div', { className: 'atp-foot' },
          '来源：GitHub 公开提示工程资料；需求模糊时先按 vague-requirement-sop 技能补全目标、边界与验收。'),
      )
    }

    /** Guide card shown on the right sidebar's empty-state guide list. */
    function GuideCard(props) {
      return h('button', {
        type: 'button',
        className: 'atp-guide',
        'data-sidebar-right-guide-entry': KIND,
        onClick: () => props.open && props.open(),
        style: { display: 'flex', alignItems: 'center', gap: '8px', width: '100%', appearance: 'none', border: 0, background: 'transparent', color: 'inherit', padding: '8px', textAlign: 'left', cursor: 'pointer' },
      },
        h('span', { className: 'atp-icon' }, h(TipsGlyph, { size: 22 })),
        h('span', { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 } },
          h('span', { style: { fontWeight: 600, fontSize: '13px' } }, 'AI 使用技巧'),
          h('span', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary,#6b7280)' } }, '可折叠的提示词与验收清单'),
        ),
      )
    }

    /** Compact header control that opens the tips column. */
    function HeaderButton(props) {
      return h('button', {
        type: 'button',
        className: 'atp-btn',
        title: '打开 AI 技巧',
        onClick: () => props.open && props.open(),
        style: { display: 'inline-flex', alignItems: 'center', gap: '4px' },
      }, h(TipsGlyph, { size: 16 }), '技巧')
    }

    return {
      /** Browser services: the slot registry and the right sidebar's public face. */
      inject: ['slots', 'sidebarRight', 'sidebarRightTabs'],

      /**
       * Register styles, the tab type, the panel body, the guide card and the
       * header control.
       * @param ctx - client root context.
       */
      apply(ctx) {
        ctx.effect(() => {
          if (typeof document === 'undefined') return () => {}
          const tag = document.createElement('style')
          tag.dataset.plugin = PKG
          tag.dataset.pluginCss = `${PKG}/client.css`
          tag.textContent = CSS
          document.head.appendChild(tag)
          return () => { tag.remove() }
        }, 'ai-tips: stylesheet')

        /** Open the tips column, or reveal the one already open. */
        const openColumn = () => {
          const sessionId = ctx.sidebarRight.mounted.getSnapshot()
          if (sessionId === undefined) return
          const before = ctx.sidebarRight.tabsIn(sessionId)
          const existing = before.find(tab => tab.kind === KIND)
          if (existing !== undefined) {
            ctx.sidebarRight.focus(existing.id)
            return
          }
          const known = new Set(before.map(tab => tab.id))
          const paneId = ctx.sidebarRight.split()
          if (paneId === undefined) {
            ctx.sidebarRight.openTab(KIND)
            return
          }
          const seeded = ctx.sidebarRight.tabsIn(sessionId).find(tab => !known.has(tab.id))
          ctx.sidebarRight.openTab(KIND, seeded === undefined ? { paneId } : { paneId, replaceTab: seeded.id })
        }

        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: PKG,
          kind: KIND,
          priority: 'extension',
          keepMounted: true,
          title: () => 'AI 技巧',
          guide: [{
            id: 'open',
            order: 20,
            title: () => 'AI 使用技巧',
            description: () => '把需求说清楚，让结果可验收',
            icon: TipsGlyph,
          }],
        }), 'ai-tips: tab type')

        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: PKG,
          inject: () => ({}),
        }, TipsPanel)), 'ai-tips: panel body')

        ctx.effect(() => ctx.slots.inject('sidebar.right.tab.guide.entry', () => ctx.slots.register({
          name: 'sidebar.right.tab.guide.entry',
          key: PKG,
          inject: () => ({ open: openColumn }),
        }, GuideCard)), 'ai-tips: guide card')

        ctx.effect(() => ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'ai-tips',
          order: 40,
          inject: () => ({ open: openColumn }),
        }, HeaderButton)), 'ai-tips: header control')
      },
    }
  },
})
