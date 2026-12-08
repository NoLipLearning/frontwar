/** All text the player sees, in English. Other languages will be added as files like this one. */
export const en = {
  'app.pause': 'Pause',
  'app.pauseHint': 'Pause (Space)',
  'app.speedHint': 'Speed {n} (key {n})',
  'app.save': 'Save',
  'app.load': 'Load',
  'app.newGame': 'New game',
  'app.saved': 'Game saved',
  'app.loaded': 'Game loaded',
  'app.noSave': 'No save found',
  'app.restarted': 'New game started',
  'map.loading': 'Loading the world map ...',
  'map.failed': 'The map could not be loaded: {reason}',
  'map.mode': 'Map mode',
  'map.mode.political': 'Countries',
  'map.mode.states': 'States',
  'map.mode.provinces': 'Provinces',
  'map.zoomIn': 'Zoom in',
  'map.zoomOut': 'Zoom out',
  'map.sea': 'Sea',
  'map.hint': 'Drag to move. Scroll to zoom. Click a province to select it.',
  'map.placeholderBorders': 'Europe and the Soviet Union show 1936 borders, drawn roughly along modern regional lines. The rest of the world is still modern.',
  'province.title': 'Province {id}',
  'province.country': 'Country',
  'province.state': 'State',
  'province.coast': 'Coast',
  'province.coastal': 'On the coast',
  'province.inland': 'Inland',
  'province.neighbours': 'Borders',
  'province.neighbourCount': '{n} provinces',
  'province.stateSize': 'State size',
  'province.stateProvinces': '{n} provinces',
  'province.none': 'Click a province on the map to see what it is.',
  'debug.title': 'Test controls',
  'debug.country': 'Country',
  'debug.mandate': 'Mandate',
  'debug.spend': 'Spend 10',
  'debug.spendReason': 'Test spend',
  'debug.fingerprint': 'State fingerprint',
} as const;

export type TextKey = keyof typeof en;

export function t(key: TextKey, values: Record<string, string | number> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''));
}
