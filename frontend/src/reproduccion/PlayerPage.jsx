import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { errorMessage, getContent, getSeasons } from '../api/catalog.js'
import { pauseOnExit, sendEvent, startSession } from '../api/playback.js'
import CatalogGate from '../catalogo/CatalogGate.jsx'
import { hue } from '../catalogo/format.js'
import Icon from '../components/Icon.jsx'
import EpisodeTabs from './EpisodeTabs.jsx'
import MyListButton from './MyListButton.jsx'
import { backText, clock, episodeLabel, playPath } from './time.js'
import './reproduccion.css'

// Velocidad de la simulación: segundos de contenido por segundo real (para la demo)
const SPEEDS = [1, 10, 60, 300]
// Saltos del control "avanzar" (RF-29), en segundos
const SKIPS = [-30, 30, 300]
// Igual que PlaybackService.COMPLETION_RATIO: desde el 90 % la reproducción cuenta como completada
const COMPLETION = 0.9

// RF-27 a RF-30: reproducción simulada. /reproducir/:contentId (las series con ?episodio=<id>).
export default function PlayerPage() {
  const { contentId } = useParams()
  const [params] = useSearchParams()
  const episodeId = params.get('episodio')
  return (
    <CatalogGate role="CLIENT">
      {(profileId) => (
        <Player key={`${contentId}-${episodeId}`} profileId={profileId} contentId={contentId} episodeId={episodeId} />
      )}
    </CatalogGate>
  )
}

