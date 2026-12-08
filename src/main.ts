import './styles/main.css'
import { Audio } from './engine/audio'
import { Assets, type DinosaurModelAsset } from './engine/assets'
import { Input } from './engine/input'
import { GameLoop } from './engine/loop'
import { SAVE_KEY, SaveStore } from './engine/save'
import { FirebaseBridge } from './firebase'
import { Game } from './game/game'
import { ParkStore, type Species } from './game/parkState'
import { TouchControls } from './ui/touch'
import { Ui } from './ui/ui'

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!
  const settings = new SaveStore()
  const parkStore = new ParkStore()
  const firebase = new FirebaseBridge()
  const input = new Input(canvas)
  const audio = new Audio()
  const ui = new Ui(settings, firebase, {
    start: () => { game?.start(); ui.updateState(game!.state) },
    pause: () => { game?.pause() },
    resume: () => { game?.resume() },
    quit: () => { game?.toTitle(); input.unlockPointer() },
    build: type => game?.build(type),
    research: () => game?.research(),
    hatch: species => game?.hatch(species),
    resolveAlert: () => game?.resolveAlert(),
    toggleCamera: () => game?.toggleCamera(),
    saveCloud: () => void saveCloud(),
    loadCloud: () => void loadCloud(),
    signInGoogle: () => void signInGoogle(),
    signInEmail: (email, password, create) => void signInEmail(email, password, create),
    logout: () => void logout(),
  })
  ui.setBootProgress(0.12)
  const assets = new Assets()
  let game: Game | undefined
  let syncTimer = 0

  const saveLocal = () => {
    if (!game) return
    parkStore.replace(game.state)
  }
  const scheduleCloudSave = () => {
    saveLocal()
    window.clearTimeout(syncTimer)
    syncTimer = window.setTimeout(() => { if (firebase.user) void saveCloud() }, 1000)
  }
  const saveCloud = async () => {
    if (!game) return
    parkStore.replace(game.state)
    if (!firebase.user) {
      ui.setCloudStatus(firebase.status === 'disabled' ? 'Offline: đã lưu localStorage' : 'Đăng nhập Firebase để lưu cloud')
      ui.toast(firebase.status === 'disabled' ? 'Đã lưu offline trên thiết bị này.' : 'Chưa đăng nhập Firebase.')
      return
    }
    try {
      ui.setCloudStatus('Đang đồng bộ Firebase...')
      await firebase.save(game.state)
      ui.setCloudStatus(`Đã đồng bộ cloud: ${firebase.user.email ?? firebase.user.displayName ?? 'tài khoản'}`)
      ui.toast('Tiến trình đã được lưu lên Firebase.')
    } catch (error) {
      ui.setCloudStatus('Cloud lỗi — localStorage vẫn an toàn')
      ui.toast(error instanceof Error ? error.message : 'Không thể lưu Firebase.')
    }
  }
  const loadCloud = async () => {
    if (!firebase.user) return ui.toast('Hãy đăng nhập Firebase trước khi tải cloud.')
    try {
      ui.setCloudStatus('Đang tải tiến trình cloud...')
      const saved = await firebase.load()
      if (!saved) return ui.toast('Tài khoản này chưa có tiến trình cloud.')
      game?.replacePark(saved.park)
      parkStore.replace(saved.park)
      ui.updateState(saved.park)
      ui.setCloudStatus('Đã tải tiến trình Firebase')
    } catch (error) {
      ui.toast(error instanceof Error ? error.message : 'Không thể tải Firebase.')
    }
  }
  const signInGoogle = async () => {
    try { await firebase.signInGoogle(); ui.toast('Đăng nhập Google thành công.') } catch (error) { ui.toast(error instanceof Error ? error.message : 'Đăng nhập Google thất bại.') }
  }
  const signInEmail = async (email: string, password: string, create: boolean) => {
    try { await firebase.signInEmail(email, password, create); ui.toast(create ? 'Đã tạo tài khoản Firebase.' : 'Đăng nhập email thành công.') } catch (error) { ui.toast(error instanceof Error ? error.message : 'Đăng nhập email thất bại.') }
  }
  const logout = async () => {
    try { await firebase.logout(); ui.toast('Đã đăng xuất Firebase. Game vẫn lưu offline.') } catch (error) { ui.toast(error instanceof Error ? error.message : 'Đăng xuất thất bại.') }
  }

  const [{ Renderer }] = await Promise.all([import('./engine/renderer')])
  ui.setBootProgress(0.42)
  const renderer = new Renderer(canvas, settings.data.quality)
  ui.setBootProgress(0.58)
  const dinosaurModels: Partial<Record<Species, DinosaurModelAsset>> = {}
  const modelProgress = assets.onProgress(progress => ui.setBootProgress(0.58 + progress * 0.22))
  const modelFiles = [
    ['T-Rex', ['assets/models/dinosaurs/trex-animated.glb', 'assets/models/dinosaurs/trex.glb']],
    ['Triceratops', ['assets/models/dinosaurs/triceratops-animated.glb', 'assets/models/dinosaurs/triceratops.glb']],
  ] as const
  await Promise.all(modelFiles.map(async ([species, urls]) => {
    for (const url of urls) {
      try {
        const model = await assets.gltf(url)
        const hasExpectedAnimation = species === 'T-Rex'
          ? model.animations.some(clip => /idle/i.test(clip.name)) && model.animations.some(clip => /walk/i.test(clip.name))
          : model.animations.some(clip => /walk/i.test(clip.name))
        if (url.includes('-animated') && !hasExpectedAnimation) throw new Error('Thiếu animation clip bắt buộc trong GLB.')
        dinosaurModels[species] = model
        return
      } catch (error) {
        console.warn(`Không tải được model ${species} ở ${url}; thử bản dự phòng.`, error)
      }
    }
    console.warn(`Không tải được model 3D ${species}; dùng model procedural.`)
  }))
  modelProgress()
  game = new Game(renderer, input, audio, {
    changed: state => { parkStore.replace(state); ui.updateState(state); scheduleCloudSave() },
    event: (message, kind) => ui.toast(`${kind === 'danger' ? '⚠ ' : ''}${message}`),
    popup: message => ui.toast(message),
  }, parkStore.data, dinosaurModels)
  ui.setBootProgress(0.84)
  ui.updateState(game.state)
  ui.setBootProgress(1)

  const loop = new GameLoop({
    beforeFrame: frameSeconds => input.update(frameSeconds),
    step: dt => game?.step(dt),
    render: (_alpha, frameSeconds) => {
      if (!game) return
      if (input.consume('pause')) {
        if (game.mode === 'playing') { game.pause(); ui.show('pause'); input.unlockPointer() }
        else if (game.mode === 'paused') { game.resume(); ui.show('hud'); input.lockPointer() }
      }
      game.render(frameSeconds)
      if (game.mode === 'playing') ui.updateState(game.state)
      loop.paused = false
    },
  })
  loop.start()
  new TouchControls(document.getElementById('ui')!, input, () => game?.mode === 'playing')

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game?.mode === 'playing') { game.pause(); ui.show('pause'); input.unlockPointer() }
  })
  canvas.addEventListener('click', () => { if (game?.mode === 'playing') input.lockPointer() })
  window.addEventListener('beforeunload', () => { if (game) parkStore.replace(game.state); firebase.dispose() })
  ;(window as unknown as { __game: unknown }).__game = { game, ui, input, save: settings, parkStore, firebase }

  // Prevent the old starter's local save key from affecting first-load semantics while preserving settings.
  if (safeGet(SAVE_KEY) === null) settings.update({ quality: settings.data.quality })
  window.setTimeout(() => ui.show('title'), 380)
}

function safeGet(key: string): string | null { try { return localStorage.getItem(key) } catch { return null } }

boot().catch(error => {
  console.error(error)
  const el = document.getElementById('ui')
  if (el) el.innerHTML = `<div class="fatal">Không thể khởi động công viên: ${String((error as Error)?.message ?? error).replace(/[<>&]/g, '')}</div>`
})
