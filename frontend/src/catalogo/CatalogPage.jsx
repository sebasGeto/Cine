import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { errorMessage, searchContents } from '../api/catalog.js'
import CatalogGate from './CatalogGate.jsx'
import Cover from './Cover.jsx'
import Icon from '../components/Icon.jsx'
import Pagination from './Pagination.jsx'
import { TYPES, ageLabel, hue } from './format.js'
import ContinueWatching from '../reproduccion/ContinueWatching.jsx'
import MyListButton from '../reproduccion/MyListButton.jsx'
import { playPath } from '../reproduccion/time.js'

const FILTERS = ['q', 'type', 'genre', 'language', 'year']
const SIZE = 12
const SECTION_TITLES = { movie: 'Películas', series: 'Series', documentary: 'Documentales' }

// RF-21: búsqueda del cliente. Los filtros viven en la URL para no perderlos al volver de un detalle.
// Sin filtros, la primera página muestra el contenido más reciente como destacado y la fila
// "Continuar viendo" (RF-31) antes del catálogo.
export default function CatalogPage() {
  return <CatalogGate role="CLIENT">{(profileId) => <Search profileId={profileId} />}</CatalogGate>
}

function Search({ profileId }) {
  const [params, setParams] = useSearchParams()
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const query = params.toString()

  useEffect(() => {
    let active = true
    const current = new URLSearchParams(query)
    const filters = Object.fromEntries(FILTERS.map((f) => [f, current.get(f)]))
    searchContents(profileId, { ...filters, page: current.get('page') ?? 0, size: SIZE })
      .then((data) => {
        if (!active) return
        setResult(data)
        setError(null)
      })
      .catch((e) => {
        if (!active) return
        setResult(null)
        setError(errorMessage(e))
      })
    // Si cambian los filtros antes de que llegue la respuesta, esta se ignora
    return () => { active = false }
  }, [profileId, query])

  function submit(event) {
    event.preventDefault()
    const form = new FormData(event.target)
    setParams(FILTERS.filter((f) => form.get(f).trim()).map((f) => [f, form.get(f).trim()]))
  }

  function goTo(page) {
    const next = new URLSearchParams(query)
    next.set('page', page)
    setParams(next)
  }

  const home = !query
  const from = { from: `/catalogo${query ? `?${query}` : ''}` }
  const featured = home && result?.items[0]
  const title = params.get('q')
    ? `Resultados para “${params.get('q')}”`
    : SECTION_TITLES[params.get('type')] ?? 'Explorar catálogo'

  return (
    <main>
      {featured && <Featured content={featured} profileId={profileId} state={from} />}
      {home && <ContinueWatching profileId={profileId} />}

      <div className="cat-section-head">
        <h2>{title}</h2>
        {result && <span className="cat-muted">{result.total} {result.total === 1 ? 'título' : 'títulos'}</span>}
      </div>

      {/* key: al cambiar la URL (atrás, limpiar) los campos muestran los filtros aplicados */}
      <form key={query} className="cat-filters cat-filterbar" onSubmit={submit}>
        <label>Título <input name="q" type="search" defaultValue={params.get('q') ?? ''} placeholder="Buscar…" /></label>
        <label>Tipo
          <select name="type" defaultValue={params.get('type') ?? ''}>
            <option value="">Todos</option>
            {Object.entries(TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>Género <input name="genre" defaultValue={params.get('genre') ?? ''} placeholder="drama" /></label>
        <label>Idioma <input name="language" defaultValue={params.get('language') ?? ''} placeholder="es" /></label>
        <label>Año <input name="year" type="number" min="1888" max="2100" defaultValue={params.get('year') ?? ''} /></label>
        <div className="cat-actions">
          <button type="submit" className="cat-primary">Filtrar</button>
          {query && <button type="button" onClick={() => setParams({})}>Limpiar</button>}
        </div>
      </form>

      {error && <p className="cat-error" role="alert">{error}</p>}
      {result?.total === 0 && <p className="cat-empty">No hay contenidos con esos filtros para este perfil.</p>}
      {result && result.total > 0 && (
        <>
          <ul className="cat-grid">
            {result.items.map((c) => (
              <li key={c.id} className="cat-card">
                <Link to={`/catalogo/${c.id}`} state={from}>
                  <div className="cat-poster">
                    <Cover url={c.coverUrl} title={c.title} type={c.type} />
                    <span className="cat-age">{ageLabel(c.ageRating)}</span>
                  </div>
                  <strong>{c.title}</strong>
                </Link>
                <span>{TYPES[c.type]} · {c.releaseYear}</span>
                <span>{c.genres.join(', ')}</span>
              </li>
            ))}
          </ul>
          <Pagination {...result} onChange={goTo} />
        </>
      )}
    </main>
  )
}

// Banner con el contenido más reciente disponible para el perfil
function Featured({ content, profileId, state }) {
  const series = content.type === 'series'
  return (
    <section className="cat-hero" style={{ '--h': hue(content.title) }} aria-label="Destacado">
      <div className="cat-hero-body">
        <span className="cat-hero-kicker">Destacado · {TYPES[content.type]}</span>
        <h1>{content.title}</h1>
        <div className="cat-meta">
          <span className="cat-age">{ageLabel(content.ageRating)}</span>
          <span>{content.releaseYear}</span>
          <span>·</span>
          <span>{content.genres.join(', ')}</span>
        </div>
        <div className="cat-actions">
          <Link className="cat-button cat-primary" to={series ? `/catalogo/${content.id}` : playPath(content.id)} state={state}>
            <Icon name="play" /> {series ? 'Ver episodios' : 'Reproducir'}
          </Link>
          <MyListButton profileId={profileId} contentId={content.id} />
          <Link className="cat-button cat-ghost" to={`/catalogo/${content.id}`} state={state}>Más información</Link>
        </div>
      </div>
    </section>
  )
}
