/**
 * Archived-conversation visibility toggle for the left sidebar.
 *
 * The shipped sidebar already owns a three-way archived filter (Hide archived /
 * All conversations / Archived only), but it sits two levels deep in the
 * view-options menu, and the archive notice's "filter archived sessions" action
 * silently flips it to "show". That makes "why is my archived conversation still
 * in the list?" a recurring surprise. This package puts one always-visible
 * control in the sidebar foot that reads and writes the SAME filter, so there is
 * still exactly one source of truth and nothing is duplicated.
 *
 * The filter lives in ui-workspace's persisted browser view store
 * (`dsh.workspace.view.v5`). ui-workspace publishes that store instance on its
 * `sidebar.workspaces` entry and makes `create()` return the singleton it already
 * built, so resolving that entry hands this package the live instance instead of
 * a second copy. Only `setArchivedFilter` is ever called: the archive set, the
 * session logs, and the row ordering are untouched.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-archive-toggle',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Package identity; also the stylesheet marker. */
    const PKG = '@local/dsh-archive-toggle'
    /** Locale namespace owned by this package. */
    const NS = 'archiveToggle'
    /** Slot this package fills, and its entry id. */
    const SLOT = 'sidebar.footer.action'
    const ENTRY_ID = 'archive-toggle'
    /** The slot whose entry publishes the view store this control drives. */
    const VIEW_SLOT = 'sidebar.workspaces'

    /** Shared snapshot used before any view store is reachable. */
    const NO_VIEW = Object.freeze({ archivedFilter: 'default' })

    /** Simplified Chinese dictionary (key-set source of truth). */
    const zh = {
      'action.show': '显示归档',
      'action.hide': '隐藏归档',
      'hint.hidden': '已归档对话当前隐藏，点击显示',
      'hint.shown': '已归档对话当前显示，点击隐藏',
    }

    /** English dictionary, complete against the Chinese key set. */
    const en = {
      'action.show': 'Show archived',
      'action.hide': 'Hide archived',
      'hint.hidden': 'Archived conversations are hidden. Click to show them.',
      'hint.shown': 'Archived conversations are shown. Click to hide them.',
    }

    /**
     * Attach to ui-workspace's live view store through its own slot entry.
     * @param ctx - client root context.
     * @returns the observable view, its current filter, and the one write used.
     */
    function createViewBridge(ctx) {
      /** Attached store instance and its subscription, when reachable. */
      let current
      const listeners = new Set()
      // Deferred so a subscription pass never re-enters the component
      // synchronously; React re-reads the snapshot on the next microtask.
      const notify = () => {
        queueMicrotask(() => {
          for (const listener of [...listeners]) {
            try {
              listener()
            } catch (error) {
              console.error('[archive-toggle] subscriber failed:', error)
            }
          }
        })
      }

      /** Warn once per apply when the shipped view store cannot be reached. */
      let warned = false

      /** Re-resolve the store handle from the slot entry; idempotent. */
      const attach = () => {
        // `store` is a TOP-LEVEL StoredEntry field (it rides beside `inject`
        // and `locale`); `entry.options` holds only key/id/order/label/priority.
        const entry = ctx.slots.entries(VIEW_SLOT).find(candidate => candidate.store !== undefined)
        if (entry === undefined) {
          if (!warned) {
            warned = true
            console.warn(`[archive-toggle] no store-publishing entry in "${VIEW_SLOT}"; the archived filter is unreachable`)
          }
          return
        }
        // ui-workspace overrides create() to return the instance it already
        // built, so this is the very store the sidebar renders from.
        const instance = entry.store.create()
        if (current?.instance === instance) return
        current?.unsubscribe()
        current = { instance, unsubscribe: instance.subscribe(notify) }
        notify()
      }

      const source = {
        getSnapshot: () => (current === undefined ? NO_VIEW : (current.instance.getSnapshot() ?? NO_VIEW)),
        subscribe: (listener) => {
          // Attach before joining: attach() may notify, and this listener must
          // not be called back in the middle of React's subscription pass.
          attach()
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
      }

      return {
        source,
        /**
         * Swap hidden and shown. Resolve the store again on every click: a click
         * is the one moment the entry must be present, and re-resolving keeps the
         * control working after a ui-workspace reload without a page refresh.
         * @returns true when a write was made.
         */
        toggle: () => {
          if (current === undefined) attach()
          if (current === undefined) return false
          current.instance.actions.setArchivedFilter(
            (current.instance.getSnapshot()?.archivedFilter ?? 'default') === 'default' ? 'show' : 'default',
          )
          return true
        },
        /**
         * Attach now, and again whenever the entry re-declares, so the button is
         * live on its first render instead of waiting for a later subscription.
         */
        start: () => {
          attach()
          return ctx.slots.subscribe(VIEW_SLOT, attach)
        },
        dispose: () => {
          current?.unsubscribe()
          current = undefined
          listeners.clear()
        },
      }
    }

    /** The archive box both states share: lid, body, and handle. */
    function ArchiveBox() {
      return h(React.Fragment, null,
        h('rect', { x: 3.4, y: 3.9, width: 13.2, height: 3.3, rx: 1.1 }),
        h('path', { d: 'M4.9 7.2v6.4a2 2 0 0 0 2 2h6.2a2 2 0 0 0 2-2V7.2' }),
        h('path', { d: 'M8.2 10.9h3.6' }))
    }

    /**
     * State glyph: a struck archive box while archived rows are hidden, the same
     * box with a filled marker while they are mixed into the list.
     * @param props - `shown` selects the state, `size` the square edge.
     * @returns the inline SVG.
     */
    function ArchiveMark({ shown, size }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 20 20',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
      },
      h(ArchiveBox),
      shown
        ? h('circle', { cx: 15.2, cy: 14.4, r: 2.6, fill: 'currentColor', stroke: 'none' })
        : h('path', { d: 'M4.3 16.6 15.7 3.4' }))
    }

    /** The sidebar-foot control: one click flips the archived filter. */
    function ArchiveToggle({ wide, t, view }) {
      const snapshot = React.useSyncExternalStore(
        view.source.subscribe, view.source.getSnapshot, view.source.getSnapshot,
      )
      const shown = (snapshot?.archivedFilter ?? 'default') !== 'default'
      const label = t(shown ? 'action.hide' : 'action.show')
      return h('div', { className: 'atg-root', 'data-rail': wide ? undefined : '' },
        h('button', {
          type: 'button',
          className: 'atg-button',
          'data-archived-shown': shown ? '' : undefined,
          'aria-pressed': shown ? 'true' : 'false',
          'aria-label': label,
          title: t(shown ? 'hint.shown' : 'hint.hidden'),
          // Never disabled: a disabled control both hides the failure and blocks
          // the one action that could recover it. toggle() re-resolves the store
          // on click, so a late entry is picked up rather than locking the button.
          onClick: () => {
            if (!view.toggle()) console.warn('[archive-toggle] archived filter unreachable; click ignored')
          },
        },
        h('span', { className: 'atg-icon' }, h(ArchiveMark, { shown, size: wide ? 16 : 18 })),
        wide ? h('span', { className: 'atg-label' }, label) : null))
    }

    /** Host theme tokens only, each with a literal fallback for renamed tokens. */
    const CSS = `
.atg-root{display:flex;align-items:center;width:100%;min-width:0}
.atg-button{display:inline-flex;align-items:center;gap:8px;box-sizing:border-box;width:100%;height:42px;margin:0;padding:0 10px 0 8px;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:14px;line-height:1.2;text-align:left;background:transparent;border:none;border-radius:12px;cursor:pointer}
.atg-root[data-rail] .atg-button{justify-content:center;padding:0}
.atg-button:hover{background:var(--dsw-alias-interactive-bg-hover,#0000000d)}
.atg-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#247bbf);outline-offset:-2px}
.atg-icon{display:inline-flex;flex:none;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary,#00000073)}
.atg-button[data-archived-shown] .atg-icon{color:var(--dsw-alias-brand-primary,#247bbf)}
.atg-label{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.atg-button[data-archived-shown] .atg-label{color:var(--dsw-alias-brand-primary,#247bbf)}
`

    return {
      /** Browser services this package uses: the slot registry and the copy face. */
      inject: ['slots', 'locale'],

      /**
       * Register the toggle once the sidebar foot slot is declared.
       * @param ctx - client root context.
       */
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'archive-toggle: dictionaries')
        ctx.effect(() => {
          if (typeof document === 'undefined') return () => {}
          const tag = document.createElement('style')
          tag.dataset.plugin = PKG
          tag.dataset.pluginCss = `${PKG}/client.css`
          tag.textContent = CSS
          document.head.appendChild(tag)
          return () => { tag.remove() }
        }, 'archive-toggle: stylesheet')

        const view = createViewBridge(ctx)
        ctx.effect(() => view.start(), 'archive-toggle: view store')

        ctx.slots.inject(SLOT, () => ctx.slots.register({
          name: SLOT,
          id: ENTRY_ID,
          order: 0,
          locale: NS,
          inject: () => ({ view }),
        }, ArchiveToggle))
      },
    }
  },
})
