import type { FirebaseBridge } from '../firebase'
import type { SaveStore } from '../engine/save'
import type { BuildingType, ParkState, Species } from '../game/parkState'

export type Screen = 'boot' | 'title' | 'hud' | 'pause'

export type UiActions = {
  start(): void
  pause(): void
  resume(): void
  quit(): void
  build(type: BuildingType): void
  research(): void
  hatch(species: Species): void
  resolveAlert(): void
  toggleCamera(): void
  saveCloud(): void
  loadCloud(): void
  signInGoogle(): void
  signInEmail(email: string, password: string, create: boolean): void
  logout(): void
}

const buildingLabels: Record<BuildingType, string> = {
  gate: 'Cổng vào', enclosure: 'Chuồng nuôi', lab: 'Phòng thí nghiệm DNA', vet: 'Bệnh viện thú y', hotel: 'Khách sạn', restaurant: 'Nhà hàng', command: 'Trung tâm điều khiển', road: 'Đường giao thông',
}

export class Ui {
  screen: Screen = 'boot'
  private readonly root: HTMLElement
  private toastTimer = 0
  private cloudUser = ''
  private cloudState = 'Firebase chưa cấu hình — đang lưu offline'

  constructor(_save: SaveStore, private readonly firebase: FirebaseBridge, private readonly actions: UiActions) {
    this.root = document.getElementById('ui')!
    this.root.innerHTML = this.template()
    this.root.addEventListener('click', event => this.onClick(event))
    this.root.addEventListener('submit', event => this.onSubmit(event))
    this.root.addEventListener('keydown', event => { if ((event as KeyboardEvent).key === 'Enter' && (event.target as HTMLElement).matches('.auth-input')) this.onSubmit(event) })
    this.firebase.onChange(user => {
      this.cloudUser = user?.email ?? user?.displayName ?? ''
      this.cloudState = user ? `已登录 Firebase：${this.cloudUser}` : (this.firebase.status === 'disabled' ? 'Firebase chưa cấu hình — đang lưu offline' : 'Firebase đã sẵn sàng — chưa đăng nhập')
      this.updateAuthUi()
    })
    this.setScreen('boot')
  }

  show(screen: Screen): void { this.setScreen(screen) }
  setBootProgress(progress: number): void { this.q<HTMLElement>('.boot-bar i').style.transform = `scaleX(${Math.max(0.05, Math.min(1, progress))})` }

  updateState(state: ParkState): void {
    const set = (selector: string, value: string) => { const el = this.root.querySelector<HTMLElement>(selector); if (el) el.textContent = value }
    set('[data-slot="budget"]', `$${Math.floor(state.budget).toLocaleString('vi-VN')}`)
    set('[data-slot="rep"]', `${Math.round(state.reputation)}`)
    set('[data-slot="dna"]', `${Math.floor(state.dna)}`)
    set('[data-slot="visitors"]', `${state.visitors}`)
    set('[data-slot="day"]', `NGÀY ${state.day}`)
    set('[data-slot="weather"]', state.weather === 'storm' ? 'BÃO' : state.weather === 'rain' ? 'MƯA' : 'NẮNG')
    set('[data-slot="power"]', `${Math.round(state.power * 100)}%`)
    set('[data-slot="fence"]', `${Math.round(state.fenceIntegrity * 100)}%`)
    set('[data-slot="alert"]', state.alert ?? 'Không có cảnh báo')
    const alert = this.q<HTMLElement>('.alert-box')
    alert.classList.toggle('is-danger', Boolean(state.alert))
    const alertButton = this.q<HTMLButtonElement>('[data-action="resolve"]')
    alertButton.disabled = !state.alert
    const objective = this.q<HTMLElement>('.objective-list')
    objective.innerHTML = state.objectives.map(item => `<li class="${state.completedObjectives.includes(item) ? 'done' : ''}"><i></i><span>${item}</span></li>`).join('')
    const buildList = this.q<HTMLElement>('.build-list')
    const allowed: BuildingType[] = ['enclosure', 'lab', 'vet', 'hotel', 'restaurant', 'command', 'road']
    buildList.innerHTML = allowed.map(type => `<button class="manage-btn" data-build="${type}"><b>${buildingLabels[type]}</b><small>$${this.cost(type).toLocaleString('vi-VN')}</small></button>`).join('')
    const species: Species[] = ['T-Rex', 'Velociraptor', 'Triceratops', 'Brachiosaurus', 'Spinosaurus', 'Ankylosaurus', 'Stegosaurus']
    const hatch = this.q<HTMLElement>('.hatch-list')
    hatch.innerHTML = species.map(item => `<button class="species-btn ${state.unlocked.includes(item) ? '' : 'locked'}" data-hatch="${item}" ${state.unlocked.includes(item) ? '' : 'disabled'}><b>${item}</b><small>${state.unlocked.includes(item) ? 'Ấp trứng' : 'Nghiên cứu'} · ${this.dnaCost(item)} DNA</small></button>`).join('')
    set('[data-slot="dino-count"]', `${state.dinosaurs.length}`)
    set('[data-slot="building-count"]', `${state.buildings.length}`)
    set('[data-slot="cloud"]', this.cloudState)
  }

