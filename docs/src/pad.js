// A drawing area. The browser owns the canvas, and the application owns the color.
export function pad(node, color, send) {
  const canvas = document.createElement('canvas')
  canvas.width = node.clientWidth
  canvas.height = node.clientHeight
  node.append(canvas)
  const pen = canvas.getContext('2d')
  pen.lineWidth = 3
  pen.lineCap = 'round'
  pen.strokeStyle = color
  let count = 0

  canvas.addEventListener('pointerdown', event => {
    canvas.setPointerCapture(event.pointerId)
    pen.beginPath()
    pen.moveTo(event.offsetX, event.offsetY)
  })
  canvas.addEventListener('pointermove', event => {
    if (!canvas.hasPointerCapture(event.pointerId)) return
    pen.lineTo(event.offsetX, event.offsetY)
    pen.stroke()
  })
  canvas.addEventListener('pointerup', () => send('drawn', String(++count)))

  return {
    update(next) { pen.strokeStyle = next },
    destroy() { canvas.remove() },
  }
}
