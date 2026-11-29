import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getContinueWatching } from '../api/playback.js'
import Cover from '../catalogo/Cover.jsx'
import Icon from '../components/Icon.jsx'
import { clock, episodeLabel, playPath } from './time.js'
import './reproduccion.css'

// RF-31: lo que el perfil dejó a medias, del más reciente al más antiguo, con la posición guardada.
// No se muestra nada si no hay contenidos en progreso.
export default function ContinueWatching({ profileId }) {
  const [items, setItems] = useState([])

  useEffect(() => {
    let active = true
    getContinueWatching(profileId)
      .then((data) => active && setItems(data))
      .catch(() => active && setItems([]))
    return () => { active = false }
  }, [profileId])

  if (items.length === 0) return null

  return (
    <section aria-labelledby="continuar-viendo">
      <div className="cat-section-head"><h2 id="continuar-viendo">Continuar viendo</h2></div>
      <ul className="rep-row">
        {items.map((i) => (
          <li key={i.contentId}>
            <Link to={playPath(i.contentId, i.episodeId)} state={{ from: '/catalogo' }} title="Continuar" className="rep-continue">
              <div className="rep-thumb">
                <Cover url={i.coverUrl} title={i.title} type={i.contentType} wide />
                <span className="rep-play" aria-hidden="true"><Icon name="play" size="2rem" /></span>
                <div className="rep-bar" aria-label={`${i.progressPercent} % visto`}>
                  <span style={{ width: `${i.progressPercent}%` }} />
                </div>
              </div>
              <strong>{i.title}</strong>
              <span className="cat-muted">
                {i.seasonNumber ? `${episodeLabel(i.seasonNumber, i.episodeNumber)} · ` : ''}
                {clock(i.positionSec)} / {clock(i.durationSec)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
