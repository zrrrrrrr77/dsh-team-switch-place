/**
 * Team switch on top.
 *
 * The composer model menu renders two rows itself - Model and Reasoning - and
 * appends `conversation.input.model.options` below them, so the Agent Teams row
 * always lands third: right where the pointer enters the menu, one stray click
 * away from turning the team on. This bundle lifts that row above the two
 * built-in rows, in the browser only: no host tools, no prompt text, no session
 * state, and no model request.
 *
 * The row is found structurally rather than by localized copy, so it works in
 * every language and never touches the /model dialog or another plugin's menu:
 *
 * - Up to DSH 0.2.x the row was a switch of its own (`role="switch"`).
 * - From DSH 0.3.x it is an `agent-team` entry (`data-model-menu-pane`) that
 *   opens its settings pane; the row itself is unchanged, only what clicking it
 *   does.
 *
 * Both are moved as they are, inside the parent React rendered them into, so
 * every fiber keeps a valid parent and React's own removeChild still resolves.
 * The menu re-applies the order whenever the portaled menu is mounted again.
 */
window.__ModuleLoader__.load({
  id: 'dsh-team-switch-place',
  factory() {
    const MENU = '[role="menu"]'
    const ROW = 'button[role="menuitem"]'
    const SWITCH = 'button[role="switch"]'
    // The 0.3.x entry: a menuitem that opens the Agent Teams pane.
    const TEAM_PANE = '[data-model-menu-pane="agent-team"]'
    const MARK = 'data-team-switch-place'

    return {
      inject: [],
      apply(ctx) {
        /** Rows this session moved, with the position they came from. */
        const moved = new Map()
        let frame = null
        let observer = null

        /** The row that carries the switch or the Teams entry, under `container`. */
        const teamRowIn = (container) => {
          const toggle = container.querySelector(SWITCH)
          if (toggle !== null) {
            let row = toggle
            while (row !== null && row.parentElement !== container) row = row.parentElement
            if (row !== null) return row
          }
          const entry = container.querySelector(TEAM_PANE)
          if (entry === null) return null
          let row = entry
          while (row !== null && row.parentElement !== container) row = row.parentElement
          return row
        }

        const lift = (surface) => {
          // Only the composer model menu pairs a menuitem row with a Team row;
          // other menus (commands, provider lists) are left untouched.
          const firstRow = surface.querySelector(ROW)
          if (firstRow === null) return
          // Rows may be direct children of the surface or live in a content
          // wrapper; the model row and the Teams row share one parent.
          const container = firstRow.parentElement
          if (container === null) return
          let host = container
          let row = teamRowIn(host)
          if (row === null && host !== surface) {
            // Mixed layout: the built-in rows sit in a wrapper while the slot
            // contribution is a direct child of the surface.
            host = surface
            row = teamRowIn(host)
          }
          if (row === null) return
          // The move stays inside `host`, so React keeps the real DOM parent on
          // its fiber and its own removeChild still resolves.
          if (row !== host.firstElementChild) {
            if (!moved.has(row)) {
              moved.set(row, { parent: host, next: row.nextElementSibling })
            }
            host.insertBefore(row, host.firstElementChild)
          }
          if (row.getAttribute(MARK) === null) row.setAttribute(MARK, '')
        }

        const scan = () => {
          for (const surface of document.querySelectorAll(MENU)) lift(surface)
          // Menus close and remount constantly; forget rows that left the page
          // so this map cannot grow with every open/close cycle.
          for (const [row, origin] of moved) {
            if (!row.isConnected || row.parentElement !== origin.parent) moved.delete(row)
          }
        }

        const schedule = () => {
          if (frame !== null) return
          frame = requestAnimationFrame(() => {
            frame = null
            scan()
          })
        }

        const relevant = (node) => node.nodeType === 1 && (
          node.matches(MENU) || node.matches(SWITCH) || node.matches(TEAM_PANE)
          || node.querySelector(MENU) !== null || node.querySelector(SWITCH) !== null
          || node.querySelector(TEAM_PANE) !== null
        )

        const restore = () => {
          for (const [row, origin] of moved) {
            row.removeAttribute(MARK)
            const { parent, next } = origin
            if (parent === null || !parent.isConnected) continue
            if (row.parentElement !== parent) continue
            const before = next !== null && next.parentElement === parent ? next : null
            parent.insertBefore(row, before)
          }
          moved.clear()
        }

        /**
         * Both menu generations enter on Tab at their first row - which is the
         * Teams row once this bundle lifted it, and the Model row in 0.3.x when
         * nothing is lifted. Land on the reasoning row instead: the last one,
         * where effort lives, so Tab from the trigger keeps meaning "change how
         * hard the model thinks". Shift+Tab still closes, and once focus is
         * inside the menu every key stays the official one.
         */
        const onDocumentKeyDown = (event) => {
          if (event.key !== 'Tab' || event.shiftKey || event.defaultPrevented) return
          // Match the official guard: an IME composition owns the keys.
          if (event.isComposing === true) return
          const active = document.activeElement
          if (active === null || typeof active.getAttribute !== 'function') return
          const controls = active.getAttribute('aria-controls')
          if (controls === null) return
          const surface = document.getElementById(controls)
          // Only menus this bundle reordered; other popups keep their own keys.
          if (surface === null || surface.querySelector(`[${MARK}]`) === null) return
          // The reasoning row sits last; without it (a model that publishes no
          // effort levels) the model row is the only one left.
          const rows = surface.querySelectorAll(ROW)
          const row = rows[rows.length - 1]
          if (row === undefined) return
          event.preventDefault()
          event.stopPropagation()
          row.focus()
        }

        ctx.effect(() => {
          scan()
          observer = new MutationObserver((records) => {
            for (const record of records) {
              for (const node of record.addedNodes) {
                if (relevant(node)) {
                  schedule()
                  return
                }
              }
            }
          })
          observer.observe(document.body, { childList: true, subtree: true })
          document.addEventListener('keydown', onDocumentKeyDown, true)
          return () => {
            document.removeEventListener('keydown', onDocumentKeyDown, true)
            observer?.disconnect()
            observer = null
            if (frame !== null) cancelAnimationFrame(frame)
            frame = null
            restore()
          }
        }, 'client-team-switch-place: reorder model menu rows')
      },
    }
  },
})
