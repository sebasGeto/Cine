import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { errorMessage, getContent, getSeasons } from '../api/catalog.js'
import CatalogGate from './CatalogGate.jsx'
import Cover from './Cover.jsx'
import Icon from '../components/Icon.jsx'
import { SOURCE_KINDS, TYPES, ageLabel, durationLabel, hue } from './format.js'
import MyListButton from '../reproduccion/MyListButton.jsx'
import EpisodeTabs from '../reproduccion/EpisodeTabs.jsx'
import { backLabel, playPath } from '../reproduccion/time.js'

// RF-22 y RF-23: detalle de un contenido; si es serie, sus temporadas y episodios.
export default function ContentPage() {
  const { id } = useParams()
  return <CatalogGate role="CLIENT">{(profileId) => <Detail key={id} id={id} profileId={profileId} />}</CatalogGate>
}

function Detail({ id, profileId }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [content, setContent] = useState(null)
  const [seasons, setSeasons] = useState([])
  const [error, setError] = useState(null)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const data = await getContent(profileId, id)
        const list = data.type === 'series' ? await getSeasons(profileId, id) : []
        if (!active) return
        setContent(data)
        setSeasons(list)
      } catch (e) {
        if (active) setError(errorMessage(e))
      }
    }
    load()
    return () => { active = false }
  }, [id, profileId])

  // Vuelve a la página de origen (la búsqueda con sus filtros, Mi lista o el historial)
  const backTo = location.state?.from ?? '/catalogo'
  const back = () => navigate(backTo)
  const state = { from: backTo }
  const firstEpisode = seasons.flatMap((s) => s.episodes)[0]

  return (
    <main>
      {error && (
        <>
          <p><button type="button" onClick={back}>← {backLabel(backTo)}</button></p>
          <p className="cat-error" role="alert">{error}</p>
        </>
      )}
      {content && (
        <>
          <section className="cat-hero-detail" style={{ '--h': hue(content.title) }}>
            <p><button type="button" className="cat-ghost" onClick={back}>← {backLabel(backTo)}</button></p>
            <article className="cat-detail">
              <Cover url={content.coverUrl} title={content.title} type={content.type} />
              <div>
                <span className="cat-hero-kicker">{TYPES[content.type]}</span>
                <h1>{content.title}</h1>
                <div className="cat-meta">
                  <span className="cat-age">{ageLabel(content.ageRating)}</span>
                  <span>{content.releaseYear}</span>
                  {content.durationSec && <><span>·</span><span>{durationLabel(content.durationSec)}</span></>}
                  {seasons.length > 0 && <><span>·</span><span>{seasons.length} {seasons.length === 1 ? 'temporada' : 'temporadas'}</span></>}
                </div>
                <p className="synopsis">{content.synopsis}</p>
                <div className="cat-actions">
                  {content.type !== 'series' && (
                    <Link className="cat-button cat-primary" to={playPath(content.id)} state={state}><Icon name="play" /> Reproducir</Link>
                  )}
                  {firstEpisode && (
                    <Link className="cat-button cat-primary" to={playPath(content.id, firstEpisode.episodeId)} state={state}><Icon name="play" /> Ver desde el inicio</Link>
                  )}
                  <MyListButton profileId={profileId} contentId={content.id} />
                </div>
                <dl>
                  <Field label="Géneros" values={content.genres} />
                  <Field label="Países" values={content.countries} />
                  <Field label="Audio" values={content.audioLanguages} />
                  <Field label="Subtítulos" values={content.subtitleLanguages} />
                  <Field label="Dirección" values={content.directors} />
                  <Field label="Reparto" values={content.cast?.map((c) => (c.character ? `${c.name} (${c.character})` : c.name))} />
                  <Field label="Temas" values={content.topics} />
                  <Field label="Entrevistados" values={content.interviewees?.map((i) => (i.description ? `${i.name} (${i.description})` : i.name))} />
                  <Field label="Fuentes" values={content.sources?.map((s) => `${s.name} (${SOURCE_KINDS[s.kind]})`)} />
                </dl>
              </div>
            </article>
          </section>
          {seasons.length > 0 && (
            <section>
              <div className="cat-section-head"><h2>Temporadas y episodios</h2></div>
              <EpisodeTabs contentId={content.id} title={content.title} seasons={seasons} linkState={state} />
            </section>
          )}
        </>
      )}
    </main>
  )
}

function Field({ label, values }) {
  if (!values?.length) return null
  return <><dt>{label}</dt><dd>{values.join(', ')}</dd></>
}
