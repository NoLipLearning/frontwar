import defaults from '../../data/ai/default.json';
import deu from '../../data/ai/DEU.json';
import ita from '../../data/ai/ITA.json';
import jpn from '../../data/ai/JPN.json';
import sun from '../../data/ai/SUN.json';
import gbr from '../../data/ai/GBR.json';
import fra from '../../data/ai/FRA.json';
import usa from '../../data/ai/USA.json';
import chn from '../../data/ai/CHN.json';
import pol from '../../data/ai/POL.json';
import esp from '../../data/ai/ESP.json';
import fin from '../../data/ai/FIN.json';
import rou from '../../data/ai/ROU.json';
import hun from '../../data/ai/HUN.json';
import bgr from '../../data/ai/BGR.json';
import grc from '../../data/ai/GRC.json';
import yug from '../../data/ai/YUG.json';
import nld from '../../data/ai/NLD.json';
import bel from '../../data/ai/BEL.json';
import theatres from '../../data/ai/theatres.json';
import campaigns from '../../data/ai/campaigns.json';
import type { Campaign, Strategy, StrategyBook, TheatreArea } from '../sim';

/**
 * The computer's strategy files, put together once: `default.json` for everyone, and a country's
 * own file over it. Add a new country's file here (its file name is its country ID).
 */
export const STRATEGIES: StrategyBook = {
  default: defaults as unknown as Strategy,
  theatres: theatres.areas as unknown as TheatreArea[],
  campaigns: { buildUpMilli: campaigns.buildUpMilli, leadMilli: campaigns.leadMilli, holdKeepMilli: campaigns.holdKeepMilli, wholeFront: campaigns.wholeFront, axisSectors: campaigns.axisSectors, countries: campaigns.countries as unknown as Record<string, Campaign[]> },
  countries: { DEU: deu, ITA: ita, JPN: jpn, SUN: sun, GBR: gbr, FRA: fra, USA: usa, CHN: chn, POL: pol, ESP: esp, FIN: fin, ROU: rou, HUN: hun, BGR: bgr, GRC: grc, YUG: yug, NLD: nld, BEL: bel } as unknown as Record<string, Partial<Strategy>>,
};