function Player({ profileId, contentId, episodeId }) {
  const [session, setSession] = useState(null)      // última respuesta del backend
  const [position, setPosition] = useState(0)       // posición simulada del reproductor
  const [speed, setSpeed] = useState(10)
  const [content, setContent] = useState(null)
  const [seasons, setSeasons] = useState([])
  // Página de origen: el detalle y "volver" la conservan (ver time.js)
  const backTo = useLocation().state?.from ?? '/catalogo'
  const state = { from: backTo }
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const started = useRef(false)
  const busyRef = useRef(false)
  // Última sesión y posición, para los manejadores que no se vuelven a crear en cada render
  const live = useRef({ session: null, position: 0 })
  useEffect(() => {
    live.current = { session, position }
  }, [session, position])

  const open = session?.status === 'open'
  const playing = open && session.playing
  const duration = session?.durationSec ?? 0

  // Inicia la sesión una sola vez (en desarrollo, StrictMode ejecuta los efectos dos veces)
  useEffect(() => {
    if (started.current) return
    started.current = true
    startSession(profileId, contentId, episodeId)
      .then((s) => {
        setSession(s)
        setPosition(s.positionSec)
      })
      .catch((e) => setError(errorMessage(e)))
    getContent(profileId, contentId).then(setContent).catch(() => {})
  }, [profileId, contentId, episodeId])

  // Si se sale de la página o se cierra la pestaña mientras suena, se registra la pausa
  useEffect(() => {
    const exit = () => {
      const { session: s, position: p } = live.current
      if (s?.status === 'open' && s.playing) pauseOnExit(profileId, s.sessionId, Math.round(p))
    }
    window.addEventListener('pagehide', exit)
    return () => {
      window.removeEventListener('pagehide', exit)
      exit()
    }
  }, [profileId])

  const send = useCallback(async (type, extra = {}) => {
    const s = live.current.session
    if (!s || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      const updated = await sendEvent(profileId, s.sessionId,
        { type, positionSec: Math.round(live.current.position), ...extra })
      setSession(updated)
      setPosition(updated.positionSec)
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [profileId])

  // Avance simulado del tiempo mientras suena
  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => setPosition((p) => Math.min(p + speed, duration)), 1000)
    return () => clearInterval(timer)
  }, [playing, speed, duration])

  // Al llegar al final, la sesión se finaliza sola
  useEffect(() => {
    if (playing && duration > 0 && position >= duration) send('finish')
  }, [playing, position, duration, send])

  // Temporadas de la serie: pestañas de episodios y siguiente episodio al terminar uno
  useEffect(() => {
    if (content?.type !== 'series') return
    getSeasons(profileId, contentId).then(setSeasons).catch(() => {})
  }, [profileId, contentId, content?.type])

  const episodes = seasons.flatMap((s) => s.episodes)
  const index = episodes.findIndex((e) => e.episodeId === session?.episodeId)
  const nextEpisode = index >= 0 ? episodes[index + 1] ?? null : null

  const seek = (delta) => send('seek', { toSec: Math.max(0, Math.min(Math.round(position + delta), duration)) })
  const percent = duration ? Math.min(100, (100 * position) / duration) : 0
  const label = episodeLabel(session?.seasonNumber, session?.episodeNumber)

  const saved = duration ? Math.min(100, Math.round((100 * session.positionSec) / duration)) : 0

  return (
    <main>
            {/* replace: el reproductor sale del historial, así "atrás" no vuelve a abrir una sesión */}
      <p className="cat-actions">
        <Link to={`/catalogo/${contentId}`} state={state} replace className="cat-button cat-ghost">← Volver al detalle</Link>
        <Link to={backTo} replace className="cat-button cat-ghost">{backText(backTo)}</Link>
      </p>
      {error && <p className="cat-error" role="alert">{error}</p>}

      {session && (
        <div className="rep-stage">
          <section className="rep-player" aria-label="Reproductor simulado">
            <div className="rep-screen" style={{ '--h': hue(content?.title ?? '') }}>
              <span className="rep-screen-badge"><i className="rep-dot" /> Simulación de reproducción</span>
              <span className="rep-screen-title">{content?.title}{label && ` — ${label}`}</span>
              <div>
                <strong>{clock(position)}</strong>
                <span className="rep-state">
                  <Icon name={open ? (playing ? 'play' : 'pause') : 'stop'} />
                  {open ? (playing ? 'Reproduciendo' : 'En pausa') : 'Reproducción finalizada'}
                </span>
              </div>
            </div>

            <div className="rep-timeline">
              <div className="rep-goal" style={{ left: `${COMPLETION * 100}%` }}><span>90 %</span></div>
              <div className="rep-bar"><span style={{ width: `${percent}%` }} /></div>
              <div className="rep-times"><span>{clock(position)}</span><span>{clock(duration)}</span></div>
            </div>

            {open && (
              <div className="rep-controls">
                {playing
                  ? <button type="button" className="cat-primary" onClick={() => send('pause')} disabled={busy}><Icon name="pause" /> Pausar</button>
                  : <button type="button" className="cat-primary" onClick={() => send('resume')} disabled={busy}><Icon name="play" /> Reanudar</button>}
                {SKIPS.map((d) => (
                  <button key={d} type="button" onClick={() => seek(d)} disabled={busy}>
                    <Icon name={d < 0 ? 'back' : 'forward'} />
                    {d < 0 ? `${-d} s` : d >= 60 ? `${d / 60} min` : `${d} s`}
                  </button>
                ))}
                <button type="button" className="rep-finish" onClick={() => send('finish')} disabled={busy}><Icon name="stop" /> Finalizar</button>
              </div>
            )}

            {!open && (
              <div className="cat-actions">
                {nextEpisode && (
                  <Link className="cat-button cat-primary" to={playPath(contentId, nextEpisode.episodeId)} state={state} replace>
                    <Icon name="play" /> Siguiente episodio: {nextEpisode.title}
                  </Link>
                )}
                <Link className="cat-button" to={backTo} replace>{backText(backTo)}</Link>
              </div>
            )}
          </section>

          {/* Valores confirmados por el servidor en el último evento */}
          <aside className="cat-panel rep-panel" aria-label="Actividad de la sesión">
            <h2>Actividad de sesión</h2>
            <dl className="rep-stats">
              <div><dt>Tiempo visto real (sin saltos)</dt><dd>{clock(session.watchedSec)}</dd></div>
              <div><dt>Última posición guardada</dt><dd>{clock(session.positionSec)}</dd></div>
              <div>
                <dt>Progreso guardado</dt>
                <dd className="small">{saved} % <span className="cat-muted">(completa al 90 %)</span></dd>
                <div className="rep-bar"><span style={{ width: `${saved}%` }} /></div>
              </div>
              <div>
                <dt>Estado</dt>
                <dd className="small">
                  {session.completed
                    ? <span className="cat-status cat-published">Completada</span>
                    : open ? <span className="cat-status cat-draft">En curso</span> : <span className="cat-status">Terminada</span>}
                </dd>
              </div>
            </dl>
            <label>Velocidad de simulación
              <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
                {SPEEDS.map((s) => <option key={s} value={s}>x{s}</option>)}
              </select>
            </label>
            <MyListButton profileId={profileId} contentId={contentId} />
            <p className="rep-note">El tiempo visto solo suma lo reproducido: los saltos hacia adelante no cuentan.</p>
          </aside>
        </div>
      )}

      {seasons.length > 0 && session && (
        <section>
          <div className="cat-section-head"><h2>Temporadas y episodios</h2></div>
          <EpisodeTabs contentId={contentId} title={content.title} seasons={seasons} currentEpisodeId={session.episodeId}
            linkState={state} replace />
        </section>
      )}
    </main>
  )
}
