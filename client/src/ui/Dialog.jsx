import { useEffect, useId, useRef } from 'react'
import { Button } from './Button.jsx'

export function Dialog({ open, onClose, title, children, className = '' }) {
  const ref = useRef(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!open) return
    const previous = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (previous?.isConnected) previous.focus()
    }
  }, [open])
  return <dialog ref={ref} className={'dialog ' + className} aria-labelledby={id} onCancel={event => {
    event.preventDefault()
    onClose()
  }}>
    <div className="section-heading"><h2 id={id}>{title}</h2><Button variant="text" onClick={onClose}>Close</Button></div>
    {children}
  </dialog>
}
