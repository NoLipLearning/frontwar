import { computerGame, loadWorld } from './lib/world';
import { HOURS_PER_DAY, dateFromHour, hourOfYearStart } from '../src/sim';
const seed = Number(process.argv[2] ?? 1);
const world = loadWorld();
const L: any = world.land;
const s = computerGame(world, seed, '1936');
s.advance(hourOfYearStart(1941) - s.state.hour);
const moscow = (world as any).scenario.countries.find((c: any) => c.id === 'SUN')?.capital;
for (let m = 0; m < 24; m++) {
  s.advance(30 * HOURS_PER_DAY);
  const st: any = s.state;
  const d = dateFromHour(st.hour);
  const cap = st.countries.SUN?.capital;
  const capHolder = st.control[cap] ?? st.states[L.state[cap]]?.owner;
  let deuInSun = 0, sunInDeu = 0;
  for (const [p, c] of Object.entries(st.control ?? {})) { const o = st.states[L.state[Number(p)]]?.owner; if (c === 'DEU' && o === 'SUN') deuInSun++; if (c === 'SUN' && (o === 'DEU')) sunInDeu++; }
  const war = st.conflicts?.some((c: any) => c.attackers.includes('DEU') && c.defenders.includes('SUN') || c.attackers.includes('SUN') && c.defenders.includes('DEU'));
  const u = (o: string) => Object.values(st.units).filter((x: any) => x.owner === o).length;
  console.log(`${d.year}-${d.month} war:${war} SUNstates:${Object.values(st.states).filter((x:any)=>x.owner==='SUN').length} DEUholdsSUNprov:${deuInSun} SUNholdsDEUprov:${sunInDeu} Moscow(${cap}) held by ${capHolder} units DEU ${u('DEU')} SUN ${u('SUN')}`);
}
