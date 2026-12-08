import * as THREE from 'three'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { DinosaurModelAsset } from '../engine/assets'
import type { BuildingState, ParkState, Species } from './parkState'
import { SPECIES_SCALE } from './parkState'

const COLORS = {
  soil: '#4d3d2f',
  grass: '#355f43',
  grassLight: '#6d8e55',
  water: '#1b6772',
  waterGlow: '#56b8b4',
  steel: '#2a3135',
  electric: '#d5d77b',
  glass: '#88b4b1',
  amber: '#e4a44c',
  concrete: '#b9b2a4',
  red: '#a8453f',
}

export type CameraMode = 'third' | 'first'

type DinoActionName = 'idle' | 'walk'
type DinoMesh = {
  root: THREE.Group
  phase: number
  heading: number
  visualScale: number
  sharedAsset: boolean
  targetX: number
  targetZ: number
  baseY: number
  forwardYaw: number
  mixer?: THREE.AnimationMixer
  modelRoot?: THREE.Object3D
  actions: Partial<Record<DinoActionName, THREE.AnimationAction>>
  activeAction?: DinoActionName
  fadingAction?: THREE.AnimationAction
}

type DinosaurModelRuntime = Pick<DinoMesh, 'root' | 'forwardYaw' | 'mixer' | 'modelRoot' | 'actions'>

