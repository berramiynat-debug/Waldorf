import { useId } from 'react'

/** One choice from a few. Native radios keep the arrow keys and the group semantics. */
export function Segmented({ label, options, value, onChange, disabled, className = '' }) {
  const name = useId()
  return <div role="radiogroup" aria-label={label} className={'segmented ' + className}>
    {options.map(option => <label key={option.value}>
      <input type="radio" name={name} value={option.value} checked={option.value === value}
        disabled={disabled || option.disabled} onChange={() => onChange(option.value)} />
      <span>{option.label}</span>
    </label>)}
  </div>
}
