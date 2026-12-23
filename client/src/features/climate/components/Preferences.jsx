import { useId } from 'react'
import { Field } from '../../../ui/index.jsx'

export const defaultPreferences = { comfortLowerC: 18, comfortUpperC: 24, sensitivity: 'neutral', activity: 'rest', exposure: 'outdoor' }

export function Preferences({ value, onChange }) {
  const id = useId()
  const set = (key, next) => onChange({ ...value, [key]: next })
  const invalid = value.comfortUpperC <= value.comfortLowerC
  return <details open={invalid || undefined}>
    <summary>Comfort preferences <span className="climate-muted">{value.comfortLowerC}–{value.comfortUpperC} °C</span></summary>
    <div className="stack">
    <p className="climate-muted">The default 18–24 °C band is a design assumption, not a physiological rule. Adjust it to you.</p>
    <div className="climate-grid">
      <Field label="Comfortable from (°C)" id={id + '-low'} error={invalid ? 'Must be below the upper limit.' : null}>
        <input id={id + '-low'} type="number" min={-30} max={40} step={1} value={value.comfortLowerC}
          aria-invalid={invalid} onChange={event => set('comfortLowerC', Number(event.target.value))} /></Field>
      <Field label="Comfortable up to (°C)" id={id + '-high'}>
        <input id={id + '-high'} type="number" min={-25} max={45} step={1} value={value.comfortUpperC}
          onChange={event => set('comfortUpperC', Number(event.target.value))} /></Field>
      <Field label="I usually feel" id={id + '-sens'}><select id={id + '-sens'} value={value.sensitivity} onChange={event => set('sensitivity', event.target.value)}>
        <option value="neutral">Neutral</option><option value="runs-cold">Cold easily</option><option value="runs-warm">Warm easily</option></select></Field>
      <Field label="Activity" id={id + '-act'}><select id={id + '-act'} value={value.activity} onChange={event => set('activity', event.target.value)}>
        <option value="rest">Mostly still</option><option value="walking">Walking</option><option value="active">Active</option></select></Field>
      <Field label="Setting" id={id + '-exp'}><select id={id + '-exp'} value={value.exposure} onChange={event => set('exposure', event.target.value)}>
        <option value="outdoor">Outdoors</option><option value="indoor">Mostly indoors</option></select></Field>
    </div>
    </div>
  </details>
}

export const validPreferences = value => value.comfortUpperC > value.comfortLowerC