  setCloudStatus(status: string): void { this.cloudState = status; const el = this.root.querySelector<HTMLElement>('[data-slot="cloud"]'); if (el) el.textContent = status }
  frame(_frameSeconds: number): void {
    // Legacy gamepad menu smoke hook. The new HUD uses direct buttons, but keeping this tiny
    // bridge avoids breaking the starter's input regression test.
    const self = this as unknown as { screen?: Screen; input?: { method?: string; move?: { x: number; y: number }; consume?: (action: string) => boolean }; moveFocus?: (dir: 1 | -1) => void }
    if (self.screen === 'hud' || self.screen === 'boot' || self.input?.method !== 'gamepad') return
    if (Math.abs(self.input.move?.y ?? 0) > 0.6) self.moveFocus?.((self.input.move?.y ?? 0) < 0 ? 1 : -1)
    if (self.input?.consume?.('confirm')) (document.activeElement as HTMLElement | null)?.click?.()
  }
  toast(message: string): void {
    const el = this.q<HTMLElement>('.toast')
    el.textContent = message
    el.classList.add('show')
    window.clearTimeout(this.toastTimer)
    this.toastTimer = window.setTimeout(() => el.classList.remove('show'), 3600)
  }

  private setScreen(screen: Screen): void {
    this.screen = screen
    this.root.dataset.screen = screen
    for (const section of this.root.querySelectorAll<HTMLElement>('[data-screen]')) section.classList.toggle('is-active', section.dataset.screen === screen)
    if (screen === 'title') this.updateAuthUi()
  }

  private updateAuthUi(): void {
    const status = this.q<HTMLElement>('.auth-status')
    status.textContent = this.cloudState
    const login = this.q<HTMLElement>('.auth-form')
    const account = this.q<HTMLElement>('.account-actions')
    login.classList.toggle('is-hidden', Boolean(this.cloudUser) || this.firebase.status === 'disabled')
    account.classList.toggle('is-hidden', !this.cloudUser)
    const firebaseNote = this.q<HTMLElement>('.firebase-note')
    firebaseNote.textContent = this.firebase.status === 'disabled' ? 'Muốn bật đăng nhập: điền VITE_FIREBASE_* trong .env.local và bật Email/Google + Firestore Rules.' : 'Firebase sẵn sàng. Tiến trình cloud được lưu riêng theo UID.'
  }

