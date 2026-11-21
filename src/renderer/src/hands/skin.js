import * as T from 'three'
import { clamp } from './motion'

const vec = (...a) => new T.Vector3(...a)
const vUp = vec(0, 1, 0)
const bases = [1, 6, 11, 16, 21]
const decode = (str, Type) => new Type(Uint8Array.from(atob(str), (c) => c.charCodeAt(0)).buffer)
function shape(raw, left) {
  const geo = new T.BufferGeometry()
  const coords = decode(raw.v, Int16Array)
  geo.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      Array.from(coords, (a) => a / 4000),
      3,
    ),
  )
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(decode(raw.j, Uint8Array), 4))
  geo.setAttribute(
    'skinWeight',
    new T.Float32BufferAttribute(
      Array.from(decode(raw.w, Uint8Array), (a) => a / 255),
      4,
    ),
  )
  geo.setIndex(new T.BufferAttribute(decode(raw.f, Uint16Array), 1))
  const colors = decode(raw.color, Uint8Array)
  const rgb = new Float32Array(colors.length)
  const neutral = new T.Color(left ? 0x72d6c8 : 0xa38ae9),
    pink = new T.Color(left ? 0x38b4ae : 0x8164d6),
    nail = new T.Color(left ? 0xccfff7 : 0xe1daff)
  const c = new T.Color()
  for (let j = 0; j < colors.length; j += 3) {
    c.copy(neutral)
      .lerp(pink, colors[j + 1] / 238)
      .lerp(nail, colors[j + 2] / 340)
    c.multiplyScalar(1 - colors[j] / 255).toArray(rgb, j)
  }
  geo.setAttribute('color', new T.BufferAttribute(rgb, 3))
  geo.computeVertexNormals()
  return geo
}

// Solve the three linked phalanges in their own flexion plane. PIP and DIP
// curl together. Only the first joint can splay sideways within the palm.
function chain(start, target, lens, thumb, sign) {
  const delta = target.clone().sub(start)
  const dist = Math.max(0.01, delta.length())
  const dir = delta.clone().divideScalar(dist)
  const arch = thumb ? vec(-sign * 0.82, 0.57, 0.1) : vUp.clone()
  arch.addScaledVector(dir, -dir.dot(arch)).normalize()
  const [a, b, c] = lens
  const k = thumb ? 1.51 : 1.63
  function length(theta) {
    return Math.hypot(
      a + b * Math.cos(theta) + c * Math.cos(k * theta),
      b * Math.sin(theta) + c * Math.sin(k * theta),
    )
  }
  let lo = 0,
    hi = thumb ? 1.03 : 1.7
  for (let i = 0; i < 12; i++) {
    const theta = (lo + hi) / 2
    if (length(theta) > dist) lo = theta
    else hi = theta
  }
  const t = (lo + hi) / 2
  const angle = Math.atan2(
    b * Math.sin(t) + c * Math.sin(k * t),
    a + b * Math.cos(t) + c * Math.cos(k * t),
  )
  const scale = dist / length(t)
  const positions = [start]
  for (const [i, bend] of [0, t, k * t].entries()) {
    const len = lens[i] * scale
    positions.push(
      positions[i]
        .clone()
        .addScaledVector(dir, len * Math.cos(angle - bend))
        .addScaledVector(arch, len * Math.sin(angle - bend)),
    )
  }
  return { positions }
}

