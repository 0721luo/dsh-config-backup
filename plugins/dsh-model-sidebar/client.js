/**
 * Model selection as a second column inside the right sidebar.
 *
 * The panel is a tab type in the right sidebar's own tab system (kind `model`),
 * so the "second sidebar" is the sidebar's native second pane: opening the model
 * panel runs the sidebar's own split, then lands the model page in the new pane.
 * Whatever the column already showed stays in the left pane while the model
 * column sits beside it, with its own chip, divider, drag and persisted layout —
 * no custom nesting layout, and nothing outside this package's own DOM.
 *
 * Data and submission come from the shipped model-selection service
 * (`ctx.modelDirectories`), the same per-session directory the composer seat and
 * the `/model` popup use, so a switch made here is what those show next. This
 * package owns presentation only; it never folds session events or talks to the
 * LLM itself.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-model-sidebar',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Package identity; also the tab implementation id and the slot registration key. */
    const PKG = '@local/dsh-model-sidebar'
    /** Locale namespace owned by this package. */
    const NS = 'modelSidebar'
    /** Page type opened for the model column. */
    const KIND = 'model'
    /** Search appears past this many selectable models, matching the composer's rule. */
    const SEARCH_THRESHOLD = 4

    /** Simplified Chinese dictionary (key-set source of truth). */
    const zh = {
      'tab.title': '模型',
      'guide.title': '模型选择',
      'guide.description': '在右侧开一栏选模型与推理等级',
      'header.open': '打开模型栏',
      'panel.aria': '模型选择',
      'provider.account': 'DeepSeek 账号',
      'search.placeholder': '搜索模型…',
      'search.clear': '清除搜索',
      'search.empty': '没有匹配的模型。',
      'empty.models': '暂无可用模型',
      'empty.efforts': '当前模型未提供推理等级。',
      'section.effort': '推理等级',
      'effort.providerDefault': '默认',
      'status.loading': '正在加载模型…',
      'status.unavailable': '此会话不支持在这里选择模型。',
      'error.action': '操作失败：{message}',
      'error.sessionInUse': '当前会话已被占用，可能是其他正在运行的 DSH 导致的（如其他 dsh web、桌面端），请退出其他正在运行的 DSH 后重试。',
      'warning.groupLoad': '{name} 加载失败：{message}',
      'retry': '重试',
    }

    /** English dictionary, complete against the Chinese key set. */
    const en = {
      'tab.title': 'Models',
      'guide.title': 'Model selection',
      'guide.description': 'Open a column to pick the model and reasoning effort',
      'header.open': 'Open model column',
      'panel.aria': 'Model selection',
      'provider.account': 'DeepSeek Account',
      'search.placeholder': 'Search models…',
      'search.clear': 'Clear search',
      'search.empty': 'No matching models.',
      'empty.models': 'No models available',
      'empty.efforts': 'This model provides no reasoning effort levels.',
      'section.effort': 'Effort',
      'effort.providerDefault': 'Default',
      'status.loading': 'Loading models…',
      'status.unavailable': 'This session cannot select a model here.',
      'error.action': 'Operation failed: {message}',
      'error.sessionInUse': 'This session is already in use, possibly by another running DSH instance (such as dsh web or the desktop app). Quit other running DSH instances and try again.',
      'warning.groupLoad': '{name} failed to load: {message}',
      'retry': 'Retry',
    }

    /** Rejected-selection text for one Remote failure. */
    function failureText(t, error) {      return error.code === 'session/writer-held'
        ? t('error.sessionInUse')
        : t('error.action', { message: `${error.code}: ${error.message}` })
    }

    /** Account and official providers first, every other relative order preserved. */
    function orderGroups(groups) {
      const rank = id => (id === 'deepseek-account' ? 0 : id === 'deepseek-official' ? 1 : 2)
      return groups.slice().sort((left, right) => rank(left.id) - rank(right.id))
    }

    /** Rank models by the query: prefix matches first, then earliest match, then catalog order. */
    function rankModels(models, query) {
      const needle = query.trim().toLowerCase()
      if (needle === '') return models.slice()
      const scored = []
      for (let index = 0; index < models.length; index += 1) {
        const at = models[index].name.toLowerCase().indexOf(needle)
        if (at < 0) continue
        scored.push({ model: models[index], at, prefix: at === 0 ? 0 : 1, index })
      }
      scored.sort((left, right) => left.prefix - right.prefix || left.at - right.at || left.index - right.index)
      return scored.map(entry => entry.model)
    }

    /** Directory value used where no session directory exists, such as an addressed subagent session. */
    const UNAVAILABLE_STATE = {
      current: null, routable: null, groups: [], failures: [], status: 'ready', pending: null, error: null,
    }

    /** A store that never publishes, so the panel renders its notice without a directory. */
    const UNAVAILABLE_STORE = {
      getSnapshot: () => UNAVAILABLE_STATE,
      subscribe: () => () => {},
    }

    /** The model-column glyph, shared by the guide card and the header control. */
    function ModelGlyph(props) {
      const size = props && typeof props.size === 'number' ? props.size : 22
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 36 36',
        fill: 'none',
        className: props && props.className,
        'aria-hidden': true,
        focusable: 'false',
      },
      h('rect', { x: 5, y: 7, width: 26, height: 22, rx: 4.5, stroke: 'currentColor', strokeWidth: 2 }),
      h('path', { d: 'M11.5 15h13M11.5 21h7.5', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' }))
    }

    /** The selected row's check mark. */
    function CheckGlyph() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true, focusable: 'false' },
        h('path', { d: 'M3 8.5l3.2 3L13 4.5', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    /** The search field's clear control glyph. */
    function ClearGlyph() {
      return h('svg', { width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true, focusable: 'false' },
        h('path', { d: 'M4 4l8 8M12 4l-8 8', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }))
    }

    /** Per-request spinner: the pending selection's progress mark. */
    function Spinner() {
      return h('span', { className: 'dms-spin', 'aria-hidden': true })
    }

    /** One provider group's heading and its model rows. */
    function ProviderGroup({ group, label, current, pending, busy, onPick, renderName }) {
      return h('section', { className: 'dms-group' },
        h('h3', { className: 'dms-group-title' }, label),
        h('div', { className: 'dms-rows', role: 'group', 'aria-label': label },
          group.models.map((model) => {
            const selected = current !== null && current.provider === group.id && current.model === model.id
            const inFlight = pending !== null && pending.provider === group.id && pending.model === model.id
            return h('button', {
              key: `${group.id}/${model.id}`,
              type: 'button',
              className: 'dms-row',
              'aria-pressed': selected ? 'true' : 'false',
              'data-selected': selected ? '' : undefined,
              title: model.description === undefined ? model.name : `${model.name} — ${model.description}`,
              disabled: busy,
              onClick: () => { onPick(group.id, model.id) },
            },
            h('span', { className: 'dms-row-copy' },
              h('span', { className: 'dms-row-name' }, renderName(model, selected)),
              model.description === undefined ? null : h('span', { className: 'dms-row-desc' }, model.description)),
            h('span', { className: 'dms-row-mark' }, inFlight ? h(Spinner) : selected ? h(CheckGlyph) : null))
          })))
    }

    /** The model column's body. */
    function ModelPanel({ available, useDirectory, load, select, resolveText, t }) {
      const state = useDirectory(value => value)
      const [query, setQuery] = React.useState('')
      const [actionError, setActionError] = React.useState(null)

      React.useEffect(() => { load() }, [])

      const groups = React.useMemo(() => orderGroups(state.groups), [state.groups])
      const choices = React.useMemo(() => groups.reduce((total, group) => total + group.models.length, 0), [groups])
      const showSearch = choices > SEARCH_THRESHOLD
      const filtered = React.useMemo(() => groups
        .map(group => ({ id: group.id, name: group.name, models: rankModels(group.models, showSearch ? query : '') }))
        .filter(group => group.models.length > 0), [groups, query, showSearch])

      const current = state.current
      const currentGroup = current === null ? undefined : groups.find(group => group.id === current.provider)
      const currentModel = current === undefined || current === null || currentGroup === undefined
        ? undefined
        : currentGroup.models.find(model => model.id === current.model)
      const reasoning = currentModel === undefined ? undefined : currentModel.reasoning
      const effectiveEffort = current === null ? undefined : current.reasoningEffort ?? reasoning?.defaultEffort
      const busy = state.pending !== null

      const submit = React.useCallback((selection) => {
        setActionError(null)
        Promise.resolve(select(selection)).then((result) => {
          if (result === undefined || result.ok) return
          setActionError(failureText(t, result.error))
        }).catch((error) => {
          setActionError(t('error.action', { message: error instanceof Error ? error.message : String(error) }))
        })
      }, [select, t])

      const pickModel = React.useCallback((provider, model) => {
        if (current !== null && current.provider === provider && current.model === model) return
        submit({ provider, model })
      }, [current, submit])

      const pickEffort = React.useCallback((effort) => {
        if (current === null) return
        if (effectiveEffort === effort) return
        submit({
          provider: current.provider,
          model: current.model,
          ...effort === undefined ? {} : { reasoningEffort: effort },
        })
      }, [current, effectiveEffort, submit])

      const renderName = React.useCallback((model, selected) => {
        const badge = model.badge
        if (badge === undefined) return model.name
        const text = resolveText(badge.text)
        return h(React.Fragment, null,
          model.name,
          h('span', { className: 'dms-badge', 'data-tone': badge.tone, title: text }, text))
      }, [resolveText])

      if (!available) {
        return h('div', { className: 'dms-root', 'data-model-sidebar': '' },
          h('p', { className: 'dms-notice' }, t('status.unavailable')))
      }

      const loading = state.status === 'loading' && groups.length === 0
      const effortChoices = reasoning === undefined
        ? []
        : [
          ...reasoning.defaultEffort === undefined
            ? [{ key: 'provider-default', effort: undefined, label: t('effort.providerDefault') }]
            : [],
          ...reasoning.efforts.map(level => ({ key: `effort:${level.id}`, effort: level.id, label: level.name })),
        ]

      return h('div', {
        className: 'dms-root', 'data-model-sidebar': '', role: 'region', 'aria-label': t('panel.aria'),
      },
      h('div', { className: 'dms-top' },
        showSearch
          ? h('div', { className: 'dms-search' },
            h('input', {
              type: 'text',
              role: 'searchbox',
              className: 'dms-input',
              'aria-label': t('search.placeholder'),
              placeholder: t('search.placeholder'),
              value: query,
              onChange: (event) => { setQuery(event.target.value) },
            }),
            query === ''
              ? null
              : h('button', {
                type: 'button',
                className: 'dms-clear',
                'aria-label': t('search.clear'),
                title: t('search.clear'),
                onClick: () => { setQuery('') },
              }, h(ClearGlyph)))
          : null,
        reasoning === undefined
          ? null
          : h('div', { className: 'dms-effort' },
            h('span', { className: 'dms-effort-label' }, t('section.effort')),
            h('div', { className: 'dms-chips', role: 'group', 'aria-label': t('section.effort') },
              effortChoices.map(choice => h('button', {
                key: choice.key,
                type: 'button',
                className: 'dms-chip',
                'aria-pressed': effectiveEffort === choice.effort ? 'true' : 'false',
                disabled: busy,
                onClick: () => { pickEffort(choice.effort) },
              }, choice.label))))),

      actionError === null
        ? null
        : h('div', { className: 'dms-strip', 'data-tone': 'error', role: 'alert' },
          h('span', { className: 'dms-strip-text' }, actionError)),

      state.error !== null
        ? h('div', { className: 'dms-strip', 'data-tone': 'error', role: 'alert' },
          h('span', { className: 'dms-strip-text' }, t('error.action', { message: state.error })),
          h('button', { type: 'button', className: 'dms-link', onClick: () => { load() } }, t('retry')))
        : null,

      state.failures.map(failure => h('div', { className: 'dms-strip', 'data-tone': 'warn', key: failure.id },
        h('span', { className: 'dms-strip-text' }, t('warning.groupLoad', {
          name: failure.id === 'deepseek-account' ? t('provider.account') : failure.name,
          message: failure.message,
        })),
        h('button', { type: 'button', className: 'dms-link', onClick: () => { load() } }, t('retry')))),

      h('div', { className: 'dms-scroll' },
        loading
          ? h('p', { className: 'dms-notice', role: 'status' }, t('status.loading'))
          : filtered.length === 0
            ? h('p', { className: 'dms-notice', role: 'status' }, t(choices === 0 ? 'empty.models' : 'search.empty'))
            : filtered.map(group => h(ProviderGroup, {
              key: group.id,
              group,
              label: group.id === 'deepseek-account' ? t('provider.account') : group.name,
              current,
              pending: state.pending,
              busy,
              onPick: pickModel,
              renderName,
            }))),

      reasoning !== undefined && effortChoices.length === 0
        ? h('p', { className: 'dms-notice dms-foot' }, t('empty.efforts'))
        : null)
    }

    /** The guide card that opens the model column beside the current one. */
    function GuideCard({ title, description, kind, openColumn }) {
      return h('button', {
        type: 'button',
        className: 'dms-guide-entry',
        'data-sidebar-right-guide-entry': kind,
        'aria-label': description === undefined ? title : `${title}. ${description}`,
        onClick: () => { openColumn() },
      },
      h('span', { className: 'dms-guide-icon', 'aria-hidden': true },
        h(ModelGlyph, { size: description === undefined ? 22 : 26 })),
      h('span', { className: 'dms-guide-text' },
        h('span', { className: 'dms-guide-title' }, title),
        description === undefined ? null : h('span', { className: 'dms-guide-desc' }, description)))
    }

    /** The session header control that opens, or reveals, the model column. */
    function HeaderButton({ open, t }) {
      return h('button', {
        type: 'button',
        className: 'dms-header-button',
        'aria-label': t('header.open'),
        title: t('header.open'),
        onClick: () => { open() },
      }, h(ModelGlyph, { size: 16 }))
    }

    /** The panel's stylesheet: host theme tokens only, each with a literal fallback for renamed tokens. */
    const CSS = `
.dms-root{display:flex;flex-direction:column;box-sizing:border-box;width:100%;height:100%;min-width:0;min-height:0;color:var(--dsw-alias-label-primary);font:inherit}
.dms-top{display:flex;flex:none;flex-direction:column;gap:10px;padding:10px 12px 8px}
.dms-search{position:relative;display:flex;align-items:center}
.dms-input{box-sizing:border-box;width:100%;height:30px;padding:0 28px 0 10px;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:var(--dsw-radius-md,8px);outline:none}
.dms-input::placeholder{color:var(--dsw-alias-label-secondary)}
.dms-input:focus-visible{border-color:var(--dsw-alias-brand-primary)}
.dms-clear{position:absolute;right:4px;display:flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0;color:var(--dsw-alias-label-secondary);background:transparent;border:none;border-radius:var(--dsw-radius-sm,6px);cursor:pointer}
.dms-clear:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}
.dms-effort{display:flex;flex-direction:column;gap:6px}
.dms-effort-label{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.4}
.dms-chips{display:flex;flex-wrap:wrap;gap:6px}
.dms-chip{min-height:26px;padding:3px 10px;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1.4;background:transparent;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;cursor:pointer}
.dms-chip:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}
.dms-chip[aria-pressed='true']{color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 55%,transparent)}
.dms-chip:disabled{opacity:.55;cursor:default}
.dms-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:0 8px 12px}
.dms-group-title{margin:8px 0 2px;padding:0 6px;color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:500;line-height:1.6}
.dms-rows{display:flex;flex-direction:column;gap:1px}
.dms-row{display:flex;align-items:center;gap:8px;box-sizing:border-box;width:100%;min-height:32px;padding:6px 8px;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;text-align:left;background:transparent;border:none;border-radius:var(--dsw-radius-md,8px);cursor:pointer}
.dms-row:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.dms-row[data-selected]{background:var(--dsw-alias-bg-layer-2)}
.dms-row:disabled{opacity:.6;cursor:default}
.dms-row:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.dms-row-copy{display:flex;flex:1 1 auto;flex-direction:column;gap:1px;min-width:0}
.dms-row-name{overflow:hidden;font-size:13px;line-height:1.45;white-space:nowrap;text-overflow:ellipsis}
.dms-row-desc{overflow:hidden;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.4;white-space:nowrap;text-overflow:ellipsis}
.dms-row-mark{display:flex;flex:none;align-items:center;justify-content:center;width:16px;height:16px;color:var(--dsw-alias-brand-primary)}
.dms-badge{display:inline-block;margin-left:6px;padding:0 5px;color:var(--dsw-alias-label-secondary);font-size:10px;line-height:16px;vertical-align:1px;border:1px solid var(--dsw-alias-border-l1);border-radius:4px}
.dms-badge[data-tone='info']{color:var(--dsw-alias-brand-primary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,transparent)}
.dms-badge[data-tone='success']{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 45%,transparent)}
.dms-badge[data-tone='warn']{color:var(--dsw-alias-state-warn-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 45%,transparent)}
.dms-badge[data-tone='error']{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent)}
.dms-notice{margin:0;padding:14px 12px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5}
.dms-foot{padding-top:0}
.dms-strip{display:flex;flex:none;align-items:flex-start;gap:8px;margin:0 12px 6px;padding:8px 10px;font-size:12px;line-height:1.45;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md,8px)}
.dms-strip[data-tone='error']{color:var(--dsw-alias-state-error-primary)}
.dms-strip[data-tone='warn']{color:var(--dsw-alias-state-warn-primary)}
.dms-strip-text{flex:1 1 auto;min-width:0}
.dms-link{flex:none;padding:0;color:var(--dsw-alias-brand-primary);font:inherit;font-size:12px;background:transparent;border:none;cursor:pointer}
.dms-link:hover{text-decoration:underline}
.dms-spin{display:block;width:12px;height:12px;border:1.5px solid var(--dsw-alias-brand-primary);border-top-color:transparent;border-radius:50%;animation:dms-spin .8s linear infinite}
@keyframes dms-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.dms-spin{animation:none;opacity:.7}}
.dms-guide-entry{display:flex;flex:none;gap:14px;align-items:center;box-sizing:border-box;width:380px;max-width:100%;min-height:56px;padding:14px 20px;color:var(--dsw-alias-label-primary);font:inherit;text-align:left;background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-xl,20px);cursor:pointer}
.dms-guide-entry:hover{background:var(--dsw-alias-bg-layer-2)}
.dms-guide-entry:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.dms-guide-icon{display:flex;flex:none;align-items:center;justify-content:center;width:26px;height:26px;color:var(--dsw-alias-label-secondary)}
.dms-guide-text{display:flex;flex:1 1 auto;flex-direction:column;gap:3px;min-width:0}
.dms-guide-title{overflow:hidden;font-size:14px;line-height:1.4;white-space:nowrap;text-overflow:ellipsis}
.dms-guide-desc{overflow:hidden;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.4;white-space:nowrap;text-overflow:ellipsis}
.dms-header-button{display:inline-flex;flex:none;align-items:center;justify-content:center;width:28px;height:28px;padding:0;color:var(--dsw-alias-label-secondary);line-height:1;background:transparent;border:none;border-radius:var(--dsw-radius-sm,6px);cursor:pointer}
.dms-header-button:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}
.dms-header-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
`

    return {
      /** Required browser services: copy, slot registry, the right Sidebar's faces, and the shared model directory. */
      inject: ['locale', 'slots', 'sidebarRight', 'sidebarRightTabs', 'modelDirectories', 'sessions'],

      /**
       * Register the model column: copy, stylesheet, tab type, body, and the two ways in.
       * @param ctx - client root context.
       */
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'model-sidebar: dictionaries')
        ctx.effect(() => {
          if (typeof document === 'undefined') return () => {}
          const tag = document.createElement('style')
          tag.dataset.plugin = PKG
          tag.dataset.pluginCss = `${PKG}/client.css`
          tag.textContent = CSS
          document.head.appendChild(tag)
          return () => { tag.remove() }
        }, 'model-sidebar: stylesheet')

        /**
         * Open the model column, or reveal the one already open.
         *
         * `split()` is the sidebar's own split control: it respects the product's
         * two-pane budget and the column's room rule, records the gesture, and
         * seeds the new pane. Replacing that seed with the model page keeps the
         * new column to one tab, which is what makes it read as a second column
         * beside the first rather than as another tab in it. When no split is
         * available the panel opens as an ordinary tab in the active pane.
         */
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
          // The split seeds the new pane with the product's default page; the
          // model page takes that slot so the column holds one tab, not two.
          const seeded = ctx.sidebarRight.tabsIn(sessionId).find(tab => !known.has(tab.id))
          ctx.sidebarRight.openTab(KIND, seeded === undefined ? { paneId } : { paneId, replaceTab: seeded.id })
        }

        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: PKG,
          kind: KIND,
          priority: 'extension',
          keepMounted: true,
          title: () => t('tab.title'),
          guide: [{
            id: 'open',
            order: 15,
            title: () => t('guide.title'),
            description: () => t('guide.description'),
            icon: ModelGlyph,
          }],
        }), 'model-sidebar: tab type')

        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: PKG,
          locale: NS,
          inject: (sessionId) => {
            const available = ctx.sessions.subagentAddress(sessionId) === undefined
            let directory
            if (available) {
              try {
                directory = ctx.modelDirectories.directoryFor(sessionId)
              } catch {
                directory = undefined
              }
            }
            const resolveText = text => ctx.locale.resolveText(text)
            if (directory === undefined) {
              return {
                available: false,
                hooks: { directory: UNAVAILABLE_STORE },
                load: () => {},
                select: () => Promise.resolve(undefined),
                resolveText,
              }
            }
            return {
              available,
              hooks: { directory: directory.store },
              load: () => { void directory.load().catch(() => { /* the store carries the failure */ }) },
              select: selection => directory.select(selection),
              resolveText,
            }
          },
        }, ModelPanel)), 'model-sidebar: panel body')

        ctx.effect(() => ctx.slots.inject('sidebar.right.tab.guide.entry', () => ctx.slots.register({
          name: 'sidebar.right.tab.guide.entry',
          key: PKG,
          locale: NS,
          inject: () => ({ openColumn }),
        }, GuideCard)), 'model-sidebar: guide card')

        ctx.effect(() => ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'model-column',
          order: 30,
          locale: NS,
          inject: () => ({ open: openColumn }),
        }, HeaderButton)), 'model-sidebar: header control')
      },
    }
  },
})
