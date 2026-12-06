export type Species = 'T-Rex' | 'Velociraptor' | 'Triceratops' | 'Brachiosaurus' | 'Spinosaurus' | 'Ankylosaurus' | 'Stegosaurus'
export type BuildingType = 'gate' | 'enclosure' | 'lab' | 'vet' | 'hotel' | 'restaurant' | 'command' | 'road'
export type Weather = 'clear' | 'rain' | 'storm'

export type BuildingState = {
  id: string
  type: BuildingType
  x: number
  z: number
  level: number
  powered: boolean
}

export type DinoState = {
  id: string
  species: Species
  x: number
  z: number
  hunger: number
  energy: number
  health: number
  escaped: boolean
  age: number
}

export type ParkState = {
  version: 1
  budget: number
  reputation: number
  dna: number
  research: number
  day: number
  dayProgress: number
  weather: Weather
  power: number
  fenceIntegrity: number
  alert: string | null
  alertTimer: number
  unlocked: Species[]
  buildings: BuildingState[]
  dinosaurs: DinoState[]
  visitors: number
  objectives: string[]
  completedObjectives: string[]
}

export const BUILDING_COST: Record<BuildingType, number> = {
  gate: 0,
  enclosure: 1800,
  lab: 2400,
  vet: 1600,
  hotel: 2200,
  restaurant: 1200,
  command: 2800,
  road: 350,
}

export const SPECIES_DNA_COST: Record<Species, number> = {
  'T-Rex': 0,
  Velociraptor: 0,
  Triceratops: 0,
  Brachiosaurus: 90,
  Spinosaurus: 130,
  Ankylosaurus: 70,
  Stegosaurus: 55,
}

export const SPECIES_SCALE: Record<Species, number> = {
  'T-Rex': 2.9,
  Velociraptor: 1.05,
  Triceratops: 1.65,
  Brachiosaurus: 3.8,
  Spinosaurus: 3.15,
  Ankylosaurus: 1.45,
  Stegosaurus: 1.55,
}

export const SPECIES_DIET: Record<Species, 'carnivore' | 'herbivore'> = {
  'T-Rex': 'carnivore',
  Velociraptor: 'carnivore',
  Triceratops: 'herbivore',
  Brachiosaurus: 'herbivore',
  Spinosaurus: 'carnivore',
  Ankylosaurus: 'herbivore',
  Stegosaurus: 'herbivore',
}

export function defaultParkState(): ParkState {
  return {
    version: 1,
    budget: 12500,
    reputation: 48,
    dna: 120,
    research: 18,
    day: 1,
    dayProgress: 0.18,
    weather: 'clear',
    power: 0.96,
    fenceIntegrity: 0.94,
    alert: null,
    alertTimer: 0,
    unlocked: ['T-Rex', 'Velociraptor', 'Triceratops'],
    buildings: [
      { id: 'gate-1', type: 'gate', x: 0, z: 16, level: 1, powered: true },
      { id: 'command-1', type: 'command', x: -8, z: 12, level: 1, powered: true },
      { id: 'enclosure-1', type: 'enclosure', x: 0, z: -3, level: 1, powered: true },
      { id: 'lab-1', type: 'lab', x: 10, z: 10, level: 1, powered: true },
    ],
    dinosaurs: [
      { id: 'rex-1', species: 'T-Rex', x: -1.5, z: -2, hunger: 0.28, energy: 0.8, health: 1, escaped: false, age: 1.2 },
      { id: 'trike-1', species: 'Triceratops', x: 2.3, z: -4.3, hunger: 0.18, energy: 0.9, health: 1, escaped: false, age: 1.4 },
      { id: 'raptor-1', species: 'Velociraptor', x: 0.7, z: 1.2, hunger: 0.42, energy: 0.75, health: 1, escaped: false, age: 0.7 },
    ],
    visitors: 42,
    objectives: ['Xây trung tâm điều khiển', 'Ấp một cá thể khủng long', 'Đạt danh tiếng 60', 'Mở khóa Spinosaurus'],
    completedObjectives: ['Xây trung tâm điều khiển'],
  }
}

function finite(value: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

export function parsePark(raw: string | null): ParkState {
  const base = defaultParkState()
  if (!raw) return base
  try {
    const parsed = JSON.parse(raw) as Partial<ParkState>
    if (!parsed || parsed.version !== 1) return base
    const buildings = Array.isArray(parsed.buildings) ? parsed.buildings : base.buildings
    const dinosaurs = Array.isArray(parsed.dinosaurs) ? parsed.dinosaurs : base.dinosaurs
    return {
      ...base,
      ...parsed,
      budget: finite(parsed.budget, base.budget, 0),
      reputation: finite(parsed.reputation, base.reputation, 0, 100),
      dna: finite(parsed.dna, base.dna, 0),
      research: finite(parsed.research, base.research, 0),
      day: Math.max(1, Math.floor(finite(parsed.day, base.day, 1))),
      dayProgress: finite(parsed.dayProgress, base.dayProgress, 0, 1),
      power: finite(parsed.power, base.power, 0, 1),
      fenceIntegrity: finite(parsed.fenceIntegrity, base.fenceIntegrity, 0, 1),
      alert: typeof parsed.alert === 'string' ? parsed.alert : null,
      alertTimer: finite(parsed.alertTimer, 0, 0),
      unlocked: Array.isArray(parsed.unlocked) ? parsed.unlocked.filter((s): s is Species => s in SPECIES_SCALE) : base.unlocked,
      buildings: buildings.filter(b => b && typeof b === 'object' && typeof b.id === 'string' && b.type in BUILDING_COST).map(b => ({
        id: b.id,
        type: b.type as BuildingType,
        x: finite(b.x, 0),
        z: finite(b.z, 0),
        level: Math.max(1, Math.floor(finite(b.level, 1))),
        powered: b.powered !== false,
      })),
      dinosaurs: dinosaurs.filter(d => d && typeof d === 'object' && typeof d.id === 'string' && d.species in SPECIES_SCALE).map(d => ({
        id: d.id,
        species: d.species as Species,
        x: finite(d.x, 0),
        z: finite(d.z, 0),
        hunger: finite(d.hunger, 0.2, 0, 1),
        energy: finite(d.energy, 0.8, 0, 1),
        health: finite(d.health, 1, 0, 1),
        escaped: d.escaped === true,
        age: finite(d.age, 1, 0),
      })),
      visitors: Math.max(0, Math.floor(finite(parsed.visitors, base.visitors, 0))),
      objectives: Array.isArray(parsed.objectives) ? parsed.objectives.filter(v => typeof v === 'string').slice(0, 12) : base.objectives,
      completedObjectives: Array.isArray(parsed.completedObjectives) ? parsed.completedObjectives.filter(v => typeof v === 'string') : base.completedObjectives,
    }
  } catch {
    return base
  }
}

export const PARK_SAVE_KEY = 'jurassic-world.park.v1'

export class ParkStore {
  data: ParkState
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage) {
    let raw: string | null = null
    try { raw = this.storage?.getItem(PARK_SAVE_KEY) ?? null } catch { raw = null }
    this.data = parsePark(raw)
  }
  replace(next: ParkState): void { this.data = parsePark(JSON.stringify(next)); this.persist() }
  update(patch: Partial<ParkState>): void { this.data = { ...this.data, ...patch }; this.persist() }
  persist(): void { try { this.storage?.setItem(PARK_SAVE_KEY, JSON.stringify(this.data)) } catch { /* memory fallback */ } }
}
