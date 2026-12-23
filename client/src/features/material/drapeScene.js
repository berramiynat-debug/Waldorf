import * as THREE from 'three'
import { drawCloth } from './cloth.js'

const WIDTH = 4.6
const HEIGHT = 3.6
const TAU = 2 * Math.PI

// Three summed waves read as soft folds that deepen toward the hem.
function foldedPlane() {
  const plane = new THREE.PlaneGeometry(WIDTH, HEIGHT, 320, 220)
  const points = plane.attributes.position
  for (let i = 0; i < points.count; i += 1) {
    const x = points.getX(i)
    const drop = 0.5 - points.getY(i) / HEIGHT
    const across = (x / WIDTH + 0.16 * drop) * TAU
    const depth = 0.2 * (0.35 + 0.65 * drop ** 0.7)
    const wave = Math.sin(across * 2.23 + 0.6) + 0.55 * Math.sin(across * 3.82 + 1.26 + drop * 0.9) +
      0.28 * Math.sin(across * 6.98 + 2.22 - drop * 1.6)
    points.setZ(i, depth * wave * (wave > 0 ? 1.05 : 0.8))
    points.setX(i, x + 0.15 * depth * Math.cos(across * 2.23 + 0.6))
  }
  plane.computeVertexNormals()
  return plane
}

/** Draws a hanging length of the current fabric. Renders only on change, so it costs nothing while idle. */
export function mountDrape(host, { onFailure }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20)
  camera.position.z = 8
  const geometry = foldedPlane()
  const material = new THREE.MeshStandardMaterial({ roughness: 0.92, bumpScale: 1.2, side: THREE.DoubleSide })
  const cloth = new THREE.Mesh(geometry, material)
  cloth.castShadow = cloth.receiveShadow = true
  const flood = new THREE.HemisphereLight(0xffffff, 0x8d8794, 1.55)
  const key = new THREE.DirectionalLight(0xffffff, 3.1)
  key.position.set(-3, 2.2, 3.2)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3 })
  key.shadow.bias = -0.002
  scene.add(cloth, flood, key)
  let frame = null
  let textureKey = null
  let disposed = false
  let lost = false

  function requestRender() {
    if (disposed || lost || frame !== null) return
    frame = requestAnimationFrame(() => {
      frame = null
      const { clientWidth: width, clientHeight: height } = host
      if (!width || !height || document.hidden) return
      renderer.setSize(width, height, false)
      // Cover the host like object-fit: cover, slightly inside the cloth edges.
      const view = 0.92 * Math.min(HEIGHT, WIDTH * height / width)
      camera.top = view / 2
      camera.bottom = -view / 2
      camera.right = view / 2 * width / height
      camera.left = -camera.right
      camera.updateProjectionMatrix()
      try { renderer.render(scene, camera) } catch { onFailure('WebGL could not draw this preview.') }
    })
  }

  function texture(spec, offsets, relief) {
    const map = new THREE.CanvasTexture(drawCloth(spec, { size: 1024, threadPx: 5, offsets, relief }))
    map.wrapS = map.wrapT = THREE.RepeatWrapping
    map.repeat.set(2, 2 * HEIGHT / WIDTH)
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    if (!relief) map.colorSpace = THREE.SRGBColorSpace
    return map
  }

  function contextLost(event) {
    event.preventDefault()
    lost = true
    onFailure('The WebGL context was lost.')
  }

  const observer = new ResizeObserver(requestRender)
  observer.observe(host)
  const canvas = renderer.domElement
  Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%' })
  host.replaceChildren(canvas)
  canvas.addEventListener('webglcontextlost', contextLost)
  document.addEventListener('visibilitychange', requestRender)
  return {
    update(spec, { lighting = 'day', offsets } = {}) {
      const nextKey = JSON.stringify([spec.pattern, spec.weave, spec.structure, offsets])
      if (nextKey !== textureKey) {
        const map = texture(spec, offsets, false)
        const bump = texture(spec, offsets, true)
        material.map?.dispose()
        material.bumpMap?.dispose()
        Object.assign(material, { map, bumpMap: bump, needsUpdate: true })
        textureKey = nextKey
      }
      flood.intensity = lighting === 'evening' ? 0.95 : 1.55
      key.color.setHex(lighting === 'evening' ? 0xffc48f : 0xffffff)
      requestRender()
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (frame !== null) cancelAnimationFrame(frame)
      observer.disconnect()
      canvas.removeEventListener('webglcontextlost', contextLost)
      document.removeEventListener('visibilitychange', requestRender)
      material.map?.dispose()
      material.bumpMap?.dispose()
      material.dispose()
      geometry.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
