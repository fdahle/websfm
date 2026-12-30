// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// A workflow block's settings in the user's words: the Workflow Builder shows them, and
// Rebuild Outdated names the ones a step runs with. The names are in
// core/i18n/<lang>/workflowBuilder.js; the core table's English stands in where the
// catalogue has none.
import { GATE_METRIC_BY_ID } from '../core/workflowGate.js'
import { t, tOr } from './useI18n.js'

export const optionValue = (o) => (o && typeof o === 'object' ? o.value : o)
const optionLabel = (o) => (o && typeof o === 'object' ? o.label : String(o))
const unitLabel = (unit) => (unit === 'CRS units' ? t('workflowBuilder.crsUnits') : unit)
export const metricLabel = (id) => tOr(`workflowBuilder.metric.${id}`, GATE_METRIC_BY_ID.get(id)?.label ?? id)

/** A field's name; the same key may be named differently in one block (`fieldIn`). */
export const fieldLabel = (type, field) =>
  tOr(`workflowBuilder.fieldIn.${type}.${field.key}`, tOr(`workflowBuilder.field.${field.key}`, field.label))

export function optionText(field, option) {
  const value = optionValue(option)
  if (field.key === 'metric') {
    const unit = GATE_METRIC_BY_ID.get(value)?.unit
    return unit ? `${metricLabel(value)} (${unitLabel(unit)})` : metricLabel(value)
  }
  if (field.key === 'onFail') return tOr(`workflowBuilder.failAction.${value}`, optionLabel(option))
  if (typeof value !== 'string') return optionLabel(option)
  return tOr(`workflowBuilder.optIn.${field.key}.${value}`, tOr(`workflowBuilder.opt.${value}`, optionLabel(option)))
}

export function formatValue(value) {
  if (value === true) return t('workflowBuilder.value.on')
  if (value === false) return t('workflowBuilder.value.off')
  if (Array.isArray(value)) return value.join(', ') || t('workflowBuilder.value.none')
  if (value == null || value === '') return t('workflowBuilder.value.auto')
  if (typeof value === 'number') return t('workflowBuilder.num', { n: value })
  return typeof value === 'string' ? tOr(`workflowBuilder.opt.${value}`, value) : String(value)
}

export function fieldValue(field, value) {
  if (!field.options || value == null || value === '') return formatValue(value)
  if (Array.isArray(value)) return value.map((v) => optionText(field, v)).join(', ') || formatValue(value)
  return optionText(field, field.options.find((o) => optionValue(o) === value) ?? value)
}
