import { Component, lazy, Suspense } from 'react'
import { LoadingState } from '../../../ui/index.jsx'

const GarmentPreview = lazy(() => import('../../material/index.js').then(module => ({ default: module.GarmentPreview })))
const silhouettes = {
  dress: 'M66 15 49 20 35 46 48 56 57 45 58 78 32 154 108 154 82 78 83 45 92 56 105 46 91 20 74 15 70 28Z',
  blazer: 'M64 16 47 20 35 31 20 105 37 110 50 56 53 118 87 118 90 56 103 110 120 105 105 31 93 20 76 16 70 32Z',
  skirt: 'M49 53 90 53 108 144 32 144Z',
}
export function Silhouette({ spec, modelId }) {
  return <svg className="silhouette" viewBox="0 0 140 170" role="img" aria-label={'Schematic ' + modelId + ' silhouette'}>
    <path fill={spec.pattern.colors[0]} stroke="#BDA16E" strokeWidth="2" d={silhouettes[modelId]} />
  </svg>
}

class RendererBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed ? <><p>Renderer unavailable. Showing a schematic preview.</p>{this.props.fallback}</> : this.props.children
  }
}

export function Mannequin({ spec, modelId, lighting, camera }) {
  const fallback = <Silhouette spec={spec} modelId={modelId} />
  return <div className="mannequin" data-light={lighting} data-camera={camera}>
    {fallback}
    <RendererBoundary fallback={fallback}>
      <Suspense fallback={<LoadingState>Loading garment preview…</LoadingState>}>
        <GarmentPreview spec={spec} modelId={modelId} lighting={lighting} interactive={true} />
      </Suspense>
    </RendererBoundary>
  </div>
}