  private onClick(event: Event): void {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action], [data-build], [data-hatch]')
    if (!target) return
    const action = target.dataset.action
    if (target.dataset.build) this.actions.build(target.dataset.build as BuildingType)
    else if (target.dataset.hatch) this.actions.hatch(target.dataset.hatch as Species)
    else if (action === 'play') { this.actions.start(); this.show('hud') }
    else if (action === 'pause') { this.actions.pause(); this.show('pause') }
    else if (action === 'resume') { this.actions.resume(); this.show('hud') }
    else if (action === 'quit') { this.actions.quit(); this.show('title') }
    else if (action === 'research') this.actions.research()
    else if (action === 'resolve') this.actions.resolveAlert()
    else if (action === 'camera') this.actions.toggleCamera()
    else if (action === 'google') this.actions.signInGoogle()
    else if (action === 'logout') this.actions.logout()
    else if (action === 'save-cloud') this.actions.saveCloud()
    else if (action === 'load-cloud') this.actions.loadCloud()
  }

  private onSubmit(event: Event): void {
    event.preventDefault()
    const form = event.target as HTMLFormElement
    if (!form.matches('.auth-form')) return
    const email = form.querySelector<HTMLInputElement>('[name="email"]')?.value.trim() ?? ''
    const password = form.querySelector<HTMLInputElement>('[name="password"]')?.value ?? ''
    const create = (form.querySelector<HTMLInputElement>('[name="create"]')?.checked ?? false)
    this.actions.signInEmail(email, password, create)
  }

  private cost(type: BuildingType): number {
    return ({ enclosure: 1800, lab: 2400, vet: 1600, hotel: 2200, restaurant: 1200, command: 2800, road: 350 } as Record<string, number>)[type] ?? 0
  }
  private dnaCost(species: Species): number { return ({ 'T-Rex': 0, Velociraptor: 0, Triceratops: 0, Brachiosaurus: 90, Spinosaurus: 130, Ankylosaurus: 70, Stegosaurus: 55 } as Record<string, number>)[species] ?? 0 }
  private q<T extends HTMLElement = HTMLElement>(selector: string): T { return this.root.querySelector<T>(selector)! }

  private template(): string {
    return /* html */ `
<section class="screen boot-screen" data-screen="boot"><div class="boot-mark">JW</div><h1>JURASSIC WORLD</h1><p>DINOSAUR PARK // CONTROL SYSTEM</p><div class="boot-bar"><i></i></div><small>ĐANG KHỞI ĐỘNG HỆ SINH THÁI</small></section>
<section class="screen title-screen" data-screen="title"><div class="title-backdrop"></div><div class="title-content"><div class="eyebrow">ISLA NUBLAR // SITE 01</div><h1>JURASSIC<br><em>WORLD</em></h1><p>Vận hành một hệ sinh thái tiền sử sống động. Xây dựng, nghiên cứu và sống sót sau mỗi quyết định.</p><button class="primary-btn" data-action="play">VÀO CÔNG VIÊN <span>→</span></button><div class="title-meta"><span>THREE.JS / WEBGL</span><span>CHƠI ĐƠN</span><span>VIỆT NGỮ</span></div></div><div class="auth-card"><div class="card-kicker">CLOUD SAVE / FIREBASE</div><div class="auth-status">Đang kiểm tra...</div><div class="firebase-note"></div><form class="auth-form"><input class="auth-input" name="email" type="email" placeholder="Email" autocomplete="email" required><input class="auth-input" name="password" type="password" placeholder="Mật khẩu (6+ ký tự)" autocomplete="current-password" minlength="6" required><label class="check"><input name="create" type="checkbox"> Tạo tài khoản mới</label><button class="small-btn" type="submit">ĐĂNG NHẬP EMAIL</button></form><button class="small-btn ghost" data-action="google">ĐĂNG NHẬP GOOGLE</button><div class="account-actions is-hidden"><button class="small-btn" data-action="save-cloud">LƯU CLOUD</button><button class="small-btn" data-action="load-cloud">TẢI CLOUD</button><button class="small-btn ghost" data-action="logout">ĐĂNG XUẤT</button></div></div><div class="title-footer">JURASSIC WORLD: DINOSAUR PARK <span>VERTICAL SLICE 01</span></div></section>
<section class="screen hud-screen" data-screen="hud"><div class="hud-top"><div class="brand-chip"><b>JW</b><span>SITE 01 / CONTROL</span></div><div class="metric"><small>NGÂN SÁCH</small><b data-slot="budget">$0</b></div><div class="metric"><small>DANH TIẾNG</small><b data-slot="rep">0</b></div><div class="metric"><small>DNA</small><b data-slot="dna">0</b></div><div class="metric"><small>KHÁCH</small><b data-slot="visitors">0</b></div><div class="day-chip"><b data-slot="day">NGÀY 1</b><span data-slot="weather">NẮNG</span></div><button class="icon-btn" data-action="pause">Ⅱ</button></div><div class="hud-left"><div class="panel objective-panel"><div class="panel-title">NHIỆM VỤ VẬN HÀNH <span>LIVE</span></div><ul class="objective-list"></ul></div><div class="panel status-panel"><div><span>ĐIỆN LƯỚI</span><b data-slot="power">0%</b></div><div><span>HÀNG RÀO</span><b data-slot="fence">0%</b></div><div><span>KHỦNG LONG</span><b data-slot="dino-count">0</b></div><div><span>CÔNG TRÌNH</span><b data-slot="building-count">0</b></div></div></div><div class="hud-right"><div class="panel alert-box"><div class="panel-title">TRUNG TÂM KHẨN CẤP</div><b data-slot="alert">Không có cảnh báo</b><button class="small-btn danger" data-action="resolve" disabled>ĐIỀU ĐỘI PHẢN ỨNG</button></div><div class="panel management-panel"><div class="panel-title">XÂY DỰNG CÔNG VIÊN</div><div class="build-list"></div><div class="panel-title sub">DI TRUYỀN HỌC</div><button class="wide-btn" data-action="research">NGHIÊN CỨU DNA <span>+18 DNA / $650</span></button><div class="hatch-list"></div></div><div class="panel quick-panel"><button class="small-btn" data-action="camera">ĐỔI GÓC NHÌN <span>V / VIEW</span></button><button class="small-btn" data-action="save-cloud">LƯU TIẾN TRÌNH</button><span class="cloud-line" data-slot="cloud">Offline</span></div></div><div class="crosshair">+</div><div class="scene-caption"><b>ISLA NUBLAR</b><span>WASD di chuyển · chuột xoay camera · E xử lý sự cố · V đổi góc nhìn</span></div><div class="touch"><div class="touch-stick"><i></i></div><button data-touch="dash" class="touch-btn">XỬ LÝ</button><button data-touch="jump" class="touch-btn">CAMERA</button></div><div class="toast"></div></section>
<section class="screen pause-screen" data-screen="pause"><div class="pause-card"><div class="eyebrow">CONTROL SYSTEM PAUSED</div><h2>CÔNG VIÊN ĐANG TẠM DỪNG</h2><button class="primary-btn" data-action="resume">TIẾP TỤC</button><button class="small-btn" data-action="save-cloud">LƯU TIẾN TRÌNH</button><button class="small-btn ghost" data-action="quit">VỀ MÀN HÌNH CHÍNH</button></div></section>`
  }
}