function solver(raw, left) {
  const rest = raw.p.map((p) => vec(...p))
  const sign = left ? -1 : 1
  // Support vertices in the final phalanx's coordinate frame. Each mesh has
  // its own fingertip thickness, including asymmetry around the thumb.
  const vertices = decode(raw.v, Int16Array)
  const skinIds = decode(raw.j, Uint8Array)
  const skinWeights = decode(raw.w, Uint8Array)
  const pads = bases.map(() => [])
  for (let i = 0; i < vertices.length / 3; i++) {
    const id = skinIds[i * 4]
    const f = bases.indexOf(id - 2)
    if (f < 0 || skinWeights[i * 4] < 240) continue
    const rel = vec(...vertices.subarray(i * 3, i * 3 + 3))
      .multiplyScalar(1 / 4000)
      .sub(rest[id])
    pads[f].push(rel)
  }
  const lengths = bases.map((base) =>
    [0, 1, 2].map((k) => rest[base + k].distanceTo(rest[base + k + 1])),
  )
  return (pose) => {
    const spread = Math.abs(pose.points[0].x - pose.points[4].x)
    const open = clamp((spread - 3.9) / 3.05, 0, 1)
    const shift = sign * ((pose.points[1].x + pose.points[2].x + pose.points[3].x) / 3 - pose.cx)
    const thumbBlack = clamp(0.6 - pose.points[0].z, 0, 1)
    const yaw = sign * clamp(-0.04 - 0.045 * shift + 0.03 * open - 0.21 * thumbBlack, -0.28, 0.18)
    const R = new T.Quaternion().setFromEuler(new T.Euler(0.016, yaw, sign * 0.018, 'YXZ'))
    const local = rest.map((p) => p.clone().applyQuaternion(R))
    // Opposition at the base of the thumb brings it toward the index finger
    // when it has to play a raised black key.
    local[1].z -= (0.56 + 0.87 * open) * thumbBlack + 0.15 * open
    local[1].x -= sign * (0.1 + 0.66 * open) * thumbBlack + sign * 0.13 * open
    local[1].y += 0.33 * thumbBlack
    // The ulnar edge of the palm opens slightly on a wide voicing.
    local[21].x += 0.21 * open * sign
    local[21].y += 0.16 * open
    const wrist = vec(
      pose.cx - sign * 0.13,
      1.68 + pose.lift * 0.88 - 0.12 * open,
      3.76 - 0.66 * pose.back,
    )
    const radii = lengths.map((a) => a[0] + a[1] + a[2])
    const targets = pose.points.map(({ x, y, z }, i) => {
      const white = clamp((z + 0.05) * 1.9, 0, 1)
      return vec(
        x,
        y + [0.086, 0.035, 0.049, 0.046, 0.039][i],
        z + white * [0.51, 0.01, -0.03, 0.03, 0.6][i] + (1 - white) * 0.205,
      )
    })
    // A white key can be played anywhere on the exposed end. Use this freedom
    // before shifting the wrist toward the black keys. Free fingers must not
    // force held fingers to move, especially during an octave or a thumb pass.
    for (let k = 0; k < 9; k++)
      for (const [i, id] of bases.entries()) {
        const weight = pose.points[i].contact
        if (!weight) continue
        const base = local[id].clone().add(wrist)
        const p = targets[i].clone()
        p.z += clamp((p.z + 0.12) / 0.73, 0, 1) * (Math.min(2.65, base.z) - p.z)
        const delta = p.sub(base)
        const dist = delta.length()
        const extra = dist - radii[i] * 0.982
        if (extra <= 0) continue
        delta.multiplyScalar((0.85 * extra * weight) / dist)
        wrist.x += delta.x
        wrist.z += delta.z
        wrist.y = clamp(wrist.y + delta.y * 0.5, 1.45 + thumbBlack * 0.19 + pose.lift * 0.38, 2.3)
      }
    const joints = local.map((p) => p.clone().add(wrist))
    const rotations = rest.map(() => R)

    for (const [i, id] of bases.entries()) {
      const base = joints[id],
        target = targets[i],
        point = pose.points[i]
      const free = 1 - point.contact
      const radius = radii[i]
      if (free > 0) {
        const relaxed = [-2.42, -1.09, -0.04, 0.99, 1.98][i]
        const restX = wrist.x + sign * relaxed
        const offset = target.x - restX
        const preferred = restX + clamp(offset * 0.48, -0.53, 0.53)
        target.x += (preferred - target.x) * free
        let min = -Infinity,
          max = Infinity
        for (let j = 0; j < 5; j++) {
          if (i === j || pose.points[j].contact < 0.72) continue
          const edge = targets[j].x * sign
          if (j > i) max = Math.min(max, edge - 0.72 * (j - i))
          else min = Math.max(min, edge + 0.72 * (i - j))
        }
        const separated = min > max ? (min + max) * 0.5 : clamp(target.x * sign, min, max)
        target.x += (sign * separated - target.x) * free
        if (min > max) target.y += 0.32 * free
      }
      // Set a minimum longitudinal reach so unused fingers keep a soft curl
      // instead of folding backwards when the thumb and little finger spread.
      const sq = (target.x - base.x) ** 2 + (target.y - base.y) ** 2
      const longest = Math.sqrt(Math.max(0, (radius * 0.987) ** 2 - sq))
      const ideal = Math.sqrt(Math.max(0.18, (radius * (i === 0 ? 0.973 : 0.943)) ** 2 - sq))
      const low = base.z - longest
      const high = base.z - ideal
      const white = clamp((point.z + 0.18) / 0.8, 0, 1)
      const end = clamp(Math.max(low, high), 0.48, i === 0 ? 2.3 : 2.59)
      target.z += (end - target.z) * white
      if (free > 0) {
        target.z += (high - target.z) * free
        target.y = Math.max(
          target.y,
          free * (0.68 + 0.16 * pose.lift + 0.25 * clamp((0.83 - target.z) / 0.36, 0, 1)),
        )
        const dx = target.clone().sub(base)
        const rel = clamp(dx.length() / radius, 0.89, 1)
        const adjusted = base.clone().addScaledVector(dx.normalize(), radius * rel)
        target.lerp(adjusted, free)
      }
      let solved = chain(base, target, lengths[i], i === 0, sign)
      // Project the pad on the tilted, depressed key. Ease this correction
      // out during travel so the fingertip still lifts between two attacks.
      if (point.contact > 0.6) {
        const dark = point.z < 0.23
        const slope = point.press / (dark ? 5 : 7.8)
        const from = local[id + 3]
          .clone()
          .sub(local[id + 2])
          .normalize()
        for (let attempt = 0; attempt < 2; attempt++) {
          const [, , dip, tip] = solved.positions
          const to = tip.clone().sub(dip).normalize()
          const rotation = new T.Quaternion().setFromUnitVectors(from, to).multiply(R)
          const plane = vec(0, 1, slope).applyQuaternion(rotation.invert())
          let support = Infinity
          for (const vertex of pads[i]) support = Math.min(support, vertex.dot(plane))
          const gap =
            dip.y +
            support -
            (dark ? 0.46 : 0) +
            point.press * 0.62 +
            slope * (dip.z + (dark ? 2.21 : 0.81))
          if (!Number.isFinite(gap) || Math.abs(gap) < 0.0005) break
          const force = clamp((point.contact - 0.6) * 2.5, 0, 1)
          target.y -= clamp(gap, -0.1, 0.155) * force * force
          solved = chain(base, target, lengths[i], i === 0, sign)
        }
      }
      const { positions } = solved
      for (let k = 0; k < 3; k++) {
        const index = id + k
        const before = local[index + 1].clone().sub(local[index]).normalize()
        const after = positions[k + 1].clone().sub(positions[k]).normalize()
        const turn = new T.Quaternion().setFromUnitVectors(before, after)
        rotations[index] = turn.multiply(R)
        joints[index + 1] = positions[k + 1]
      }
      rotations[id + 3] = rotations[id + 2]
    }
    return { joints, rotations }
  }
}