export class ParkWorld {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.1, 480)
  readonly sun: THREE.DirectionalLight
  readonly avatar = new THREE.Vector3(0, 1.8, 21)
  private readonly dinosaurModels: Partial<Record<Species, DinosaurModelAsset>>
  private readonly dinoMeshes = new Map<string, DinoMesh>()
  private readonly buildingMeshes = new Map<string, THREE.Group>()
  private readonly visitors = new THREE.Group()
  private readonly vegetation = new THREE.Group()
  private readonly electricLines = new Map<string, THREE.LineSegments>()
  private elapsed = 0
  private lastVisitorCount = -1

  constructor(shadowMapSize: number, dinosaurModels: Partial<Record<Species, DinosaurModelAsset>> = {}) {
    this.dinosaurModels = dinosaurModels
    this.scene.background = new THREE.Color('#718b87')
    this.scene.fog = new THREE.Fog('#718b87', 38, 180)
    this.scene.add(new THREE.HemisphereLight('#d9eee2', '#26352a', 1.45))
    this.sun = new THREE.DirectionalLight('#ffe8bb', 3.0)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(shadowMapSize, shadowMapSize)
    this.sun.shadow.camera.left = -90
    this.sun.shadow.camera.right = 90
    this.sun.shadow.camera.top = 90
    this.sun.shadow.camera.bottom = -90
    this.sun.shadow.camera.near = 1
    this.sun.shadow.camera.far = 260
    this.sun.shadow.bias = -0.0005
    this.sun.shadow.normalBias = 0.04
    this.sun.position.set(45, 68, 35)
    this.scene.add(this.sun, this.sun.target)

    this.addSkyDome()
    this.addTerrain()
    this.addRiverAndFalls()
    this.addMountains()
    this.addVegetation()
    this.scene.add(this.visitors, this.vegetation)
    this.camera.position.set(16, 12, 27)
    this.camera.lookAt(0, 1, 4)
  }

  syncState(state: ParkState): void {
    for (const building of state.buildings) {
      if (!this.buildingMeshes.has(building.id)) {
        const mesh = createBuilding(building)
        this.buildingMeshes.set(building.id, mesh)
        this.scene.add(mesh)
      }
      const mesh = this.buildingMeshes.get(building.id)!
      mesh.position.set(building.x, 0, building.z)
      mesh.userData.powered = building.powered
      mesh.traverse(object => {
        const material = (object as THREE.Mesh).material
        if (!material) return
        for (const current of Array.isArray(material) ? material : [material]) {
          if (current instanceof THREE.MeshStandardMaterial && current.emissive) current.emissiveIntensity = building.powered ? 0.55 : 0.04
        }
      })
      if (building.type === 'enclosure' || building.type === 'gate') this.ensureFence(building)
    }
    for (const [id, mesh] of this.buildingMeshes) {
      if (!state.buildings.some(building => building.id === id)) {
        this.scene.remove(mesh)
        disposeTree(mesh)
        this.buildingMeshes.delete(id)
      }
    }

    for (const dino of state.dinosaurs) {
      let visual = this.dinoMeshes.get(dino.id)
      if (!visual) {
        const sourceModel = this.dinosaurModels[dino.species]
        const model = sourceModel ? createDinosaurModel(sourceModel, dino.species) : { root: createDinosaur(dino.species), forwardYaw: Math.PI / 2, actions: {} }
        const heading = Math.random() * Math.PI * 2
        visual = {
          ...model,
          phase: Math.random() * Math.PI * 2,
          heading,
          visualScale: sourceModel ? 1 : SPECIES_SCALE[dino.species],
          sharedAsset: Boolean(sourceModel),
          targetX: dino.x,
          targetZ: dino.z,
          baseY: dino.escaped ? 0.2 : 0.18,
        }
        visual.root.position.set(dino.x, visual.baseY, dino.z)
        visual.root.rotation.y = heading - visual.forwardYaw
        visual.root.userData.species = dino.species
        this.dinoMeshes.set(dino.id, visual)
        this.scene.add(visual.root)
        if (visual.actions.idle) transitionDinoAction(visual, 'idle')
      }
      visual.targetX = dino.x
      visual.targetZ = dino.z
      visual.baseY = dino.escaped ? 0.2 : 0.18
      visual.root.visible = true
      visual.root.scale.setScalar(visual.visualScale)
      visual.root.userData.escaped = dino.escaped
    }
    for (const [id, mesh] of this.dinoMeshes) {
      if (!state.dinosaurs.some(dino => dino.id === id)) {
        this.scene.remove(mesh.root)
        if (mesh.mixer && mesh.modelRoot) {
          mesh.mixer.stopAllAction()
          mesh.mixer.uncacheRoot(mesh.modelRoot)
        }
        if (!mesh.sharedAsset) disposeTree(mesh.root)
        this.dinoMeshes.delete(id)
      }
    }
    if (this.lastVisitorCount !== state.visitors) this.rebuildVisitors(state.visitors)
    this.applyWeather(state.weather, state.dayProgress)
  }

  animate(dt: number, state: ParkState, cameraMode: CameraMode, yaw: number, pitch: number): void {
    this.elapsed += dt
    for (const dino of state.dinosaurs) {
      const visual = this.dinoMeshes.get(dino.id)
      if (!visual) continue
      const dx = visual.targetX - visual.root.position.x
      const dz = visual.targetZ - visual.root.position.z
      const distance = Math.hypot(dx, dz)
      const isMoving = distance > 0.025
      if (isMoving) {
        const step = Math.min(distance, 3 * dt)
        visual.root.position.x += dx / distance * step
        visual.root.position.z += dz / distance * step
        visual.heading = Math.atan2(dx, dz)
      } else {
        visual.root.position.x = visual.targetX
        visual.root.position.z = visual.targetZ
      }
      const targetYaw = visual.heading - visual.forwardYaw
      const yawDelta = Math.atan2(Math.sin(targetYaw - visual.root.rotation.y), Math.cos(targetYaw - visual.root.rotation.y))
      visual.root.rotation.y += yawDelta * Math.min(1, dt * 7)
      visual.root.position.y = visual.baseY + (visual.mixer ? 0 : Math.sin(this.elapsed * 2.1 + visual.phase) * 0.035)
      const nextAction = isMoving ? (visual.actions.walk ? 'walk' : visual.actions.idle ? 'idle' : undefined) : (visual.actions.idle ? 'idle' : undefined)
      transitionDinoAction(visual, nextAction)
      visual.mixer?.update(dt)
      if (visual.fadingAction && visual.fadingAction.getEffectiveWeight() <= 0.001) {
        visual.fadingAction.stop()
        visual.fadingAction = undefined
      }
      const legs = visual.root.userData.legs as THREE.Object3D[] | undefined
      if (legs && !visual.mixer) legs.forEach((leg, i) => { leg.rotation.x = Math.sin(this.elapsed * 4.8 + visual.phase + i * Math.PI) * 0.16 })
      const eyes = visual.root.userData.eyes as THREE.Mesh[] | undefined
      if (eyes) eyes.forEach(eye => { (eye.material as THREE.MeshStandardMaterial).emissiveIntensity = dino.escaped ? 2.4 : 0.7 })
    }
    for (const visitor of this.visitors.children) {
      const route = visitor.userData as { phase: number; speed: number; radius: number; offset: number }
      route.phase += dt * route.speed
      visitor.position.set(Math.sin(route.phase + route.offset) * route.radius, 0.2, 12 + Math.cos(route.phase + route.offset) * route.radius)
      visitor.rotation.y = route.phase + Math.PI / 2
    }
    this.vegetation.rotation.y = Math.sin(this.elapsed * 0.06) * 0.004
    this.sun.position.x = this.avatar.x + Math.cos(state.dayProgress * Math.PI * 2) * 56
    this.sun.position.z = this.avatar.z + Math.sin(state.dayProgress * Math.PI * 2) * 42
    this.sun.position.y = 58 + Math.sin(state.dayProgress * Math.PI * 2) * 18
    this.sun.target.position.copy(this.avatar)

    const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw))
    if (cameraMode === 'first') {
      this.camera.position.copy(this.avatar).add(new THREE.Vector3(0, 1.25, 0))
      this.camera.rotation.order = 'YXZ'
      this.camera.rotation.set(pitch, yaw, 0)
    } else {
      const desired = this.avatar.clone().addScaledVector(forward, -8.4).add(new THREE.Vector3(0, 4.6, 0))
      this.camera.position.lerp(desired, Math.min(1, dt * 7))
      this.camera.lookAt(this.avatar.x, this.avatar.y + 1.15 + pitch * 1.2, this.avatar.z)
    }
  }

  getDino(id: string): THREE.Group | undefined { return this.dinoMeshes.get(id)?.root }

  private addSkyDome(): void {
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { top: { value: new THREE.Color('#183c4a') }, horizon: { value: new THREE.Color('#a6c4b3') } },
      vertexShader: 'varying vec3 v; void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: 'uniform vec3 top;uniform vec3 horizon;varying vec3 v;void main(){float h=clamp(v.y,0.0,1.0);gl_FragColor=vec4(mix(horizon,top,pow(h,0.7)),1.0);}',
    })
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(360, 32, 16), material))
  }

  private addTerrain(): void {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(180, 160, 48, 48), mat(COLORS.grass, 0.96))
    ground.rotation.x = -Math.PI / 2
    ground.receiveShadow = true
    this.scene.add(ground)
    const clearing = new THREE.Mesh(new THREE.CircleGeometry(42, 40), mat('#62734a', 1))
    clearing.rotation.x = -Math.PI / 2
    clearing.position.set(0, 0.012, 2)
    clearing.scale.set(1.1, 0.72, 1)
    clearing.receiveShadow = true
    this.scene.add(clearing)
    for (let i = 0; i < 24; i += 1) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.1 + (i % 4) * 0.25, 1), mat(i % 2 ? '#3e5543' : '#657365', 0.98))
      const angle = i * 2.399
      const radius = 47 + (i % 5) * 2
      rock.position.set(Math.cos(angle) * radius, 1 + (i % 3), Math.sin(angle) * radius - 4)
      rock.scale.y = 1.7 + (i % 4) * 0.4
      rock.castShadow = true
      this.scene.add(rock)
    }
  }

  private addRiverAndFalls(): void {
    const river = new THREE.Mesh(new THREE.PlaneGeometry(52, 18, 1, 1), new THREE.MeshPhysicalMaterial({ color: COLORS.water, roughness: 0.18, metalness: 0.06, transmission: 0.08, transparent: true, opacity: 0.92 }))
    river.rotation.x = -Math.PI / 2
    river.position.set(-27, 0.07, -10)
    river.receiveShadow = true
    this.scene.add(river)
    const falls = new THREE.Mesh(new THREE.PlaneGeometry(13, 15), new THREE.MeshBasicMaterial({ color: COLORS.waterGlow, transparent: true, opacity: 0.58, side: THREE.DoubleSide }))
    falls.position.set(-9, 7.4, -21)
    falls.rotation.y = Math.PI / 2
    this.scene.add(falls)
    const pool = new THREE.Mesh(new THREE.CircleGeometry(9, 32), new THREE.MeshStandardMaterial({ color: '#245f6c', roughness: 0.2, metalness: 0.1 }))
    pool.rotation.x = -Math.PI / 2
    pool.position.set(-9, 0.08, -28)
    this.scene.add(pool)
  }

  private addMountains(): void {
    for (let i = 0; i < 9; i += 1) {
      const mountain = new THREE.Mesh(new THREE.ConeGeometry(7 + (i % 3) * 3, 18 + (i % 4) * 5, 8), mat(i % 2 ? '#344a3e' : '#405847', 0.98))
      const angle = i * 0.74
      mountain.position.set(Math.cos(angle) * 72, 8 + (i % 3), Math.sin(angle) * 64 - 10)
      mountain.rotation.y = angle
      mountain.castShadow = true
      this.scene.add(mountain)
    }
  }

  private addVegetation(): void {
    const trunk = new THREE.CylinderGeometry(0.18, 0.32, 3.6, 8)
    const leaf = new THREE.IcosahedronGeometry(1.35, 1)
    for (let i = 0; i < 110; i += 1) {
      const angle = i * 2.399
      const radius = 19 + (i % 9) * 2.2
      if (Math.abs(Math.sin(angle) * radius + 10) < 9 && Math.cos(angle) * radius > -30) continue
      const tree = new THREE.Group()
      tree.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius + 3)
      tree.scale.setScalar(0.65 + (i % 5) * 0.12)
      const t = new THREE.Mesh(trunk, mat(i % 3 ? '#594836' : '#71543b', 1))
      t.position.y = 1.8
      t.castShadow = true
      const crown = new THREE.Mesh(leaf, mat(i % 4 ? '#2c6141' : '#4e8050', 0.98))
      crown.position.y = 4.0
      crown.castShadow = true
      tree.add(t, crown)
      this.vegetation.add(tree)
    }
  }

  private ensureFence(building: BuildingState): void {
    if (this.electricLines.has(building.id)) return
    const geometry = new THREE.BufferGeometry()
    const points: number[] = []
    const size = building.type === 'gate' ? 8 : 9
    const y = 2.25
    for (const [x, z] of [[-size, -size], [size, -size], [size, size], [-size, size], [-size, -size]] as Array<[number, number]>) {
      points.push(building.x + x, y, building.z + z, building.x + (x === -size ? -size : size), y, building.z + (z === -size ? size : -size))
    }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    const line = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: COLORS.electric, transparent: true, opacity: 0.76 }))
    line.userData.buildingId = building.id
    this.electricLines.set(building.id, line)
    this.scene.add(line)
    for (const [x, z] of [[-size, -size], [size, -size], [size, size], [-size, size]] as Array<[number, number]>) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 2.5, 8), mat(COLORS.steel, 0.5))
      post.position.set(building.x + x, 1.25, building.z + z)
      post.castShadow = true
      this.scene.add(post)
    }
  }

  private rebuildVisitors(count: number): void {
    this.visitors.clear()
    const body = new THREE.CapsuleGeometry(0.18, 0.58, 3, 8)
    const head = new THREE.SphereGeometry(0.2, 8, 6)
    for (let i = 0; i < Math.min(80, Math.max(0, count)); i += 1) {
      const visitor = new THREE.Group()
      const shirt = new THREE.Mesh(body, mat(i % 3 ? '#d3d6c7' : '#d68f4e', 0.86))
      shirt.position.y = 0.55
      const face = new THREE.Mesh(head, mat('#bf8d70', 0.92))
      face.position.y = 1.15
      visitor.add(shirt, face)
      visitor.userData = { phase: (i / Math.max(1, count)) * Math.PI * 2, offset: i * 0.81, speed: 0.25 + (i % 5) * 0.04, radius: 4 + (i % 7) * 0.6 }
      this.visitors.add(visitor)
    }
    this.lastVisitorCount = count
  }

  private applyWeather(weather: ParkState['weather'], progress: number): void {
    const rain = weather === 'rain' || weather === 'storm'
    this.scene.fog = new THREE.Fog(weather === 'storm' ? '#283a43' : '#718b87', weather === 'storm' ? 22 : 38, weather === 'storm' ? 110 : 180)
    this.sun.intensity = weather === 'storm' ? 0.8 : 2.2 + Math.sin(progress * Math.PI * 2) * 0.65
    this.scene.userData.rain = rain
  }
}

