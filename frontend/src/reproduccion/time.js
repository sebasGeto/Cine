// 75 → "1:15"; 3725 → "1:02:05"
export function clock(seconds) {
  const s = Math.max(0, Math.round(seconds ?? 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

export const episodeLabel = (season, episode) => (season ? `T${season} · E${episode}` : null)

// Detalle y reproductor reciben en location.state.from la página de origen (catálogo con sus
// filtros, Mi lista o historial): "volver" lleva ahí, nunca a la página anterior del navegador,
// que puede ser el reproductor y abriría una sesión nueva.
export const backLabel = (from) =>
  from.startsWith('/mi-lista') ? 'Mi lista' : from.startsWith('/historial') ? 'Historial' : 'Catálogo'

export const backText = (from) =>
  from.startsWith('/mi-lista') ? 'Volver a Mi lista' : from.startsWith('/historial') ? 'Volver al historial' : 'Volver al catálogo'

export const playPath = (contentId, episodeId) =>
  `/reproducir/${contentId}${episodeId ? `?episodio=${episodeId}` : ''}`
