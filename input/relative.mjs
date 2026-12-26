// Coordinates are CSS pixels, +X right, +Y down. The caller owns the
// points. Each press snapshots a fresh origin, even after a previous drag.
export class RelativeDrag {
  #active = new Map()
  #held = new Set()

  begin(id, point, x, y) {
    if (id == null || !point || this.#active.has(id) || this.#held.has(point)) return false
    if (![x, y, point.x, point.y].every(Number.isFinite)) return false
    this.#active.set(id, {point, x, y, startX:point.x, startY:point.y})
    this.#held.add(point)
    return true
  }

  move(id, x, y) {
    const drag = this.#active.get(id)
    if (!drag || !Number.isFinite(x) || !Number.isFinite(y)) return
    drag.point.x = drag.startX + (x - drag.x)
    drag.point.y = drag.startY + (y - drag.y)
    return drag.point
  }

  end(id) {
    const drag = this.#active.get(id)
    if (!drag) return
    this.#active.delete(id)
    this.#held.delete(drag.point)
    return drag.point
  }

  clear() {
    this.#active.clear()
    this.#held.clear()
  }
}

// Optional Pointer Events adapter. pick runs once per press. The surface
// should have touch-action: none. Only accepted pointers are captured.
export function bindRelativeDrag(surface, pick, onChange = () => {}) {
  const drag = new RelativeDrag()
  const captured = new Set()
  const controller = new AbortController()
  const options = {signal:controller.signal}
  const doc = surface.ownerDocument

  function finish(id, phase, event) {
    const point = drag.end(id)
    if (!point) return
    captured.delete(id)
    if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id)
    onChange(point, phase, event)
  }
  function clear() {
    for (const id of captured) finish(id, 'cancel')
  }
  surface.addEventListener('pointerdown', e => {
    if (e.button !== 0 || captured.has(e.pointerId)) return
    const point = pick(e)
    if (!drag.begin(e.pointerId, point, e.clientX, e.clientY)) return
    e.preventDefault()
    surface.setPointerCapture(e.pointerId)
    captured.add(e.pointerId)
    onChange(point, 'start', e)
  }, options)
  surface.addEventListener('pointermove', e => {
    const point = drag.move(e.pointerId, e.clientX, e.clientY)
    if (point) onChange(point, 'move', e)
  }, options)
  surface.addEventListener('pointerup', e => {
    drag.move(e.pointerId, e.clientX, e.clientY)
    finish(e.pointerId, 'end', e)
  }, options)
  for (const name of ['pointercancel','lostpointercapture']) {
    surface.addEventListener(name, e => finish(e.pointerId, 'cancel', e), options)
  }
  doc.defaultView.addEventListener('blur', clear, options)
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) clear() }, options)
  return {clear, dispose() { controller.abort(); clear() }}
}