function createBuilding(building: BuildingState): THREE.Group {
  const root = new THREE.Group()
  const base = new THREE.Mesh(new THREE.BoxGeometry(building.type === 'road' ? 8 : 4.8, 0.36, building.type === 'road' ? 2 : 4), mat(building.type === 'command' ? '#263b3b' : COLORS.concrete, 0.8))
  base.position.y = 0.18
  base.receiveShadow = true
  root.add(base)
  const accent = mat(building.type === 'vet' ? '#b85b51' : building.type === 'lab' ? '#7eb5ae' : COLORS.amber, 0.46)
  if (building.type === 'road') {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.04, 0.16), new THREE.MeshBasicMaterial({ color: '#e8d29c' }))
    stripe.position.y = 0.4
    root.add(stripe)
    return root
  }
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.1 + building.level * 0.3, 3), mat(building.type === 'command' ? '#233b41' : '#8a9386', 0.76))
  body.position.y = 1.35
  body.castShadow = true
  root.add(body)
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.8, 1.0, 4), accent)
  roof.position.y = 2.75 + building.level * 0.3
  roof.rotation.y = Math.PI / 4
  roof.castShadow = true
  root.add(roof)
  const sign = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.34, 0.08), new THREE.MeshStandardMaterial({ color: '#101a1a', emissive: COLORS.waterGlow, emissiveIntensity: building.powered ? 0.62 : 0.04 }))
  sign.position.set(0, 1.8, 1.55)
  root.add(sign)
  if (building.type === 'gate') {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.24, 8, 24, Math.PI), new THREE.MeshStandardMaterial({ color: COLORS.steel, roughness: 0.45, metalness: 0.65 }))
    arch.rotation.z = Math.PI
    arch.position.y = 3.1
    root.add(arch)
  }
  return root
}

