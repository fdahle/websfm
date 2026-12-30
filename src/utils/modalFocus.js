// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// One focus owner for both legacy dialogs and ModalShell, including teleported
// and nested dialogs. Background elements are inert only while a modal is open,
// except layers marked `data-modal-exempt`, which must stay clickable over any
// dialog: app-level ones (the update prompt, hover help popups) and a dialog's own
// popups teleported to <body> (the CRS picker's result list). A dialog may also name
// elements that stay usable beside it, `data-modal-keep="<selector>"`: the progress
// card keeps the 3D view live while a sparse run draws into it, and only that view.
export function installModalFocus(doc = document) {
  const selector = '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]'
  const controls = 'button, input, select, textarea, a[href], [tabindex], [contenteditable="true"]'
  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
  const focusables = (dialog) =>
    [...dialog.querySelectorAll(controls)].filter(
      (el) => !el.disabled && el.tabIndex >= 0 && visible(el) && !el.closest('[inert]'),
    )
  const known = new Map(),
    inert = new Map()
  let top = null,
    keeps = [],
    recheck = 0
  const restoreInert = () => {
    for (const [el, value] of inert) el.inert = value
    inert.clear()
  }
  const focusInitial = (dialog) => {
    const items = focusables(dialog)
    const initial =
      items.find((el) => el.hasAttribute('autofocus')) ??
      items.find((el) =>
        el.matches('.modal-body input, .modal-body select, .modal-body textarea, .modal-footer button'),
      ) ??
      items[0] ??
      dialog
    if (!dialog.hasAttribute('tabindex')) dialog.tabIndex = -1
    initial.focus({ preventScroll: true })
  }
  const layer = (el) => {
    let z = 0
    for (let node = el; node && node !== doc.body; node = node.parentElement) {
      z = Math.max(z, Number.parseInt(getComputedStyle(node).zIndex) || 0)
    }
    return z
  }
  const update = () => {
    const dialogs = [...doc.querySelectorAll(selector)].filter(visible)
    for (const dialog of dialogs) if (!known.has(dialog)) known.set(dialog, doc.activeElement)
    const previous = top
    // Stable order for equal layers; highest overlay is the keyboard owner.
    top = dialogs.sort((a, b) => layer(a) - layer(b)).at(-1) ?? null
    const returnTarget = previous && !dialogs.includes(previous) ? known.get(previous) : null
    for (const dialog of known.keys()) if (!dialogs.includes(dialog)) known.delete(dialog)
    restoreInert()
    const keep = top?.getAttribute('data-modal-keep')
    keeps = keep ? [...doc.querySelectorAll(keep)] : []
    if (top) {
      // Everything off the paths from <body> to the dialog and to each kept element.
      const anchors = [top, ...keeps],
        path = new Set()
      for (const a of anchors) for (let node = a; node && node !== doc.body; node = node.parentElement) path.add(node)
      for (const a of anchors) {
        for (let node = a; node.parentElement && node !== doc.body; node = node.parentElement) {
          for (const sibling of node.parentElement.children) {
            if (path.has(sibling) || inert.has(sibling) || sibling.hasAttribute('data-modal-exempt')) continue
            inert.set(sibling, sibling.inert)
            sibling.inert = true
          }
        }
      }
    }
    if (top !== previous) {
      if (returnTarget?.isConnected && (!top || top.contains(returnTarget)) && visible(returnTarget))
        returnTarget.focus()
      else if (top) focusInitial(top)
    } else if (top && !allowed(doc.activeElement)) {
      // Between a blur and the next focus nothing has focus (activeElement is <body>), and
      // a change to the page then (a help popup closing on blur) must not pull focus back
      // to the dialog's first field: look again once the focus change has finished.
      clearTimeout(recheck)
      recheck = setTimeout(() => {
        if (top && !allowed(doc.activeElement)) focusInitial(top)
      })
    }
  }
  // An exempt popup over the dialog (a pinned help box, the update prompt) keeps the
  // focus it is given, and Tab moves inside it as the browser would.
  const exempt = (node) => !!node?.closest?.('[data-modal-exempt]')
  // Where focus may stay while `top` is open: in it, in an element it keeps, in an exempt
  // popup. Anywhere else (the page behind, or nowhere) it goes back to the dialog; a
  // change to the page (a log line, a progress tick) must not pull it out of a kept view,
  // where Space would then press the dialog's Cancel.
  const allowed = (node) =>
    !!node && node !== doc.body && (top.contains(node) || keeps.some((k) => k.contains(node)) || exempt(node))
  const onKey = (event) => {
    if (!top || event.key !== 'Tab' || exempt(doc.activeElement)) return
    const items = focusables(top)
    const index = items.indexOf(doc.activeElement)
    if (!items.length) {
      event.preventDefault()
      top.focus()
      return
    }
    if (event.shiftKey ? index <= 0 : index < 0 || index === items.length - 1) {
      event.preventDefault()
      items[event.shiftKey ? items.length - 1 : 0].focus()
    }
  }
  const onFocus = (event) => {
    if (top && !allowed(event.target)) focusInitial(top)
  }
  const observer = new MutationObserver(update)
  observer.observe(doc.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['hidden', 'aria-modal', 'data-modal-keep'],
  })
  doc.addEventListener('keydown', onKey, true)
  doc.addEventListener('focusin', onFocus, true)
  update()
  return () => {
    observer.disconnect()
    clearTimeout(recheck)
    restoreInert()
    doc.removeEventListener('keydown', onKey, true)
    doc.removeEventListener('focusin', onFocus, true)
  }
}
