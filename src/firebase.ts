import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithEmailAndPassword, signInWithPopup, signOut, createUserWithEmailAndPassword, type Auth, type User } from 'firebase/auth'
import { doc, getDoc, getFirestore, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore'
import type { ParkState } from './game/parkState'

export type FirebaseStatus = 'disabled' | 'ready' | 'signed-out' | 'signed-in' | 'error'
export type CloudSave = { park: ParkState; savedAt: number }

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

export function isFirebaseConfigured(): boolean {
  return Object.values(config).every(value => typeof value === 'string' && value.length > 0)
}

export class FirebaseBridge {
  status: FirebaseStatus = isFirebaseConfigured() ? 'ready' : 'disabled'
  user: User | null = null
  error = ''
  private app?: FirebaseApp
  private auth?: Auth
  private db?: Firestore
  private stopAuth?: () => void
  private listeners = new Set<(user: User | null, bridge: FirebaseBridge) => void>()

  constructor() {
    if (!isFirebaseConfigured()) return
    try {
      this.app = getApps().length ? getApp() : initializeApp(config)
      this.auth = getAuth(this.app)
      this.db = getFirestore(this.app)
      this.stopAuth = onAuthStateChanged(this.auth, user => {
        this.user = user
        this.status = user ? 'signed-in' : 'signed-out'
        this.notify()
      })
    } catch (error) {
      this.status = 'error'
      this.error = error instanceof Error ? error.message : 'Không thể khởi tạo Firebase.'
    }
  }

  onChange(listener: (user: User | null, bridge: FirebaseBridge) => void): () => void {
    this.listeners.add(listener)
    listener(this.user, this)
    return () => this.listeners.delete(listener)
  }

  private notify(): void { for (const listener of this.listeners) listener(this.user, this) }

  async signInGoogle(): Promise<void> {
    if (!this.auth) throw new Error('Firebase chưa được cấu hình.')
    await signInWithPopup(this.auth, new GoogleAuthProvider())
  }

  async signInEmail(email: string, password: string, create = false): Promise<void> {
    if (!this.auth) throw new Error('Firebase chưa được cấu hình.')
    if (create) await createUserWithEmailAndPassword(this.auth, email, password)
    else await signInWithEmailAndPassword(this.auth, email, password)
  }

  async logout(): Promise<void> {
    if (this.auth) await signOut(this.auth)
  }

  async load(): Promise<CloudSave | null> {
    if (!this.db || !this.user) return null
    const snapshot = await getDoc(doc(this.db, 'users', this.user.uid, 'saves', 'jurassic-world'))
    if (!snapshot.exists()) return null
    const data = snapshot.data() as Partial<CloudSave>
    return data.park ? { park: data.park, savedAt: typeof data.savedAt === 'number' ? data.savedAt : Date.now() } : null
  }

  async save(park: ParkState): Promise<void> {
    if (!this.db || !this.user) throw new Error('Hãy đăng nhập Firebase để lưu cloud.')
    await setDoc(doc(this.db, 'users', this.user.uid, 'saves', 'jurassic-world'), { park, savedAt: Date.now(), updatedAt: serverTimestamp() }, { merge: true })
  }

  dispose(): void { this.stopAuth?.(); this.listeners.clear() }
}
