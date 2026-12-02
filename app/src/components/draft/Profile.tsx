import { useEffect, useRef, useState } from 'react'
import type { Team } from '../../lib/data'
import { grade2, gradeBand, type DraftClass, type Prospect, type Season } from '../../lib/live/draft'
import type { DraftPick, LiveDraft } from '../../lib/live/types'
import { Logo } from '../ui'

// A prospect's scouting profile, as an overlay: report, college career, team fits, comparisons. Everything in it
// comes from the published class file (draft_class.py); nothing here knows a rating or an overall.

/** A scouting tag, colored by kind (strength / concern / build). Hover for what it means. */
export function Tag({ id, cls }: { id: string; cls: DraftClass }) {
  const t = cls.meta.tags[id]
  return t ? <span className={`dr-tag ${t[1]}`} title={t[2]}>{t[0]}</span> : null
}

type Col = [label: string, value: string | ((s: Season) => string | number), how?: 'max']
const per = (a: number | null | undefined, b: number | null | undefined, digits = 1) => ((a ?? 0) / Math.max(1, b ?? 0)).toFixed(digits)
/** Which college stats each position family shows. To add a column, add it here (draft_class.py writes the numbers). */
const STAT_COLS: Record<string, Col[]> = {
  QB: [['Cmp', 'cmp'], ['Att', 'att'], ['Pct', s => (100 * (s.cmp ?? 0) / Math.max(1, s.att ?? 0)).toFixed(1)], ['Yds', 'yds'], ['Y/A', s => per(s.yds, s.att)], ['TD', 'td'], ['Int', 'int'], ['Rush', 'ratt'], ['R Yds', 'ryds'], ['R TD', 'rtd']],
  HB: [['Att', 'att'], ['Yds', 'yds'], ['Avg', s => per(s.yds, s.att)], ['TD', 'td'], ['Long', 'long', 'max'], ['Rec', 'rec'], ['Rec Yds', 'ryds'], ['Rec TD', 'rtd'], ['Fum', 'fum']],
  WR: [['Rec', 'rec'], ['Yds', 'yds'], ['Avg', s => per(s.yds, s.rec)], ['TD', 'td'], ['Long', 'long', 'max'], ['Drops', 'drops']],
  OT: [['Snaps', 'snaps'], ['Sacks allowed', 'sacks'], ['Pressures', 'pressures'], ['Pancakes', 'pancakes'], ['Penalties', 'pen']],
  DE: [['Tkl', 'tkl'], ['TFL', 'tfl'], ['Sacks', 'sacks'], ['QB hits', 'qbh'], ['FF', 'ff'], ['PD', 'pd']],
  LB: [['Tkl', 'tkl'], ['TFL', 'tfl'], ['Sacks', 'sacks'], ['Int', 'int'], ['PD', 'pd'], ['FF', 'ff']],
  CB: [['Tkl', 'tkl'], ['Int', 'int'], ['PD', 'pd'], ['TFL', 'tfl'], ['FF', 'ff'], ['Targets', 'targets'], ['Comp. allowed', s => (s.targets ? `${Math.round(100 * (s.allowed ?? 0) / s.targets)}%` : '—')]],
  S: [['Tkl', 'tkl'], ['Int', 'int'], ['PD', 'pd'], ['TFL', 'tfl'], ['FF', 'ff']],
  K: [['FGM', 'fgm'], ['FGA', 'fga'], ['Pct', s => (100 * (s.fgm ?? 0) / Math.max(1, s.fga ?? 0)).toFixed(1)], ['Long', 'long', 'max'], ['XPM', 'xpm'], ['XPA', 'xpa'], ['Touchbacks', 'tb']],
  P: [['Punts', 'punts'], ['Avg', s => (s.avg ?? 0).toFixed(1)], ['Inside 20', 'in20'], ['Long', 'long', 'max'], ['Touchbacks', 'tb']],
  LS: [['Snaps', 'snaps'], ['Bad snaps', 'bad'], ['Tkl', 'tkl']],
}
STAT_COLS.FB = STAT_COLS.HB; STAT_COLS.TE = STAT_COLS.WR; STAT_COLS.IOL = STAT_COLS.OT; STAT_COLS.DT = STAT_COLS.DE
/** The stat that decides a player's "best season" (highlighted). */
const BEST_BY: Record<string, string> = { QB: 'yds', HB: 'yds', FB: 'yds', WR: 'yds', TE: 'yds', OT: 'pancakes', IOL: 'pancakes', DE: 'sacks', DT: 'sacks', LB: 'tkl', CB: 'pd', S: 'tkl', K: 'fgm', P: 'avg', LS: 'snaps' }

