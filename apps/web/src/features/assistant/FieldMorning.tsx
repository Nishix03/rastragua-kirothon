/** Paisaje de bienvenida del chat. Se adapta al tema de la consola. */
export function FieldMorning() {
  return <svg className="sv-morning" viewBox="0 0 320 122" fill="none" aria-hidden="true">
    <circle cx="173" cy="50" r="40" fill="#edb346" opacity=".13" />
    <circle cx="173" cy="50" r="31" fill="#f4bf58" />
    <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M95 25q7-1 11 6 4-8 11-9M119 39q5-1 8 4 1-5 7-6M73 39q5-1 8 4 1-5 6-6" />
      <path d="M38 78q43-12 76-6c18-2 30-14 46-12 25 3 50-41 94-9l28 19" fill="var(--sv-paper)" />
      <path d="M150 78c74-34 93-4 134-10M265 69V45m0 10c0-13-4-20-13-23m13 18q4-14 17-17m-17 17q-12-11-21-6m21 6q12-9 21-4" />
      <path d="M235 71V56m-4 4 4-8 4 8v6h-8zM60 76V58m-5 9 5-17 5 17v4H55z" fill="currentColor"/>
      <path d="M21 80q64-28 143 6 76-27 135-12" fill="var(--sv-paper)" />
    </g>
    <path d="M18 82q74-27 152 6c53-16 84-19 133-11l-38 15c-65 24-157 30-247-10Z" fill="currentColor" opacity=".13" />
    <g stroke="currentColor" strokeLinecap="round">
      <path strokeWidth="2.6" d="M21 80q64-28 143 6 76-27 135-12M87 101c50-19 119-30 182-13M118 109c39-18 92-27 138-16M155 112q28-16 72-17M193 109l19-9" />
      <path strokeWidth="2" d="M35 85q44-18 107-6M48 91q29-13 71-10M65 96q18-8 42-11" />
    </g>
  </svg>;
}

export function TaskIcon({ kind }: { kind: 'field' | 'rain' | 'visit' }) {
  const shapes = {
    field: 'M3 8l9-5 9 5-9 5zm0 4 9 5 9-5M3 16l9 5 9-5',
    rain: 'M6 14a4 4 0 0 1 0-8 6 6 0 0 1 11 1 3.5 3.5 0 1 1 1 7H6Zm2 3-1 3m6-3-1 3m6-3-1 3',
    visit: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm2-2v4m10-4v4M3 10h18m-12 5 2 2 4-4',
  };
  return <svg className={'sv-task-icon is-' + kind} width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={shapes[kind]} /></svg>;
}
