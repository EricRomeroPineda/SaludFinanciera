export const recordImageShapes = {
  square: { width: 600, height: 600, previewWidth: 80, previewHeight: 80 },
  rectangle: { width: 900, height: 600, previewWidth: 120, previewHeight: 80 },
}

export function recordImageShape(width, height) {
  return width > height ? 'rectangle' : 'square'
}
