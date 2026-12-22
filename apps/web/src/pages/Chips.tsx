import { useRef, useState } from 'react';
import './mfa.css';

const ADDR = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/;
const split = (s: string): string[] => s.split(/[,;\s]+/).filter(Boolean);

export const mailsValid = (value: string): boolean => split(value).every((a) => ADDR.test(a)) && split(value).length <= 10;

/** E-Mail-Adressen als Blöcke. Der Wert bleibt eine durch Komma getrennte Zeichenkette. */
export default function MailChips({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const list = split(value);

  const add = (text: string) => {
    const next = [...list];
    for (const a of split(text)) if (!next.some((x) => x.toLowerCase() === a.toLowerCase())) next.push(a);
    setDraft('');
    onChange(next.join(', '));
  };
  const remove = (i: number) => onChange(list.filter((_, n) => n !== i).join(', '));

  return (
    <>
      <div className='chips' onClick={() => input.current?.focus()}>
        {list.map((a, i) => (
          <span key={a} className={'mail' + (ADDR.test(a) ? '' : ' bad')}>
            {a}
            <button type='button' aria-label={a + ' entfernen'} onClick={() => remove(i)}>
              ×
            </button>
          </span>
        ))}
        <input
          ref={input}
          value={draft}
          aria-label='Empfängeradresse hinzufügen'
          placeholder={list.length === 0 ? 'du@example.org, dann Enter' : ''}
          autoComplete='off'
          inputMode='email'
          onChange={(e) => (/[,;\s]/.test(e.target.value) ? add(e.target.value) : setDraft(e.target.value))}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === 'Tab') && draft.trim()) {
              e.preventDefault();
              add(draft);
            } else if (e.key === 'Backspace' && !draft && list.length > 0) remove(list.length - 1);
          }}
          onPaste={(e) => {
            e.preventDefault();
            add(draft + e.clipboardData.getData('text'));
          }}
          onBlur={() => draft.trim() && add(draft)}
        />
      </div>
      {!mailsValid(value) && <span className='hint err'>{list.length > 10 ? 'Höchstens 10 Adressen.' : 'Rot markierte Adressen sind ungültig.'}</span>}
    </>
  );
}