const MODEL_TARGET_LENGTH: Partial<Record<Species, number>> = { 'T-Rex': 7.2, Triceratops: 5.8 }

function createDinosaurModel(source: DinosaurModelAsset, species: Species): DinosaurModelRuntime {
  const root = new THREE.Group()
  const axis = new THREE.Group()
  const modelRoot = cloneSkeleton(source.scene)
  axis.add(modelRoot)
  axis.updateMatrixWorld(true)
  const originalBounds = new THREE.Box3().setFromObject(axis)
  const originalSize = originalBounds.getSize(new THREE.Vector3())
  if (originalSize.z > originalSize.x) axis.rotation.y = Math.PI / 2
  axis.updateMatrixWorld(true)

  const bounds = new THREE.Box3().setFromObject(axis)
  const size = bounds.getSize(new THREE.Vector3())
  const targetLength = MODEL_TARGET_LENGTH[species] ?? Math.max(size.x, size.z)
  axis.scale.setScalar(targetLength / Math.max(size.x, size.z, 0.001))
  axis.updateMatrixWorld(true)
  const scaledBounds = new THREE.Box3().setFromObject(axis)
  const center = scaledBounds.getCenter(new THREE.Vector3())
  axis.position.set(-center.x, -scaledBounds.min.y, -center.z)
  axis.traverse(object => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true
      object.receiveShadow = true
    }
  })
  root.add(axis)
  const mixer = source.animations.length ? new THREE.AnimationMixer(modelRoot) : undefined
  const actions: Partial<Record<DinoActionName, THREE.AnimationAction>> = {}
  const idleClip = source.animations.find(clip => /idle/i.test(clip.name))
  const walkClip = source.animations.find(clip => /walk/i.test(clip.name))
  if (mixer && idleClip) {
    actions.idle = mixer.clipAction(idleClip).setLoop(THREE.LoopRepeat, Infinity)
  }
  if (mixer && walkClip) {
    actions.walk = mixer.clipAction(walkClip).setLoop(THREE.LoopRepeat, Infinity)
  }
  return { root, modelRoot, mixer, actions, forwardYaw: inferForwardYaw(modelRoot) }
}

