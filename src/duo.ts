import { center, Tracker, type Hand, type Settings } from './gesture.ts'

// Метка MediaPipe нужна только для сопоставления, с зеркальным X она не связана.
export type Candidate = { points: Hand; side?: string }
type Role = 'lead' | 'drums'
type Last = Candidate & { time: number }
const roles: Role[] = ['lead', 'drums']

export class DuoTracker {
  private tracks = { lead: new Tracker(), drums: new Tracker() }
  private last: Partial<Record<Role, Last>> = {}
  private two = false

  reset() {
    this.last = {}
    this.two = false
    for (const role of roles) this.tracks[role].reset()
  }
  update(hands: Candidate[], w: number, h: number, t: number, settings: Settings, percussive = false) {
    const distance = (a: Candidate, b: Candidate) => {
      const p = center(a.points),
        q = center(b.points)
      const wrist = Math.hypot((a.points[0].x - b.points[0].x) * w, (a.points[0].y - b.points[0].y) * h)
      const palm = Math.hypot((p.x - q.x) * w, (p.y - q.y) * h)
      const mismatch = a.side && b.side && a.side !== b.side
      return (wrist + palm) / (2 * Math.min(w, h)) + (mismatch ? 0.24 : 0)
    }
    const prev = this.last
    if (roles.every((r) => !prev[r] || t - prev[r]!.time > 650)) this.reset()
    const score = (role: Role, hand: Candidate) => {
      const ref = this.last[role]
      return ref ? distance(ref, hand) + Math.min(0.38, (t - ref.time) / 1200) : 0.64
    }
    let lead: Candidate | undefined, drums: Candidate | undefined
    if (hands.length === 2) {
      const [a, b] = hands
      const straight = score('lead', a) + score('drums', b)
      const swapped = score('lead', b) + score('drums', a)
      // При одновременном входе мелодия справа на зеркальном экране.
      const flip = straight === swapped ? center(a.points).x > center(b.points).x : straight > swapped
      ;[lead, drums] = flip ? [b, a] : [a, b]
    } else if (hands.length) {
      const hand = hands[0]
      if (this.two && score('drums', hand) < score('lead', hand)) drums = hand
      else lead = hand
    }
    const track = (role: Role, candidate?: Candidate) => {
      if (candidate) this.last[role] = { ...candidate, time: t }
      return this.tracks[role].update(
        candidate ? [candidate.points] : [],
        w,
        h,
        t,
        settings,
        percussive || role === 'drums',
      )
    }
    const melody = track('lead', lead),
      beat = track('drums', drums)
    if (melody && beat) this.two = true
    return {
      melody,
      beat: this.two ? beat : null,
      narrow: this.tracks.lead.narrow || this.tracks.drums.narrow,
    }
  }
}
