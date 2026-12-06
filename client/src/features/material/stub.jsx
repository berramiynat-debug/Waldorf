import { EmptyState } from '../../ui/index.jsx'

export function GarmentPreview({ spec, modelId, lighting = 'day', interactive = true }) {
  return <div className="stack" data-lighting={lighting} data-interactive={interactive}>
    <EmptyState>Garment renderer unavailable in this build.</EmptyState>
    <p>{modelId || spec?.modelId}</p>
  </div>
}
