export const STEPS = ['photo', 'scale', 'scan', 'review', 'score', 'report']
export const STEP_NAMES = { photo: 'Photo', scale: 'Scale', scan: 'Scan', review: 'Review', score: 'Score', report: 'Report' }

/** Where the inspection stands. items: { [step]: { detail, done, open } } */
export function Steps({ items, step, onStep }) {
  return <nav aria-label="Inspection steps"><ol className="lt-steps">{STEPS.map(name => {
    const { detail, done, open } = items[name]
    return <li key={name}><button type="button" aria-current={step === name ? 'step' : undefined} disabled={!open}
      className={done ? 'lt-step-done' : undefined} onClick={() => onStep(name)}>
      <span className="lt-step-name">{STEP_NAMES[name]}</span>{' '}<span className="lt-step-detail">{detail}</span></button></li>
  })}</ol></nav>
}