function inferForwardYaw(modelRoot: THREE.Object3D): number {
  modelRoot.updateMatrixWorld(true)
  const headBones: THREE.Bone[] = []
  const tailBones: THREE.Bone[] = []
  const pelvisBones: THREE.Bone[] = []
  const rootBones: THREE.Bone[] = []
  modelRoot.traverse(object => {
    if (!(object instanceof THREE.Bone)) return
    const name = object.name.toLowerCase()
    if (/head|skull/.test(name)) headBones.push(object)
    if (/tail/.test(name)) tailBones.push(object)
    else if (/hip|pelvis/.test(name)) pelvisBones.push(object)
    else if (/root/.test(name)) rootBones.push(object)
  })
  const rearBones = tailBones.length ? tailBones : pelvisBones.length ? pelvisBones : rootBones
  if (!headBones.length || !rearBones.length) return Math.PI / 2
  const center = (bones: THREE.Bone[]) => {
    const position = new THREE.Vector3()
    for (const bone of bones) position.add(new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld))
    return position.multiplyScalar(1 / bones.length)
  }
  const direction = center(headBones).sub(center(rearBones))
  if (direction.lengthSq() < 1e-8) return Math.PI / 2
  return Math.atan2(direction.x, direction.z)
}

function transitionDinoAction(visual: DinoMesh, name: DinoActionName | undefined): void {
  if (!visual.mixer || visual.activeAction === name) return
  const previous = visual.activeAction ? visual.actions[visual.activeAction] : undefined
  const next = name ? visual.actions[name] : undefined
  if (name && !next) return
  visual.fadingAction = undefined
  if (next) {
    // The source T-Rex clips over-lift its feet at full weight; blend against the grounded bind pose.
    const weight = visual.root.userData.species === 'T-Rex' ? (name === 'idle' ? 0.1 : 0.25) : 1
    next.stopFading().reset()
    next.setEffectiveTimeScale(1).setEffectiveWeight(weight).play()
    if (previous) {
      previous.stopFading().crossFadeTo(next, 0.24, false)
      visual.fadingAction = previous
    } else {
      next.fadeIn(0.2)
    }
  } else if (previous) {
    previous.stopFading().fadeOut(0.24)
    visual.fadingAction = previous
  }
  visual.activeAction = name
}

