import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useFiles, type Bracket, type Champion, type RecordsFile } from '../lib/data'
import { Card, Loading, PageHead, Tabs } from '../components/ui'
import { Bracket as BracketTree } from '../components/Bracket'
import AwardsHall from '../components/AwardsHall'
import { useLeague } from '../lib/league'
import { Term } from '../components/Term'

type Tab = 'brackets' | 'awards'

export function roman(n: number) {
  const m: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
  let out = ''
  for (const [v, s] of m) while (n >= v) { out += s; n -= v }
  return out
}

// League history that outlives every Madden: every saved playoff bracket (with who owned each team that
// season: owners change teams each Madden) and every season's award winners.
export default function History() {
  const tab = (useParams().tab ?? 'brackets') as Tab
  const nav = useNavigate()
  const f = useFiles<{ records: RecordsFile }>({ records: 'records.json' })
  const { teams } = useLeague()
  if (!f) return <Loading />
  const R = f.records
  return (
    <div>
      <PageHead eyebrow="Every Madden, every season" title={tab === 'brackets' ? 'Playoff brackets' : 'Award winners'}
        right={<Tabs value={tab} onChange={t => nav(`/history/${t}`)} options={[{ v: 'brackets', label: 'Brackets' }, { v: 'awards', label: 'Awards' }]} />}>
        {tab === 'brackets'
          ? 'Every playoff bracket the league has saved, with who owned each team that season. Owners change teams with every new Madden, so a team’s name only tells half the story.'
          : 'Every season’s award winners, as announced in the league Discord. A season is numbered by its Magtus Bowl.'}
      </PageHead>
      {tab === 'brackets' ? <Brackets brackets={R.brackets ?? []} owners={R.owners ?? {}} champs={R.champions ?? []} />
        : <AwardsHall awards={R.awards ?? []} champs={R.champions ?? []} teams={teams} />}
    </div>
  )
}

// ---------- BRACKETS ----------
const edition = (m: string | null | undefined) => Number(m?.match(/\d+/)?.[0] ?? 0)
const newest = (ms: (string | null | undefined)[]) => ms.filter(Boolean).sort((a, b) => edition(b) - edition(a))[0] ?? ''

function seasonName(b: { bowl: number | null; madden: string; year: number }) {
  return `${b.bowl ? `Season ${roman(b.bowl)} · ` : ''}${b.madden} · ${b.year}`
}

function Brackets({ brackets, owners, champs }: { brackets: Bracket[]; owners: Record<string, string>; champs: Champion[] }) {
  const [params, setParams] = useSearchParams()
  const list = [...brackets].sort((a, b) => (b.bowl ?? 0) - (a.bowl ?? 0) || b.year - a.year)
  const key = (b: Bracket) => `${b.madden}-${b.year}`
  const pick = list.find(b => key(b) === params.get('s')) ?? list[0]
  if (!pick) return <div className="empty">No playoffs saved yet.</div>
  const sb = pick.games.find(g => g.week === 23)
  const champ = sb ? (sb.hs > sb.as ? sb.home : sb.away) : null
  const post = champs.find(c => c.bowl === pick.bowl)
  const now = newest(list.map(b => b.madden))
  const eras = [...new Set(list.map(b => b.madden))]
  const chip = (b: Bracket) => <a key={key(b)} href={`?s=${key(b)}`} onClick={e => { e.preventDefault(); setParams({ s: key(b) }) }}
    className={key(b) === key(pick) ? 'on' : undefined}>{b.bowl ? roman(b.bowl) : b.year}</a>
  const old = pick.madden !== now
  // Magtus Bowls with a champion on record but no bracket: said out loud, so the numbering doesn't look broken
  const unsaved = champs.map(c => c.bowl).filter(n => n && !list.some(b => b.bowl === n)).sort((a, b) => a - b)
  return (
    <>
      <div className="controls">
        <select className="select" value={key(pick)} onChange={e => setParams({ s: e.target.value })} aria-label="Season">
          {eras.map(m => <optgroup key={m} label={m === now ? `${m} · this Madden` : `${m} · archive`}>
            {list.filter(b => b.madden === m).map(b => <option key={key(b)} value={key(b)}>{b.bowl ? `Magtus Bowl ${roman(b.bowl)}` : 'Playoffs'} · {b.year}</option>)}
          </optgroup>)}
        </select>
        {eras.map(m => (
          <div key={m} className={`era-jump ${m === now ? 'now' : 'old'}`}>
            <span className={`pill ${m === now ? 'era-now' : 'era-old'}`}>{m === now ? m : `${m} · archive`}</span>
            <div className="jump" style={{ margin: 0 }}>{list.filter(b => b.madden === m).map(chip)}</div>
          </div>
        ))}
      </div>
      {unsaved.length > 0 && (
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>
          No bracket was saved for Magtus Bowl{unsaved.length > 1 ? 's' : ''} {bowlRuns(unsaved)}: see <Link to="/history/awards">Awards</Link> for those champions.
        </div>
      )}

      <Card className={old ? 'era-card old' : 'era-card'} title={seasonName(pick)} right={<span className={`pill ${old ? 'era-old' : 'era-now'}`}>{old ? 'Archive' : 'This Madden'}</span>} sub={champ ? <>Champion: <b>{champ}</b>{pick.teams[champ]?.owner ? ` · ${ownerName(pick.teams[champ].owner!, owners)}` : ''}{post?.mvp ? ` · Super Bowl MVP ${post.mvp}` : ''}</> : 'In progress'}>
        <BracketTree names={owners}
          teams={Object.fromEntries(Object.entries(pick.teams).map(([n, t]) => [n, { seed: t.seed, conf: t.conf, owner: t.owner, inferred: t.inferred }]))}
          games={pick.games.map(g => ({ week: g.week, home: g.home, away: g.away, hs: g.hs, as: g.as, how: g.how }))} />
        {post && sb && (post.winner_score !== Math.max(sb.hs, sb.as) || post.loser_score !== Math.min(sb.hs, sb.as)) && (
          <div className="callout" style={{ marginTop: 12 }}>The Discord post has this Super Bowl at {post.winner_score}-{post.loser_score}; the saved box score says {Math.max(sb.hs, sb.as)}-{Math.min(sb.hs, sb.as)}.</div>
        )}
        {old && (
          <div className="callout" style={{ marginTop: 12 }}>Archive season. {pick.madden} only kept final scores: no stats, no seeds for some years,
            and owners were often borrowed from another season of the same Madden.</div>
        )}
        {Object.values(pick.teams).some(t => t.inferred) && (
          <div className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>≈ <Term k="inferred">owner from another season of the same Madden</Term></div>
        )}
      </Card>

    </>
  )
}

/** [6, 7, 8, 11] -> "VI–VIII, XI" */
function bowlRuns(ns: number[]) {
  const runs: [number, number][] = []
  for (const n of ns) {
    const last = runs[runs.length - 1]
    if (last && n === last[1] + 1) last[1] = n
    else runs.push([n, n])
  }
  return runs.map(([a, b]) => (a === b ? roman(a) : `${roman(a)}–${roman(b)}`)).join(', ')
}

function ownerName(tag: string, owners: Record<string, string>) {
  const n = owners[tag]
  return n && n !== tag ? `${n} (${tag})` : tag
}
