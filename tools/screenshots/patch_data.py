from patch_server import rep, S

# Abgleich: Versionen, Auflösung, Serienstatus
p = S+'sync.ts'
rep(p, "  audioTotal: number | null;\n}", "  audioTotal: number | null;\n  versions: number | null;\n  resolution: number | null;\n  ended: number | null;\n}")
rep(p, "/** Abrufe je Jellyfin-Nutzer", """/** Auflösungsklasse aus der Breite (Kinofilme sind oft niedriger als 1080 Zeilen) */
const widthClass = (w: number): number => (w >= 3000 ? 2160 : w >= 1700 ? 1080 : w >= 1200 ? 720 : 480);
function resolutionOf(item: any): number | null {
  let w = 0;
  for (const m of item?.MediaSources ?? []) for (const s of m.MediaStreams ?? []) if (s.Type === 'Video') w = Math.max(w, Number(s.Width ?? 0));
  return w > 0 ? widthClass(w) : null;
}
const endedOf = (status: unknown): number | null => (status ? (String(status).toLowerCase() === 'ended' ? 1 : 0) : null);

/** Abrufe je Jellyfin-Nutzer""")
rep(p, "async function fetchSeriesSizes(): Promise<Map<string, number>> {\n  const out = new Map<string, number>();", "async function fetchSeriesSizes(): Promise<{ sizes: Map<string, number>; res: Map<string, number> }> {\n  const out = new Map<string, number>();\n  const res = new Map<string, number>();")
rep(p, "    if (sid && size) out.set(sid, (out.get(sid) ?? 0) + size);\n  }\n  return out;", "    if (sid && size) out.set(sid, (out.get(sid) ?? 0) + size);\n    const h = resolutionOf(e);\n    if (sid && h) res.set(sid, Math.max(res.get(sid) ?? 0, h));\n  }\n  return { sizes: out, res };")
rep(p, "      ...audioCols(isMovie ? movieAudio(r) : s ? seriesAudio.get(s.id) : null),", "      ...audioCols(isMovie ? movieAudio(r) : s ? seriesAudio.get(s.id) : null),\n      versions: isMovie ? (it.MediaSources?.length ?? null) : null,\n      resolution: isMovie ? resolutionOf(it) : null,\n      ended: isMovie ? null : endedOf(s?.status ?? it.Status),")
rep(p, "      ...audioCols(movieAudio(m)),", "      ...audioCols(movieAudio(m)),\n      versions: null,\n      resolution: null,\n      ended: null,")
rep(p, "      ...audioCols(seriesAudio.get(s.id)),", "      ...audioCols(seriesAudio.get(s.id)),\n      versions: null,\n      resolution: null,\n      ended: endedOf(s.status),")
rep(p, "      audioTotal: null,\n    });", "      audioTotal: null,\n      versions: null,\n      resolution: null,\n      ended: null,\n    });")
rep(p, "'audio_total', 'synced_at',", "'audio_total', 'versions', 'resolution', 'series_ended', 'synced_at',")
rep(p, "r.audioTotal, at,", "r.audioTotal, r.versions, r.resolution, r.ended, at,")
rep(p, "const seriesSizes = isReady('jellyfin') ? await fetchSeriesSizes().catch(() => new Map<string, number>()) : new Map<string, number>();", "const noSizes = { sizes: new Map<string, number>(), res: new Map<string, number>() };\n    const seriesSizes = isReady('jellyfin') ? await fetchSeriesSizes().catch(() => noSizes) : noSizes;")
rep(p, """      if (r.kind === 'series' && r.jf && !(r.size && r.size > 0)) {
        const sz = seriesSizes.get(r.jf);""", """      if (r.kind === 'series' && r.jf) r.resolution = seriesSizes.res.get(r.jf) ?? null;
      if (r.kind === 'series' && r.jf && !(r.size && r.size > 0)) {
        const sz = seriesSizes.sizes.get(r.jf);""")

# Filter
p = S+'cleanup-util.ts'
rep(p, "  monitored: '' | 'yes' | 'no';\n}", "  monitored: '' | 'yes' | 'no';\n  /** höchstens diese Auflösung (480, 720, 1080); unbekannte treffen nie */\n  maxRes: number | null;\n  /** Film mehrfach vorhanden (mehrere Versionen oder Einträge) */\n  duplicates: '' | 'yes';\n  ended: '' | 'yes' | 'no';\n}")
rep(p, "managed: '', monitored: '' };", "managed: '', monitored: '', maxRes: null, duplicates: '', ended: '' };")
rep(p, "    monitored: yn(o.monitored),\n", "    monitored: yn(o.monitored),\n    maxRes: num(o.maxRes, 4320, true),\n    duplicates: o.duplicates === 'yes' ? 'yes' : '',\n    ended: yn(o.ended),\n")
rep(p, "  return { sql: w.join(' AND '), params: p };", """  if (f.maxRes !== null) {
    w.push('resolution IS NOT NULL AND resolution <= ?');
    p.push(f.maxRes);
  }
  if (f.duplicates) {
    w.push("kind = 'movie' AND (COALESCE(versions, 1) > 1 OR EXISTS (SELECT 1 FROM media d WHERE d.id <> media.id AND d.kind = media.kind AND d.tmdb_id = media.tmdb_id AND d.jf_id IS NOT NULL))");
  }
  if (f.ended) w.push(f.ended === 'yes' ? "kind = 'series' AND series_ended = 1" : "kind = 'series' AND series_ended = 0");
  return { sql: w.join(' AND '), params: p };""")
rep(p, "  return parts.join(' · ');", "  if (f.maxRes !== null) parts.push(`höchstens ${f.maxRes}p`);\n  if (f.duplicates) parts.push('mehrfach vorhanden');\n  if (f.ended) parts.push(f.ended === 'yes' ? 'Serie beendet' : 'Serie läuft');\n  return parts.join(' · ');")

p = S+'cleanup.ts'
rep(p, "  seerr_id: number | null;\n}", "  seerr_id: number | null;\n  versions: number | null;\n  resolution: number | null;\n}")
rep(p, "sonarr_id, seerr_id\n     FROM", "sonarr_id, seerr_id, versions, resolution\n     FROM")
rep(p, "      viewers: r.viewers,\n", "      viewers: r.viewers,\n      versions: r.versions,\n      resolution: r.resolution,\n")

# Hygiene-Zählung für das Monitoring
p = S+'hygiene.ts'
rep(p, "export async function buildHygiene() {", """/** Nur die Anzahlen, ohne Abrufe bei Seerr (für Zabbix) */
export const hygieneCounts = () => ({
  seerrMismatch: count(MISMATCH),
  seerrStale: count(STALE),
  seerrEmpty: count(EMPTY),
  seerrLegacy: count(LEGACY),
  shells: count(SHELLS),
  audioMissing: count('m.audio_de = 0'),
});

export async function buildHygiene() {""")
p = S+'monitor.ts'
rep(p, "import { serviceUpdate }", "import { hygieneCounts } from './hygiene.js';\nimport { serviceUpdate }")
rep(p, "    problems: {\n      warnings", "    hygiene: mediaCount() === 0 ? null : hygieneCounts(),\n    problems: {\n      warnings")