function createDinosaur(species: Species): THREE.Group {
  const root = new THREE.Group()
  const palette: Record<Species, { body: string; belly: string; eye: string }> = {
    'T-Rex': { body: '#5d6d56', belly: '#b7a672', eye: '#f4c46b' },
    Velociraptor: { body: '#4a6661', belly: '#9bb2a0', eye: '#d3efae' },
    Triceratops: { body: '#6f7860', belly: '#c0ad83', eye: '#ffcf73' },
    Brachiosaurus: { body: '#557f68', belly: '#a9bf83', eye: '#d8efb7' },
    Spinosaurus: { body: '#536b6e', belly: '#b7a77c', eye: '#f2b057' },
    Ankylosaurus: { body: '#5f7154', belly: '#afaa76', eye: '#e8d271' },
    Stegosaurus: { body: '#617c67', belly: '#c1ad7d', eye: '#f5c66c' },
  }
  const colors = palette[species]
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), mat(colors.body, 0.95))
  body.scale.set(1.6, 0.85, 0.78)
  body.position.y = species === 'Brachiosaurus' ? 2.5 : 1.2
  body.castShadow = true
  root.add(body)
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.92, 16, 10), mat(colors.belly, 0.94))
  belly.scale.set(1.2, 0.42, 0.68)
  belly.position.set(0, body.position.y - 0.27, 0.24)
  root.add(belly)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.6, species === 'Brachiosaurus' ? 3.0 : 1.1, 12), mat(colors.body, 0.95))
  neck.position.set(0.88, species === 'Brachiosaurus' ? 3.8 : 1.95, 0.15)
  neck.rotation.z = species === 'Brachiosaurus' ? -0.12 : -0.46
  neck.castShadow = true
  root.add(neck)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.58, 16, 10), mat(colors.body, 0.93))
  head.scale.set(1.3, 0.78, 1.05)
  head.position.set(1.48, species === 'Brachiosaurus' ? 5.1 : 2.25, 0.14)
  head.castShadow = true
  root.add(head)
  const snout = new THREE.Mesh(new THREE.BoxGeometry(species === 'T-Rex' || species === 'Spinosaurus' ? 1.0 : 0.62, 0.34, 0.66), mat(colors.belly, 0.92))
  snout.position.set(2.0, head.position.y - 0.06, 0.14)
  root.add(snout)
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.5, species === 'Brachiosaurus' ? 4.6 : 3.3, 12), mat(colors.body, 0.95))
  tail.rotation.z = -Math.PI / 2.25
  tail.position.set(-1.6, body.position.y + 0.1, 0)
  tail.castShadow = true
  root.add(tail)
  const legCount = species === 'Brachiosaurus' ? 4 : 2
  const legs: THREE.Object3D[] = []
  for (let i = 0; i < legCount; i += 1) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, species === 'Brachiosaurus' ? 2.3 : 1.3, 9), mat(colors.body, 0.95))
    leg.position.set(i % 2 ? -0.62 : 0.55, body.position.y - 0.72, i < 2 ? -0.36 : 0.38)
    if (species === 'Brachiosaurus') leg.position.y = 1.15
    leg.rotation.z = (i % 2 ? -1 : 1) * 0.06
    leg.castShadow = true
    root.add(leg)
    legs.push(leg)
  }
  if (species === 'Triceratops') {
    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.85, 8), new THREE.MeshStandardMaterial({ color: '#ded3a9', roughness: 0.8 }))
      horn.position.set(1.92, 2.62, side * 0.28)
      horn.rotation.z = -Math.PI / 2
      root.add(horn)
    }
    const frill = new THREE.Mesh(new THREE.CircleGeometry(0.82, 16), mat('#8b9970', 0.9))
    frill.position.set(1.1, 2.4, 0.18)
    frill.rotation.y = Math.PI / 2
    root.add(frill)
  }
  if (species === 'Stegosaurus') {
    for (let i = 0; i < 7; i += 1) {
      const plate = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.72, 4), mat('#b47b54', 0.9))
      plate.position.set(-1.15 + i * 0.42, 2.0 + Math.sin(i * 0.6) * 0.15, 0)
      plate.rotation.z = Math.PI / 2
      root.add(plate)
    }
  }
  if (species === 'Spinosaurus') {
    for (let i = 0; i < 7; i += 1) {
      const sail = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.5, 4), mat('#8f5f4c', 0.85))
      sail.position.set(-1.0 + i * 0.33, 2.05 + Math.sin(i * 0.65) * 0.12, 0)
      sail.rotation.z = Math.PI / 2
      root.add(sail)
    }
  }
  const eyes: THREE.Mesh[] = []
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshStandardMaterial({ color: colors.eye, emissive: colors.eye, emissiveIntensity: 0.7 }))
    eye.position.set(1.76, head.position.y + 0.2, 0.42 * side)
    root.add(eye)
    eyes.push(eye)
  }
  root.userData.legs = legs
  root.userData.eyes = eyes
  return root
}

function mat(color: string, roughness: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.03 })
}

function disposeTree(root: THREE.Object3D): void {
  root.traverse(object => {
    const mesh = object as THREE.Mesh
    mesh.geometry?.dispose?.()
    const material = mesh.material
    for (const current of Array.isArray(material) ? material : material ? [material] : []) current.dispose?.()
  })
}
