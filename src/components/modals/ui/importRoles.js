// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

/* Sizing for the per-column role <select> of the tabular import dialogs
   (ColumnMappingTable.vue, used by CameraImportModal and GcpImportModal) — the JS
   half of its `.role-select` rule.

   The preview table sizes each column from its data cells ("3.14", "1"), which
   are far narrower than a role label ("Image X accuracy (px)"), so a select at
   width:100% clips whatever the user just picked. Reserve room for the SELECTED
   label only: the column grows with the choice, instead of every column being
   padded out to the widest option in the list. */
import { tx } from '../../../composables/useI18n.js'

/** @param {string} roleId @param {{id:string,label:string}[]} options */
export function roleSelectStyle(roleId, options) {
  const label = tx(options.find((o) => o.id === roleId)?.label ?? '')
  // ch is generous for a proportional font, and this is only a floor.
  // +34px ≈ horizontal padding + borders + the dropdown arrow.
  return { minWidth: `calc(${Math.max(label.length, 6)}ch + 34px)` }
}
