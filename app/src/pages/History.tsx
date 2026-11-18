import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useFiles, type AwardWin, type Bracket, type Champion, type RecordsFile } from '../lib/data'
import { Card, Loading, Logo, PageHead, Tabs } from '../components/ui'
import { Bracket as BracketTree } from '../components/Bracket'
import { Columns, TipRow } from '../components/charts'
import { Term } from '../components/Term'

type Tab = 'brackets' | 'awards'
const AWARDS: [string, string][] = [['MVP', 'Most Valuable Player'], ['OPOY', 'Offensive Player'], ['DPOY', 'Defensive Player'], ['OROY', 'Offensive Rookie'], ['DROY', 'Defensive Rookie']]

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
        : <Awards awards={R.awards ?? []} champs={R.champions ?? []} />}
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

function ownerName(tag: string, owners: Record<string, string>) {
  const n = owners[tag]
  return n && n !== tag ? `${n} (${tag})` : tag
}

// ---------- AWARDS ----------
function Awards({ awards, champs }: { awards: AwardWin[]; champs: Champion[] }) {
  const [award, setAward] = useState('all')
  const seasons = useMemo(() => {
    const top = Math.max(0, ...awards.map(a => a.season), ...champs.map(c => c.bowl))
    return Array.from({ length: top }, (_, i) => top - i)
  }, [awards, champs])
  const byPlayer = useMemo(() => {
    const m = new Map<string, AwardWin[]>()
    for (const a of awards) { if (!m.has(a.player)) m.set(a.player, []); m.get(a.player)!.push(a) }
    return [...m.entries()].filter(([, v]) => new Set(v.map(a => `${a.season}${a.award}`)).size > 1).sort((a, b) => b[1].length - a[1].length)
  }, [awards])
  const mvpPos = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of awards.filter(a => a.award === 'MVP')) { const p = a.pos.replace(/^(HB)$/, 'RB'); m.set(p, (m.get(p) ?? 0) + 1) }
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [awards])
  const eraOf = (n: number) => champs.find(c => c.bowl === n)?.madden ?? awards.find(a => a.season === n)?.madden ?? null
  const now = newest([...champs.map(c => c.madden), ...awards.map(a => a.madden)])
  if (!awards.length) return <div className="empty">No award history saved yet (Side Scripts/Data/league_records/awards.csv).</div>
  const shown = AWARDS.filter(([k]) => award === 'all' || k === award)
  return (
    <>
      <div className="summary">
        <div className="tile"><div className="label">Seasons on record</div><div className="v">{new Set(awards.map(a => a.season)).size}</div><div className="d">of {seasons.length}</div></div>
        {byPlayer[0] && (() => {
          const most = byPlayer[0][1].length
          const tied = byPlayer.filter(([, w]) => w.length === most)
          return <div className="tile"><div className="label">Most decorated</div>
            <div className="v" style={{ fontSize: 22 }}>{tied.length > 1 ? `${tied.length} players with ${most}` : byPlayer[0][0]}</div>
            <div className="d">{tied.length > 1 ? tied.map(([n]) => n).join(', ') : byPlayer[0][1].map(a => `${a.award} ${roman(a.season)}`).join(' · ')}</div></div>
        })()}
        {mvpPos[0] && <div className="tile"><div className="label">MVPs by position</div><div className="v">{mvpPos[0][1]} {mvpPos[0][0]}s</div><div className="d">{mvpPos.slice(1).map(([p, n]) => `${n} ${p}`).join(' · ')}</div></div>}
      </div>

      <div className="controls"><Tabs value={award} onChange={setAward} options={[{ v: 'all', label: 'Every award' }, ...AWARDS.map(([k]) => ({ v: k, label: k }))]} /></div>

      {[true, false].map(isNow => {
        const ss = seasons.filter(n => (eraOf(n) === now) === isNow)
        if (!ss.length) return null
        return (
          <div key={String(isNow)} className={isNow ? '' : 'section'}>
            <div className="era-head">
              <span className={`pill ${isNow ? 'era-now' : 'era-old'}`}>{isNow ? now : 'Earlier Maddens'}</span>
              <span className="muted">{isNow ? 'Tracked in full: every game, stat and bracket' : 'Archive: the champion and the Discord award posts are all that was kept'}</span>
            </div>
      <div className="grid" style={{ gridTemplateColumns: award === 'all' ? 'repeat(auto-fill, minmax(330px, 1fr))' : 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
        {ss.map(n => {
          const these = awards.filter(a => a.season === n)
          const c = champs.find(x => x.bowl === n)
          return (
            <Card key={n} className={isNow ? undefined : 'era-card old'} title={`Season ${roman(n)}`} sub={[c?.madden ?? these[0]?.madden, c?.year ?? these[0]?.year].filter(Boolean).join(' · ') || undefined}
              right={c ? <span className="muted" style={{ fontSize: 12.5, display: 'inline-flex', gap: 6, alignItems: 'center' }}>{c.winner_team && <Logo team={c.winner_team} size={18} />}{c.winner_owner}</span> : undefined}>
              {!these.length && <div className="empty" style={{ padding: 12 }}>Not recorded yet.</div>}
              {these.length > 0 && shown.map(([k, title]) => {
                const wins = these.filter(a => a.award === k)
                if (!wins.length) return null
                return (
                  <div key={k} style={{ padding: '7px 0', borderBottom: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
                      <span className="pill gold" title={title}>{k}</span>
                      <span style={{ minWidth: 0 }}>{wins.map((w, i) => <b key={i}>{i ? ' & ' : ''}{w.player} <small className="muted">{w.pos}</small></b>)}{wins.length > 1 && <small className="muted"> (shared)</small>}</span>
                    </div>
                    {wins.map((w, i) => <div key={i} className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>{w.line}</div>)}
                  </div>
                )
              })}
            </Card>
          )
        })}
      </div>
          </div>
        )
      })}

      <div className="grid g2 section">
        <Card title="Multiple winners" sub="Players with more than one award">
          {byPlayer.map(([name, wins]) => (
            <div key={name} className="leader-row">
              <div className="who"><b>{name}</b><small>{wins.map(a => `${a.award} (${roman(a.season)})`).join(' · ')}</small></div>
              <span className="v">{wins.length}</span>
            </div>
          ))}
        </Card>
        <Card title="MVPs by position">
          <Columns height={220} yFmt={x => x.toFixed(0)} cols={mvpPos.map(([p, n2]) => ({ key: p, label: p, value: n2, color: 'var(--s1)' }))}
            tip={c => <><div className="tip-title">{c.label}</div><TipRow label="MVPs" value={c.value} />{awards.filter(a => a.award === 'MVP' && a.pos.replace('HB', 'RB') === c.key).map(a => <TipRow key={a.season + a.player} label={`${roman(a.season)} ${a.player}`} />)}</>} />
        </Card>
      </div>
    </>
  )
}
