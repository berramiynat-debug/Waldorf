import * as THREE from 'three'
import { renderTexture } from './texture.js'
import { RENDERER_VERSION } from './pattern.js'

const ASSETS = {
  dress: { profile: [[0.53, -1.1], [0.34, -0.46], [0.24, -0.12], [0.35, 0.39], [0.38, 0.58], [0.19, 0.65]], uv: 2 },
  blazer: { profile: [[0.36, -0.66], [0.29, -0.28], [0.35, 0.2], [0.42, 0.51], [0.2, 0.62]], uv: 2 },
  skirt: { profile: [[0.58, -0.73], [0.46, -0.24], [0.34, 0.14], [0.29, 0.46]], uv: 2 },
}

export function garmentAsset(modelId) {
  if (!Object.hasOwn(ASSETS, modelId)) return null
  return { modelId, source: 'Waldorf procedural garment proxy', rendererVersion: RENDERER_VERSION,
    scale: 'visual-approximation' }
}

function buildGarment(modelId, material) {
  const asset = ASSETS[modelId]
  const garment = new THREE.Group()
  const body = new THREE.LatheGeometry(asset.profile.map(([radius, height]) => new THREE.Vector2(radius, height)), 48)
  body.scale(1, 1, 0.61)
  garment.add(new THREE.Mesh(body, material))
  if (modelId !== 'skirt') {
    const long = modelId === 'blazer'
    for (const side of [-1, 1]) {
      const sleeve = new THREE.CylinderGeometry(long ? 0.14 : 0.115, 0.077, long ? 0.88 : 0.34, 20, 1, true)
      sleeve.scale(1, 1, 0.83)
      const arm = new THREE.Mesh(sleeve, material)
      arm.rotation.z = side * (long ? 0.24 : 0.52)
      arm.position.set(side * (long ? 0.48 : 0.41), long ? 0.05 : 0.34, 0)
      garment.add(arm)
    }
  }
  return garment
}

export function mountGarment(host, { onFailure }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 25)
  const material = new THREE.MeshStandardMaterial({ roughness: 0.86, side: THREE.DoubleSide })
  const flood = new THREE.HemisphereLight(0xfff3de, 0x7b777d, 2.2)
  const key = new THREE.DirectionalLight(0xffe9c8, 2.4)
  key.position.set(3, 2, 4)
  scene.add(flood, key)
  let frame = null
  let garment = null
  let current = null
  let textureKey = null
  let rotation = 0
  let zoom = 1
  let disposed = false
  let lost = false

  function requestRender() {
    if (disposed || lost || frame !== null) return
    frame = requestAnimationFrame(() => {
      frame = null
      const { clientWidth, clientHeight } = host
      if (!clientWidth || !clientHeight || document.hidden) return
      const reduction = Math.min(1, 960 / Math.max(clientWidth, clientHeight))
      renderer.setSize(Math.max(1, Math.floor(clientWidth * reduction)),
        Math.max(1, Math.floor(clientHeight * reduction)), false)
      camera.aspect = clientWidth / clientHeight
      camera.updateProjectionMatrix()
      camera.position.set(0, 0.04, 4.3 / zoom)
      camera.lookAt(0, -0.17, 0)
      if (garment) garment.rotation.y = rotation
      try { renderer.render(scene, camera) } catch { onFailure('WebGL could not draw this preview.') }
    })
  }

  function removeGarment() {
    if (!garment) return
    scene.remove(garment)
    garment.traverse(object => object.geometry?.dispose())
  }

  function contextLost(event) {
    event.preventDefault()
    lost = true
    onFailure('The WebGL context was lost.')
  }

  function update(spec, { modelId = spec.modelId, lighting = 'day', offsets } = {}) {
    const asset = garmentAsset(modelId)
    if (!asset) throw new RangeError('This garment model is unavailable.')
    const nextKey = JSON.stringify([spec.pattern, spec.weave, spec.structure, modelId, offsets])
    if (nextKey !== textureKey) {
      const next = renderTexture(spec, { size: 512, offsets })
      next.repeat.set(ASSETS[modelId].uv, 2)
      const previous = material.map
      material.map = next
      material.needsUpdate = true
      previous?.dispose()
      textureKey = nextKey
    }
    if (modelId !== current) {
      removeGarment()
      garment = buildGarment(modelId, material)
      scene.add(garment)
      current = modelId
    }
    flood.intensity = lighting === 'evening' ? 1.55 : 2.2
    key.color.setHex(lighting === 'evening' ? 0xe7ab80 : 0xffe9c8)
    requestRender()
    return asset
  }

  const observer = new ResizeObserver(requestRender)
  observer.observe(host)
  host.replaceChildren(renderer.domElement)
  renderer.domElement.addEventListener('webglcontextlost', contextLost)
  document.addEventListener('visibilitychange', requestRender)
  return {
    update,
    camera(angle, magnification) {
      rotation = angle
      zoom = Math.min(1.45, Math.max(0.75, magnification))
      requestRender()
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (frame !== null) cancelAnimationFrame(frame)
      observer.disconnect()
      renderer.domElement.removeEventListener('webglcontextlost', contextLost)
      document.removeEventListener('visibilitychange', requestRender)
      removeGarment()
      material.map?.dispose()
      material.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    },
  }
}