function cuffs(group, left) {
  const mat = (col, roughness = 0.88) => new T.MeshStandardMaterial({ color: col, roughness })
  const navy = mat(left ? 0x253942 : 0x343353)
  const band = mat(left ? 0x299e92 : 0x8c70e7, 0.56)
  const piping = mat(left ? 0x72efdc : 0xc2b4ff, 0.54)
  const ring = (near, far, r1, r2, thick, material) => {
    const geo = new T.CylinderGeometry(r2, r1, far - near, 64, 1, false)
    geo.rotateX(Math.PI / 2)
    geo.scale(1, thick, 1)
    const mesh = new T.Mesh(geo, material)
    mesh.position.z = (near + far) * 0.5
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
  ring(-0.66, -0.59, 1.22, 1.29, 0.67, navy)
  ring(-0.59, -0.52, 1.29, 1.31, 0.67, navy)
  ring(-0.52, -0.49, 1.31, 1.31, 0.67, piping)
  ring(-0.49, -0.24, 1.31, 1.325, 0.67, band)
  ring(-0.24, -0.19, 1.325, 1.34, 0.67, navy)
  ring(-0.19, -0.14, 1.34, 1.34, 0.67, band)
  ring(-0.14, 0.13, 1.34, 1.36, 0.67, navy)
  ring(0.13, 0.25, 1.36, 1.45, 0.7, navy)
  ring(0.25, 0.34, 1.45, 1.49, 0.72, navy)
  ring(0.34, 8, 1.49, 1.9, 0.72, navy)
}
export function createHand(scene, raw, left) {
  const cloud = new T.Group()
  scene.add(cloud)
  const mat = new T.MeshStandardMaterial({
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.49,
    metalness: 0,
  })
  const surface = new T.SkinnedMesh(shape(raw, left), mat)
  const bones = raw.p.map((p) => {
    const joint = new T.Bone()
    joint.position.set(...p)
    surface.add(joint)
    return joint
  })
  surface.updateMatrixWorld(true)
  const skeleton = new T.Skeleton(bones)
  surface.bind(skeleton)
  surface.normalizeSkinWeights()
  surface.frustumCulled = false
  surface.castShadow = surface.receiveShadow = true
  cloud.add(surface)
  const sleeve = new T.Group()
  cuffs(sleeve, left)
  cloud.add(sleeve)
  const solve = solver(raw, left)
  return (pose) => {
    cloud.visible = !!pose
    if (!cloud.visible) return
    const { joints, rotations } = solve(pose)
    bones.forEach((b, i) => {
      b.position.copy(joints[i])
      b.quaternion.copy(rotations[i])
    })
    sleeve.position.copy(joints[0])
    sleeve.position.y += 0.08
    sleeve.scale.set(1.02, 1.11, 1)
    sleeve.rotation.set(0.02, (left ? -1 : 1) * 0.138, 0)
    return bases.map((id) => joints[id + 2].clone().lerp(joints[id + 3], 0.48))
  }
}
