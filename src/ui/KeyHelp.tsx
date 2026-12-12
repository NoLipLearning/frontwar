import { KEY_ACTIONS, keyLabel, useSettings } from './settings';
import { wt } from './lang/war.en';

/** The fixed keys that cannot be rebound, as [keys, text key]. */
const FIXED: [string, string][] = [
  ['Arrows', 'help.arrows'], ['Page Up / Down', 'help.zoom'], ['Home', 'help.home'], ['1 to 5', 'help.speed'],
  ['Ctrl+S', 'help.save'], ['L', 'help.ledger'], ['O', 'help.outliner'], ['H', 'help.wiki'], ['M', 'help.mode'],
  ['/ or Ctrl+F', 'help.find'], ['.', 'help.idle'], ['Ctrl+1 to 9', 'help.groupSave'], ['Shift+1 to 9', 'help.groupRecall'],
  ['Shift+drag', 'help.box'], ['Right click', 'help.order'], ['Escape', 'help.escape'], ['F1 or ?', 'help.help'],
];

/** Every key in one list: the rebindable ones as set now, then the fixed ones. */
export function KeyHelp({ onClose }: { onClose: () => void }) {
  const s = useSettings();
  return (
    <div className="confirm-back" role="presentation" onClick={onClose}>
      <section className="panel key-help" role="dialog" aria-label={wt('help.title')} data-testid="key-help" onClick={(e) => e.stopPropagation()}>
        <h1>{wt('help.title')}</h1>
        <div className="key-grid">
          {KEY_ACTIONS.map((a) => <div key={a}><kbd>{keyLabel(s.keys[a])}</kbd> <span>{wt(`key.${a}`)}</span></div>)}
          {FIXED.map(([k, text]) => <div key={text}><kbd>{k}</kbd> <span>{wt(text as 'help.title')}</span></div>)}
        </div>
        <button onClick={onClose}>{wt('help.close')}</button>
      </section>
    </div>
  );
}
