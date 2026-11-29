import { useState } from 'react'
import { TYPES, hue } from './format.js'

// Portada. Si no hay imagen o no carga, se genera un póster con el título sobre un color propio
// del contenido. wide: formato horizontal 16:9 (Continuar viendo, episodios). colorKey: texto que
// decide el color, si no es el título (los episodios usan el de su serie).
export default function Cover({ url, title, type, wide = false, colorKey }) {
  const [failedUrl, setFailedUrl] = useState(null)
  const shape = wide ? ' cat-cover-wide' : ''
  if (!url || failedUrl === url) {
    return (
      <div className={`cat-cover cat-cover-empty${shape}`} style={{ '--h': hue(colorKey ?? title ?? '') }} aria-hidden="true">
        {type && <span className="cover-type">{TYPES[type]}</span>}
        <span className="cover-title">{title}</span>
      </div>
    )
  }
  return <img className={`cat-cover${shape}`} src={url} alt="" onError={() => setFailedUrl(url)} />
}