function CareerTable({ p }: { p: Prospect }) {
  const cols = STAT_COLS[p.fam] ?? [], car = p.career
  const total: Season = { year: 0, gp: 0, gs: 0 }
  for (const s of car) for (const [k, v] of Object.entries(s)) if (typeof v === 'number' && k !== 'year') total[k] = (total[k] ?? 0) + v
  for (const c of cols) if (c[2] === 'max' && typeof c[1] === 'string') total[c[1]] = Math.max(...car.map(s => s[c[1] as string] ?? 0))
  if (p.fam === 'P') total.avg = car.reduce((a, s) => a + (s.avg ?? 0) * (s.punts ?? 0), 0) / Math.max(1, total.punts ?? 0)
  const key = BEST_BY[p.fam], best = car.reduce((b, s) => ((s[key] ?? 0) > (b[key] ?? 0) ? s : b), car[0])
  const cell = (s: Season, c: Col) => (typeof c[1] === 'function' ? c[1](s) : s[c[1]] ?? '—')
  return (
    <div className="dr-stats-wrap">
      <table className="dr-stats">
        <thead><tr><th>Season</th><th>GP</th><th>GS</th>{cols.map(c => <th key={c[0]}>{c[0]}</th>)}</tr></thead>
        <tbody>
          {car.map(s => <tr key={s.year} className={s === best && car.length > 1 ? 'best' : undefined}><td>{s.year}</td><td>{s.gp}</td><td>{s.gs}</td>{cols.map(c => <td key={c[0]}>{cell(s, c)}</td>)}</tr>)}
          <tr className="tot"><td>Career</td><td>{total.gp}</td><td>{total.gs}</td>{cols.map(c => <td key={c[0]}>{cell(total, c)}</td>)}</tr>
        </tbody>
      </table>
    </div>
  )
}

const COMBINE: [label: string, key: 'forty' | 'split' | 'vert' | 'broad' | 'bench' | 'cone' | 'shuttle', show: (v: number) => string, lowIsGood: boolean][] = [
  ['40-yard dash', 'forty', v => `${v.toFixed(2)}s`, true], ['10-yard split', 'split', v => `${v.toFixed(2)}s`, true],
  ['Vertical jump', 'vert', v => `${v.toFixed(1)}"`, false], ['Broad jump', 'broad', v => `${Math.floor(v / 12)}'${v % 12}"`, false],
  ['Bench press (225)', 'bench', v => `${v} reps`, false], ['3-cone drill', 'cone', v => `${v.toFixed(2)}s`, true], ['20-yard shuttle', 'shuttle', v => `${v.toFixed(2)}s`, true],
]
/** Where a combine number ranks among the class's players at his position (0-100, higher is better). */
function percentile(p: Prospect, key: (typeof COMBINE)[number][1], lowIsGood: boolean, all: Prospect[]): number {
  const v = p.combine[key]
  if (v === null) return 0
  const vals = all.filter(q => q.fam === p.fam).map(q => q.combine[key]).filter((x): x is number => x !== null)
  const worse = vals.filter(x => (lowIsGood ? x > v : x < v)).length, same = vals.filter(x => x === v).length
  return Math.max(2, Math.min(99, Math.round((100 * (worse + same / 2)) / Math.max(1, vals.length))))
}
const barColor = (v: number) => (v >= 72 ? 'var(--good)' : v >= 56 ? 'var(--s1)' : v >= 40 ? 'var(--accent)' : 'var(--bad)')
const needClass = (label: string) => ({ 'Big need': 'big', Need: 'need', 'Some need': 'some', Set: 'set' }[label] ?? 'some')

export type ProfileTab = 'report' | 'college' | 'fits' | 'comps'
const TABS: [ProfileTab, string][] = [['report', 'Scouting report'], ['college', 'College career'], ['fits', 'Team fits'], ['comps', 'Comparisons']]

