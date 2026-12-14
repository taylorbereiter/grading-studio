// The command bar (Ctrl/Cmd+K), split into its own module so the shell can lazy-load it on first open
// while ui/services.jsx and ui/index.js continue to re-export CommandBar.
import { h, Fragment } from 'preact';
import { useState, useEffect, useId } from 'preact/hooks';
import { Icon } from './icons.js';
import { useModal } from './overlay.jsx';
import { t } from '../i18n/t.js';
import { findCommands, onCommandsChange, setCommandOpener, commandsOpened } from '../services/commands.js';
import { register, pieces } from '../services/shortcuts.js';

export function CommandBarModal({ open, onClose }) {
  const [q, setQ] = useState(''), [at, setAt] = useState(0), [, bump] = useState(0), id = useId();
  const p = useModal(open, onClose, { initial: 'input' });
  useEffect(() => onCommandsChange(() => bump(n => n + 1)), []);
  useEffect(() => { if (open) { setQ(''); setAt(0); commandsOpened(); } }, [open]);
  const found = open ? findCommands(q) : [];
  const run = c => { onClose(); setTimeout(() => c.run(), 0); };
  const key = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt(i => (i + 1) % Math.max(1, found.length)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => (i - 1 + found.length) % Math.max(1, found.length)); }
    else if (e.key === 'Enter' && found[at]) { e.preventDefault(); run(found[at]); }
  };
  useEffect(() => { const el = document.getElementById(id + '-' + at); if (el) el.scrollIntoView({ block: 'nearest' }); }, [at, open]);
  let last = null;
  return <dialog class="cmd" aria-label={t('cmd.title')} {...p}>
    {open && <>
      <div class="q"><Icon name="search" size="lg" />
        <input data-autofocus value={q} onInput={e => { setQ(e.currentTarget.value); setAt(0); }} onKeyDown={key} placeholder={t('cmd.placeholder')} role="combobox" aria-expanded="true" aria-controls={id + '-l'} aria-activedescendant={found[at] ? id + '-' + at : undefined} aria-autocomplete="list" aria-label={t('cmd.title')} /></div>
      {found.length ? <ul class="res" role="listbox" id={id + '-l'}>
        {found.map((c, i) => { const head = c.group !== last ? (last = c.group) : null; return <>
          {head && <li class="gh" role="presentation">{head}</li>}
          <li id={id + '-' + i} class="row" role="option" aria-selected={String(i === at)} onClick={() => run(c)} onMouseMove={() => at !== i && setAt(i)}>
            <span class="ri">{c.icon && <Icon name={c.icon} />}</span><span>{c.label}</span>{c.keys && pieces(c.keys).map(k => <kbd>{k}</kbd>)}</li></>; })}
      </ul> : <div class="none" role="status">{t('cmd.none', { q })}</div>}
      <div class="ft"><span><kbd>↑</kbd><kbd>↓</kbd>{t('cmd.move')}</span><span><kbd>↵</kbd>{t('cmd.run')}</span><span><kbd>{pieces('escape')[0]}</kbd>{t('common.close')}</span></div>
    </>}
  </dialog>;
}

// Mount once. Ctrl/Cmd+K opens it from anywhere (the shortcut is in the shortcut list like any other).
export function CommandBar() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setCommandOpener(() => setOpen(true));
    const off1 = register({ id: 'command-bar', keys: 'mod+k', label: 'cmd.open', inInputs: true, inDialogs: true, run: () => setOpen(o => !o) });
    return () => { off1(); setCommandOpener(null); };
  }, []);
  return <CommandBarModal open={open} onClose={() => setOpen(false)} />;
}
