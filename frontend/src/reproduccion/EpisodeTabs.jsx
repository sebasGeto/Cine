import { useState } from 'react'
import { Link } from 'react-router-dom'
import Cover from '../catalogo/Cover.jsx'
import { durationLabel } from '../catalogo/format.js'
import { playPath } from './time.js'

// Temporadas en pestañas y sus episodios como tarjetas (RF-23). currentEpisodeId marca el que
// se está reproduciendo; cada tarjeta lleva a reproducir ese episodio. linkState lleva la página
// de origen; replace (dentro del reproductor) cambia de episodio sin apilar reproductores.
export default function EpisodeTabs({ contentId, title, seasons, currentEpisodeId, linkState, replace = false }) {
  const initial = seasons.find((s) => s.episodes.some((e) => e.episodeId === currentEpisodeId))?.number
  const [selected, setSelected] = useState(initial ?? seasons[0]?.number)
  const season = seasons.find((s) => s.number === selected) ?? seasons[0]
  if (!season) return null

  return (
    <div>
      <div className="cat-tabs" role="tablist">
        {seasons.map((s) => (
          <button key={s.number} type="button" role="tab" aria-selected={s.number === season.number}
            className={s.number === season.number ? 'active' : undefined} onClick={() => setSelected(s.number)}>
            Temporada {s.number}
          </button>
        ))}
      </div>
      {season.description && <p className="cat-muted">{season.description}</p>}
      {season.episodes.length === 0 && <p className="cat-muted">Sin episodios todavía.</p>}
      <ul className="cat-episodes">
        {season.episodes.map((e) => {
          const current = e.episodeId === currentEpisodeId
          return (
            <li key={e.episodeId}>
              <Link to={playPath(contentId, e.episodeId)} state={linkState} replace={replace} className={`cat-episode${current ? ' current' : ''}`}>
                <Cover title={`T${season.number} · E${e.number}`} colorKey={title} wide />
                <div>
                  <strong>E{e.number}: {e.title}</strong>
                  <span className="cat-muted">{durationLabel(e.durationSec)}</span>
                  {current && <> · <span className="cat-status cat-draft">Reproduciendo</span></>}
                  <p>{e.synopsis}</p>
                </div>
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
