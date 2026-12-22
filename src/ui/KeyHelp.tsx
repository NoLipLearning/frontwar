import { KEY_ACTIONS, keyLabel, useSettings } from './settings';
import { wt } from './lang/war.en';

/** What the fixed keys do. The key itself is the text `help.key.<id>`, what it does `help.<id>`. */
const FIXED = ['arrows', 'zoom', 'speed', 'save', 'undo', 'same', 'find', 'groupSave', 'groupRecall', 'box', 'addPick', 'order', 'pan', 'putIn', 'escape', 'help'] as const;

/** Every key in one list: the rebindable ones as set now, then the fixed ones. */
export function KeyHelp({ onClose }: { onClose: () => void }) {
  const s = useSettings();
  return (
    <div className="confirm-back" role="presentation" onClick={onClose}>
      <section className="panel key-help" role="dialog" aria-label={wt('help.title')} data-testid="key-help" onClick={(e) => e.stopPropagation()}>
        <h1>{wt('help.title')}</h1>
        <div className="key-grid">
          {KEY_ACTIONS.filter((a) => a !== 'console' || s.devTools).map((a) => <div key={a}><kbd>{keyLabel(s.keys[a])}</kbd> <span>{wt(`key.${a}`)}</span></div>)}
          {FIXED.map((id) => <div key={id}><kbd>{wt(`help.key.${id}`)}</kbd> <span>{wt(`help.${id}`)}</span></div>)}
        </div>
        <button onClick={onClose}>{wt('help.close')}</button>
      </section>
    </div>
  );
}
