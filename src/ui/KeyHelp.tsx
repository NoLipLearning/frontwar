import { KEY_ACTIONS, keyLabel, useSettings } from './settings';
import { wt } from './lang/war.en';

/** The fixed keys that cannot be rebound, as [keys, text key]. */
const FIXED: [string, string][] = [
  ['Arrows', 'help.arrows'], ['Page Up / Down', 'help.zoom'], ['1 to 5', 'help.speed'],
  ['Ctrl+S', 'help.save'], ['Ctrl+Z', 'help.undo'], ['Double click', 'help.same'], ['Ctrl+F', 'help.find'], ['Ctrl+1 to 9', 'help.groupSave'], ['Shift+1 to 9', 'help.groupRecall'],
  ['Drag', 'help.box'], ['Shift+click', 'help.addPick'], ['Right click', 'help.order'], ['Right drag', 'help.pan'], ['Shift+click army', 'help.putIn'], ['Escape', 'help.escape'], ['?', 'help.help'],
];

/** Every key in one list: the rebindable ones as set now, then the fixed ones. */
export function KeyHelp({ onClose }: { onClose: () => void }) {
  const s = useSettings();
  return (
    <div className="confirm-back" role="presentation" onClick={onClose}>
      <section className="panel key-help" role="dialog" aria-label={wt('help.title')} data-testid="key-help" onClick={(e) => e.stopPropagation()}>
        <h1>{wt('help.title')}</h1>
        <div className="key-grid">
          {KEY_ACTIONS.filter((a) => a !== 'console' || s.devTools).map((a) => <div key={a}><kbd>{keyLabel(s.keys[a])}</kbd> <span>{wt(`key.${a}`)}</span></div>)}
          {FIXED.map(([k, text]) => <div key={text}><kbd>{k}</kbd> <span>{wt(text as 'help.title')}</span></div>)}
        </div>
        <button onClick={onClose}>{wt('help.close')}</button>
      </section>
    </div>
  );
}
