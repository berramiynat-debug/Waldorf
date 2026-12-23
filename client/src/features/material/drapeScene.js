import * as THREE from 'three'
import { drawCloth } from './cloth.js'
import { calm, WEAVE_MS, WEAVE_ROWS, WEAVE_TRAIL } from './motion.js'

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

// The mouse stirs the folds, and a changed fabric is woven in row by row from alternating sides.
function animate(material) {
  const uniforms = { touch: { value: new THREE.Vector3() }, phase: { value: 0 }, before: { value: null }, woven: { value: 1 } }
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec3 touch;
        uniform float phase;
        varying vec2 onCloth;
        float stir(vec2 at) {
          vec2 away = at - touch.xy;
          return touch.z * exp(-2.2 * dot(away, away)) * sin(9.0 * away.x + 2.5 * away.y - phase);
        }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        onCloth = uv;
        float stirred = stir(position.xy);
        if (touch.z > 0.0) objectNormal = normalize(objectNormal / max(objectNormal.z, 0.2) -
          vec3(stir(position.xy + vec2(0.01, 0.0)) - stirred, stir(position.xy + vec2(0.0, 0.01)) - stirred, 0.0) / 0.01);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.z += stirred;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D before;
        uniform float woven;
        varying vec2 onCloth;`)
      .replace('#include <map_fragment>', `#ifdef USE_MAP
          vec4 threads = texture2D(map, vMapUv);
          if (woven < 1.0) {
            float row = floor((1.0 - onCloth.y) * ${WEAVE_ROWS}.0);
            float laid = clamp((woven * ${WEAVE_ROWS + WEAVE_TRAIL}.0 - row) / ${WEAVE_TRAIL}.0, 0.0, 1.0);
            float along = mod(row, 2.0) < 1.0 ? onCloth.x : 1.0 - onCloth.x;
            if (along >= laid) threads = texture2D(before, vMapUv);
          }
          diffuseColor *= threads;
        #endif`)
  }
  return uniforms
}

/**
 * Draws a hanging length of the current fabric. Renders only on change, so it costs nothing while idle.
 * A lively cloth drops into place once and stirs while the mouse moves over it.
 */
export function mountDrape(host, { onFailure, lively = false }) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20)
  camera.position.z = 8
  const geometry = foldedPlane()
  const material = new THREE.MeshStandardMaterial({ roughness: 0.92, bumpScale: 1.2, side: THREE.DoubleSide })
  const uniforms = animate(material)
  const cloth = new THREE.Mesh(geometry, material)
  cloth.castShadow = cloth.receiveShadow = true
  cloth.visible = false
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
  let changedAt = 0
  let energy = 0
  let previous = 0
  // Running movements by name. Each one returns false when it has come to rest.
  const moves = new Map()
  const pointer = new THREE.Vector2()

  function requestRender() {
    if (disposed || lost || frame !== null) return
    frame = requestAnimationFrame(now => {
      frame = null
      const { clientWidth: width, clientHeight: height } = host
      if (!width || !height || document.hidden) return
      // Stirred folds keep the shadows of the resting cloth, which saves drawing them again.
      renderer.shadowMap.needsUpdate = !(moves.size === 1 && moves.has('stir'))
      for (const [name, move] of moves) if (!move(now)) moves.delete(name)
      renderer.setSize(width, height, false)
      // Cover the host like object-fit: cover, slightly inside the cloth edges.
      const view = 0.92 * Math.min(HEIGHT, WIDTH * height / width)
      camera.top = view / 2
      camera.bottom = -view / 2
      camera.right = view / 2 * width / height
      camera.left = -camera.right
      camera.updateProjectionMatrix()
      try { renderer.render(scene, camera) } catch { onFailure('WebGL could not draw this preview.') }
      if (moves.size) requestRender()
    })
  }

  // Falls from the rod, then the folds swing out and settle.
  function drop() {
    let start = null
    moves.set('drop', now => {
      start ??= now
      const seconds = (now - start) / 1000
      const fallen = Math.min(1, seconds / 0.95)
      const swing = seconds < 1.8 ? 1 - 0.7 * Math.exp(-3 * seconds) * Math.cos(6.5 * seconds) : 1
      cloth.position.y = HEIGHT * (1 - fallen) ** 3
      cloth.scale.z = swing
      return seconds < 1.8
    })
  }

  function weaveIn(before) {
    let start = null
    uniforms.before.value = before
    uniforms.woven.value = 0
    moves.set('weave', now => {
      start ??= now
      uniforms.woven.value = Math.min(1, (now - start) / WEAVE_MS)
      if (uniforms.woven.value < 1) return true
      endWeave()
      return false
    })
  }

  function endWeave() {
    moves.delete('weave')
    uniforms.woven.value = 1
    uniforms.before.value?.dispose()
    uniforms.before.value = null
  }

  function stir(event) {
    if (event.pointerType !== 'mouse' || !cloth.visible || calm()) return
    const box = host.getBoundingClientRect()
    const x = (2 * (event.clientX - box.left) / box.width - 1) * camera.right
    const y = (1 - 2 * (event.clientY - box.top) / box.height) * camera.top
    const { value: touch } = uniforms.touch
    if (!moves.has('stir')) {
      touch.set(x, y, 0)
      previous = 0
    } else energy = Math.min(1, energy + 2 * Math.hypot(x - pointer.x, y - pointer.y))
    pointer.set(x, y)
    if (moves.has('stir')) return
    moves.set('stir', now => {
      const seconds = previous ? Math.min(0.05, (now - previous) / 1000) : 0
      previous = now
      energy *= Math.exp(-1.7 * seconds)
      const follow = 1 - Math.exp(-7 * seconds)
      const strength = touch.z + (0.15 * energy - touch.z) * follow
      touch.set(touch.x + (pointer.x - touch.x) * follow, touch.y + (pointer.y - touch.y) * follow, strength)
      uniforms.phase.value += 6 * seconds
      if (energy > 0.02 || strength > 0.0015 || !seconds) return true
      touch.z = energy = 0
      return false
    })
    requestRender()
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
  // The label lies over the cloth, so the surface under both listens.
  const surface = host.parentElement
  if (lively) surface.addEventListener('pointermove', stir)
  return {
    update(spec, { lighting = 'day', offsets } = {}) {
      const nextKey = JSON.stringify([spec.pattern, spec.weave, spec.structure, offsets])
      if (nextKey !== textureKey) {
        const map = texture(spec, offsets, false)
        const bump = texture(spec, offsets, true)
        const before = material.map
        endWeave()
        material.bumpMap?.dispose()
        Object.assign(material, { map, bumpMap: bump, needsUpdate: !before })
        // A moving slider changes the cloth many times a second, so only a single change is woven in.
        if (before && !calm() && performance.now() - changedAt > 400) weaveIn(before)
        else before?.dispose()
        if (!before) {
          cloth.visible = true
          if (lively && !calm()) drop()
        }
        changedAt = performance.now()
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
      surface.removeEventListener('pointermove', stir)
      endWeave()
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
