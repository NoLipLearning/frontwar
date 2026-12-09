import { useEffect, useRef, useState } from 'react';
import { dateFromHour, formatDate, type Command, type CommandResult } from '../sim';
import { parseConsole, type ConsoleContext } from './console';
import { consoleText as T, ct } from './lang/console.en';

interface Props {
  context: ConsoleContext;
  /** False in multiplayer: the console shows why it is off and does nothing. */
  allowed: boolean;
  issue: (command: Command) => CommandResult;
  runFor: (hours: number, done?: () => void) => void;
  onTag: (country: string) => void;
  fingerprint: () => string;
  onClose: () => void;
}

/** A line-at-a-time test console. Every change it makes is an ordinary command, so replays and saves still work. */
export function Console({ context, allowed, issue, runFor, onTag, fingerprint, onClose }: Props) {
  const [lines, setLines] = useState<string[]>([T.hint]);
  const [text, setText] = useState('');
  const [past, setPast] = useState<string[]>([]);
  const [back, setBack] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const contextRef = useRef(context);
  contextRef.current = context;

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [lines]);

  const run = (line: string) => {
    const out: string[] = [`> ${line}`];
    if (!allowed) {
      setLines((l) => [...l, ...out, T.off].slice(-300));
      return;
    }
    const action = parseConsole(line, contextRef.current);
    out.push(...action.lines);
    if (action.commands.length > 0) {
      const failed = action.commands.map(issue).filter((r): r is { ok: false; reason: string } => !r.ok);
      if (failed.length === 0) out.push(T.done);
      else out.push(...[...new Set(failed.map((f) => f.reason))], failed.length < action.commands.length ? `${action.commands.length - failed.length} of ${action.commands.length} done.` : '');
    }
    if (action.tag) onTag(action.tag);
    if (action.fingerprint) out.push(fingerprint());
    if (action.runHours) {
      runFor(action.runHours, () => setLines((l) => [...l, ct(T.ran, { date: formatDate(dateFromHour(contextRef.current.state.hour)) })].slice(-300)));
    }
    setLines((l) => (action.clear ? [] : [...l, ...out.filter((x) => x !== '')].slice(-300)));
  };

  return (
    <section className="panel console" data-testid="console" aria-label={T.title}>
      <div className="console-log" ref={log}>
        {lines.map((l, i) => (
          <div key={i} className={l.startsWith('> ') ? 'console-in' : ''}>{l || ' '}</div>
        ))}
      </div>
      <input
        ref={input}
        data-testid="console-input"
        value={text}
        placeholder={T.placeholder}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            if (text.trim()) {
              run(text.trim());
              setPast((p) => [...p.filter((x) => x !== text.trim()), text.trim()].slice(-50));
            }
            setText('');
            setBack(-1);
          } else if (e.key === 'Escape' || e.key === '`') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const next = e.key === 'ArrowUp' ? (back < 0 ? past.length - 1 : Math.max(0, back - 1)) : back < 0 ? -1 : back + 1;
            if (next < 0 || next >= past.length) {
              setBack(-1);
              setText('');
            } else {
              setBack(next);
              setText(past[next]!);
            }
          }
        }}
      />
    </section>
  );
}