export function Profile({ p, cls, byId, teams, draft, watched, onWatch, onOpen, onClose, onCompare, enter }: {
  p: Prospect; cls: DraftClass; byId: Map<string, Prospect>; teams: Map<string, Team>
  draft: LiveDraft | null; watched: boolean; onWatch: () => void
  onOpen: (id: string) => void; onClose: () => void; onCompare: (id: string) => void
  /** Shown to people who run the draft, while it is live and he is still available. */
  enter?: { label: string; go: () => void }
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [tab, setTab] = useState<ProfileTab>('report')
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal() }, [])
  useEffect(() => { ref.current?.querySelector('.dr-pf')?.scrollTo(0, 0) }, [p.id, tab])
  const pick: DraftPick | undefined = draft?.picks.find(x => x.prospect === p.id)
  const team = pick ? teams.get(pick.team) : undefined
  const tone = team?.color ?? '#16233d'
  const names = cls.meta.gradeNames[p.fam] ?? []
  const tagsOf = (kind: string) => p.tags.filter(id => cls.meta.tags[id]?.[1] === kind).map(id => cls.meta.tags[id][2])
  const strengths = tagsOf('plus').length ? tagsOf('plus') : p.str ?? []
  const concerns = tagsOf('minus').length ? tagsOf('minus') : p.con ?? []
  const first = p.career[0]?.year, last = p.career[p.career.length - 1]?.year
  const needOf = (teamName: string) => cls.teams.find(t => t.team === teamName)?.needs.find(n => n.group === p.group)

  return (
    <dialog ref={ref} className="dr-dialog" aria-label={`Scouting profile: ${p.name}`} onClose={onClose} onClick={e => { if (e.target === ref.current) ref.current?.close() }}>
      <div className="dr-pf">
        <header className="dr-pf-hero" style={{ background: `linear-gradient(115deg, ${tone}, color-mix(in srgb, ${tone} 45%, #05070d) 80%)` }}>
          <img className="dr-ghost" src={team ? `/${team.logo}` : '/league-logo.png'} alt="" />
          <div className="dr-pf-id">
            <div className="dr-kicker">#{p.rank} overall · {p.posLabel}{p.posRank} · {p.school}</div>
            <h2 className="display">{p.name}</h2>
            <div className="dr-sub">{p.arch} · {p.cls} · {p.home}</div>
          </div>
          <div className="dr-pf-grade"><small>Prospect grade</small><b className="num">{grade2(p.grade)}</b><span>{gradeBand(p.grade)}</span></div>
          <button type="button" className="dr-close" onClick={() => ref.current?.close()} aria-label="Close">×</button>
        </header>
        <div className="dr-pf-strip">
          {[['Height', p.htText], ['Weight', `${p.wt} lb`], ['Age', p.age], ['Arm', `${p.combine.arm}"`], ['Hand', `${p.combine.hand}"`], ['Projection', p.proj]].map(([k, v]) => <div key={k}><small>{k}</small><b>{v}</b></div>)}
        </div>
        <div className="dr-pf-tabs" role="tablist">
          {TABS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>)}
        </div>

        <div className="dr-pf-pane">
          {tab === 'report' && (
            <div className="dr-two">
              <div>
                <section><h4>Scouting report</h4><p>{p.report}</p></section>
                {p.tags.length > 0 && <section><h4>Scouting tags</h4><div className="dr-tags">{p.tags.map(id => <Tag key={id} id={id} cls={cls} />)}</div><p className="muted dr-note">Hover a tag for what it means.</p></section>}
                <section><h4>Strengths</h4>{strengths.length ? <ul className="dr-plus">{strengths.map(s => <li key={s}>{s}</li>)}</ul> : <p className="muted">Solid across the board without a standout trait.</p>}</section>
                <section><h4>Concerns</h4>{concerns.length ? <ul className="dr-minus">{concerns.map(s => <li key={s}>{s}</li>)}</ul> : <p className="muted">Nothing stands out as a weakness.</p>}</section>
              </div>
              <div>
                <section><h4>Trait grades</h4>
                  <div className="dr-traits">{names.map((n, i) => <div key={n} className="dr-trait"><span>{n}</span><span className="dr-bar"><i style={{ width: `${p.gv[i]}%`, background: barColor(p.gv[i]) }} /></span><b>{p.gl[i]}</b></div>)}</div>
                </section>
                <section><h4>Combine</h4>
                  <table className="dr-combine"><tbody>
                    {COMBINE.filter(c => p.combine[c[1]] !== null).map(([label, key, show, low]) => {
                      const pct = percentile(p, key, low, cls.prospects)
                      return <tr key={key}><td>{label}</td><td className="num">{show(p.combine[key] as number)}</td><td><div className="dr-bar" title={`Better than ${pct}% of the class's ${p.posLabel}s`}><i style={{ width: `${pct}%`, background: 'var(--s1)' }} /></div></td></tr>
                    })}
                  </tbody></table>
                  <p className="muted dr-note">Bars: where he ranks among the class's {p.posLabel}s.</p>
                </section>
              </div>
            </div>
          )}

          {tab === 'college' && (
            <>
              <div className="dr-college"><div className="dr-seal">{p.school.split(/\s+/).map(w => w[0]).join('').slice(0, 3).toUpperCase()}</div>
                <div><b className="display">{p.school}</b><div className="muted">{p.conf} · {first}–{last} · {p.career.length} seasons, {p.career.reduce((a, s) => a + s.gs, 0)} starts · #{p.num} · from {p.home}</div></div></div>
              <section><h4>College stats</h4><CareerTable p={p} /><p className="muted dr-note">Best season highlighted. College careers are written for the site; they aren’t in Madden.</p></section>
              <div className="dr-two" style={{ marginTop: 16 }}>
                <section><h4>Honors</h4>{p.awards.length ? <ul className="dr-awards">{p.awards.map(a => <li key={a}>{a}</li>)}</ul> : <p className="muted">No major honors.</p>}</section>
                <section><h4>Played with</h4>
                  {p.pros.length > 0 && <><div className="dr-h5">Now in the league</div>
                    {p.pros.map(([i, years]) => { const L = cls.meta.league[i]; return <div key={i} className="dr-mate"><Logo team={L[1]} size={24} /><span><b>{L[0]}</b> <span className="muted">{L[2]} · {L[1]} · {L[3]}</span></span><span className="muted num">{years}</span></div> })}</>}
                  {p.mates.length > 0 && <><div className="dr-h5">Also in this class</div>
                    {p.mates.map(id => { const m = byId.get(id); return m ? <div key={id} className="dr-mate"><span className="dr-rk num">#{m.rank}</span><span><button type="button" className="dr-link" onClick={() => onOpen(m.id)}>{m.name}</button> <span className="muted">{m.posLabel} · {grade2(m.grade)}</span></span><span className="muted">{m.proj}</span></div> : null })}</>}
                  {!p.pros.length && !p.mates.length && <p className="muted">No teammates in the league or in this class.</p>}
                </section>
              </div>
            </>
          )}

          {tab === 'fits' && (
            <section><h4>Best team fits</h4>
              {p.fits.length ? p.fits.map(([name, , slot]) => {
                const t = teams.get(name), need = needOf(name), used = !!draft?.picks.some(x => x.slot === slot)
                return (
                  <div key={name} className="dr-fit"><Logo team={name} size={42} />
                    <div><b>{t ? `${t.city} ${t.name}` : name}{need && <span className={`dr-need ${needClass(need.label)}`}>{need.label} at {p.group}</span>}</b>
                      <ul>{need?.why.slice(0, 3).map(w => <li key={w}>{w}</li>)}{need?.starters.length ? <li>Starting now: {need.starters.map(s => s[0]).join(', ')}</li> : null}</ul></div>
                    <div className="dr-fit-pick">{used ? 'Pick used' : 'Picks at'}<b className="num">No. {slot}</b></div>
                  </div>
                )
              }) : <p className="muted">No team both needs a {p.posLabel} and picks where he’s projected to go.</p>}
              <p className="muted dr-note">A fit is a team that needs his position and has a pick near where he projects (No. {p.rank} on the board). Needs and pick numbers are as of {cls.meta.built}.</p>
            </section>
          )}

          {tab === 'comps' && (
            <>
              {p.ceil && p.floor && (
                <section><h4>League comparisons</h4>
                  <div className="dr-cf">
                    {([['Ceiling', 'If it all comes together', p.ceil, 'up'], ['Floor', 'If it doesn’t', p.floor, 'down']] as const).map(([label, sub, c, k]) => (
                      <div key={label} className={`dr-cf-card ${k}`}><div className="dr-cf-k">{label}<small>{sub}</small></div>
                        <div className="dr-comp"><Logo team={c[1]} size={40} /><div><b>{c[0]}</b><div className="muted">{c[2]} · {c[1]}</div></div></div></div>
                    ))}
                  </div>
                  <p className="muted dr-note">Scouts’ comparisons with players in the league today, matched on build and style. Opinions, not projections.</p>
                </section>
              )}
              <section><h4>Most similar prospects in this class</h4>
                <div className="dr-sims">{p.comps.map(id => { const q = byId.get(id); return q ? <button key={id} type="button" className="dr-sim" onClick={() => onOpen(q.id)}><span className="dr-rk display">{q.rank}</span><span><b>{q.name}</b><span className="muted">{q.posLabel} · {q.school} · {q.htText}, {q.wt} · {q.proj}</span></span><span className="num dr-g">{grade2(q.grade)}</span></button> : null })}</div>
              </section>
              <section><button type="button" className="btn ghost" onClick={() => onCompare(p.id)}>Compare him with someone →</button></section>
            </>
          )}
        </div>

        <footer className="dr-pf-foot">
          {pick ? <span className="dr-status"><Logo team={pick.team} size={26} />Selected by the {pick.team} · Round {pick.round}, pick {pick.slot}</span>
            : <span className="dr-status avail">● {draft && draft.status !== 'scouting' ? 'Available' : `Projected ${p.proj.toLowerCase()}`}</span>}
          <span className="dr-row">
            <button type="button" className="btn ghost" onClick={onWatch} aria-pressed={watched}>{watched ? '★ On your watchlist' : '☆ Add to watchlist'}</button>
            {enter && !pick && <button type="button" className="btn" onClick={enter.go}>{enter.label}</button>}
          </span>
        </footer>
      </div>
    </dialog>
  )
}
