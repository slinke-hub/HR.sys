import React from 'react';
import { ArrowUpRight, ChartNoAxesCombined, Users } from 'lucide-react';
import { money } from '../crm-dashboard.jsx';
import { stageLabel } from './pipeline.mjs';
import { winRate } from './sales.mjs';
import { salesCopy } from './sales-copy.mjs';

export const rateLabel = result => winRate(result) === null ? '—' : winRate(result) + '%';

export function Insights({summary, lang, text, t, financials, ownerName, inspect}) {
  const s = salesCopy[lang];
  const {total, byStage, team} = summary;
  const peak = Math.max(1, ...Array.from(byStage.values(), row => row.count));
  const closed = total.won + total.lost;
  const split = closed ? (total.won / closed * 100) : 0;
  return <section className="v2-insights" aria-label={s.insights}>
    <p className="v2-scope">{s.scope}{total.review > 0 && ' · ' + s.unclassified + ' (' + total.review + ')'}</p>
    <section className="v2-panel v2-distribution">
      <h2><ChartNoAxesCombined size={19}/>{s.mix}</h2>
      {Array.from(byStage, ([key, row]) =>
        <button type="button" key={key} data-inspect-stage={key} disabled={!row.count}
          onClick={() => inspect({stage:key})} aria-label={s.see + ' · ' + stageLabel(key,lang) + ' (' + row.count + ')'}>
          <span>{stageLabel(key,lang)}</span>
          <span className="v2-track" aria-hidden="true"><i style={{width:row.count / peak * 100 + '%'}}/></span>
          <b>{row.count}</b>
          {financials && <bdi dir="ltr">SAR {money(row.value)}</bdi>}
          <ArrowUpRight size={15}/>
        </button>)}
    </section>
    <section className="v2-panel v2-outcomes">
      <h2>{s.results}<span>{closed}</span></h2>
      <div className="v2-ring" style={{'--won-share':split+'%', '--ring-rest':closed?'var(--v2-lost)':'var(--v2-line)'}}>
        <div><strong dir="ltr">{rateLabel(total)}</strong><span>{t.rate}</span></div>
      </div>
      <div className="v2-legend">{['WON','LOST'].map(key=>
        <button type="button" key={key} disabled={!byStage.get(key).count} onClick={()=>inspect({stage:key})}>
          <i/>{stageLabel(key,lang)}<b>{byStage.get(key).count}</b>
        </button>)}</div>
    </section>
    <section className="v2-panel v2-team">
      <h2><Users size={18}/>{s.team}</h2><p>{s.credit}</p>
      {team.length ? <div className="v2-table-wrap" role="region" tabIndex={0} aria-label={s.team}>
        <table><thead><tr>
          <th scope="col">{t.owner}</th><th scope="col">{text.openDeals}</th><th scope="col">{t.overdue}</th>
          <th scope="col">{text.won}</th><th scope="col">{text.lost}</th><th scope="col">{t.rate}</th>
          {financials && <th scope="col">{s.value}</th>}
        </tr></thead><tbody>
          {team.map(row => <tr key={row.id}>
            <th scope="row"><button type="button" data-inspect-owner={row.id} onClick={()=>inspect({owner:row.id})}
              aria-label={s.see + ' · ' + ownerName(row.id)}>
              <bdi>{ownerName(row.id)}</bdi><ArrowUpRight size={14}/></button></th>
            <td>{row.open}</td><td className={row.overdue ? 'v2-warning' : ''}>{row.overdue}</td>
            <td>{row.won}</td><td>{row.lost}</td><td><bdi dir="ltr">{rateLabel(row)}</bdi></td>
            {financials && <td><bdi dir="ltr">SAR {money(row.wonValue)}</bdi></td>}
          </tr>)}
        </tbody></table>
      </div> : <p>{t.empty}</p>}
    </section>
  </section>;
}
