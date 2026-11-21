import * as T from 'three'
import meshes from './godot.json'
import { createHand } from './skin'
import { x } from './motion'

// A transparent layer leaves the real piano in charge of clicks, touch and MIDI.
export function scene(canvas, badges) {
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'low-power',
  })
  const world = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 60)
  camera.position.set(0, 24, 0)
  camera.up.set(0, 0, -1)
  camera.lookAt(0, 0, 0)
  world.add(new T.HemisphereLight(0xe6edff, 0xffece5, 1.46))
  const sun = new T.DirectionalLight(0xfff6ed, 2.14)
  sun.position.set(-6, 20, -6)
  const rim = new T.DirectionalLight(0xdde0ff, 0.94)
  rim.position.set(2, 2, -6)
  world.add(sun, rim)
  const hands = meshes.map((mesh, i) => createHand(world, mesh, i === 1))
  let w, h, bed
  return {
    draw(layout, poses, numbers) {
      const width = canvas.clientWidth,
        height = canvas.clientHeight
      const keyHeight = canvas.parentElement.clientHeight
      if (!width || !height || !keyHeight) return
      if (width !== w || height !== h || keyHeight !== bed) {
        w = width
        h = height
        bed = keyHeight
        renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio))
        renderer.setSize(w, h, false)
      }
      // The black key ends at 62%. Leave room below for wrists and cuffs.
      const unit = Math.min(bed * 0.142, w * layout[0].w)
      camera.left = x(layout[0].pitch) - 0.5
      camera.right = camera.left + 1 / layout[0].w
      camera.top = (bed * 0.51) / unit
      camera.bottom = camera.top - h / unit
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      hands.forEach((hand, i) => {
        const pose = poses[i]
        const tips = hand(pose)
        for (let f = 0; f < 5; f++) {
          const badge = badges[i * 5 + f]
          badge.hidden = !tips || !numbers
          if (badge.hidden) continue
          const position = tips[f].project(camera)
          badge.style.left = (position.x + 1) * 50 + '%'
          // The canvas includes the cuffs below the key bed. Use its full height.
          badge.style.top = ((1 - position.y) * h) / 2 + 'px'
          badge.classList.toggle('contact', pose.points[f].active)
        }
      })
      renderer.render(world, camera)
    },
    dispose() {
      world.traverse((item) => {
        item.geometry?.dispose()
        item.material?.dispose()
        item.skeleton?.dispose()
      })
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
