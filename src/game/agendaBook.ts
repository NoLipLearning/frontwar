import index from '../../data/agendas/index.json';
import deu from '../../data/agendas/DEU.json';
import fra from '../../data/agendas/FRA.json';
import pol from '../../data/agendas/POL.json';
import sun from '../../data/agendas/SUN.json';
import gbr from '../../data/agendas/GBR.json';
import usa from '../../data/agendas/USA.json';
import jpn from '../../data/agendas/JPN.json';
import chn from '../../data/agendas/CHN.json';
import ita from '../../data/agendas/ITA.json';
import esp from '../../data/agendas/ESP.json';
import tur from '../../data/agendas/TUR.json';
import yug from '../../data/agendas/YUG.json';
import rou from '../../data/agendas/ROU.json';
import bgr from '../../data/agendas/BGR.json';
import grc from '../../data/agendas/GRC.json';
import hun from '../../data/agendas/HUN.json';
import dominion from '../../data/agendas/dominion.json';
import generic from '../../data/agendas/generic.json';
import economy from '../../data/rules/economy.json';
import { assembleAgendaBook, type AgendaBook, type AgendaTree, type Building } from '../sim';

/** The most of each levelled building a state can hold, so goals never build past what a player could. */
const maxLevels: Partial<Record<Building, number>> = {};
for (const [building, rule] of Object.entries(economy.buildings)) if (rule.maxLevel > 0) maxLevels[building as Building] = rule.maxLevel;

/** Every Agenda tree, put together once. Add a new tree file here and in data/agendas/index.json. */
export const AGENDAS: AgendaBook = assembleAgendaBook(
  index as unknown as Omit<AgendaBook, 'trees'>,
  [deu, fra, pol, sun, gbr, usa, jpn, chn, ita, esp, tur, yug, rou, bgr, grc, hun, dominion, generic] as unknown as AgendaTree[],
  maxLevels,
);
