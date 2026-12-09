import index from '../../data/agendas/index.json';
import deu from '../../data/agendas/DEU.json';
import fra from '../../data/agendas/FRA.json';
import pol from '../../data/agendas/POL.json';
import sun from '../../data/agendas/SUN.json';
import generic from '../../data/agendas/generic.json';
import { assembleAgendaBook, type AgendaBook, type AgendaTree } from '../sim';

/** Every Agenda tree, put together once. Add a new tree file here and in data/agendas/index.json. */
export const AGENDAS: AgendaBook = assembleAgendaBook(
  index as unknown as Omit<AgendaBook, 'trees'>,
  [deu, fra, pol, sun, generic] as unknown as AgendaTree[],
);
