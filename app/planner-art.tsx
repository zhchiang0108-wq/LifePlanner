import React, { useId } from 'react';

export function PlannerBrand() {
  return <div className="brand">
    <svg className="brand-mark" viewBox="0 0 36 36" aria-hidden="true" focusable="false">
      <rect width="36" height="36" rx="10" fill="#204738" />
      <path d="M8 23h20M12.5 23a5.5 5.5 0 0 1 11 0M18 12v2.5M10 16l1.8 1.7M26 16l-1.8 1.7M11 27h14"
        fill="none" stroke="#f6e0aa" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
    <span>Life Planner</span>
  </div>;
}

const iconPaths = {
  event: 'M4 7h16v13H4zM4 11h16M8 4v6M16 4v6M8 15h3',
  task: 'M9 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 3h6v4H9zM8 14l3 3 5-6',
  expense: 'M4 8V6a2 2 0 0 1 2-2h12v4M4 8h15a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8Zm17 4h-5a2 2 0 0 0 0 4h5',
  reminder: 'M9 20a3 3 0 0 0 6 0M5 17c2-2 2-4.5 2-7a5 5 0 0 1 10 0c0 2.5 0 5 2 7H5zM12 5V3',
};

export function PlannerIcon({ name, className }: { name: keyof typeof iconPaths; className?: string }) {
  return <svg className={className} width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d={iconPaths[name]} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

const trees = [
  [20, 280, 0.9], [45, 299, 1.2], [74, 293, 0.7], [99, 309, 1.1],
  [115, 313, 0.55], [483, 320, 0.75], [514, 309, 1.1],
  [541, 320, 1.45], [560, 302, 0.68], [583, 290, 1.1], [596, 307, 0.84],
];

export function PlannerLandscape({ className }: { className: string }) {
  const sky = useId();
  return <svg className={className} viewBox="0 0 600 320" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={sky} x2="0" y2="1">
        <stop stopColor="#f6f2db" />
        <stop offset="1" stopColor="#e7e8cb" />
      </linearGradient>
    </defs>
    <path fill={`url(#${sky})`} d="M0 0h600v320H0z" />
    <circle cx="430" cy="104" r="76" fill="#fbe7b6" opacity=".67" />
    <circle cx="430" cy="104" r="61" fill="#edbf68" />
    <g fill="none" stroke="#fff8e4" strokeLinecap="round" opacity=".75">
      <path d="M49 86h80m-52 9h91m-20 11h31m155 27h44m85-72h92m-66 9h54m-32 75h43" />
      <path d="M25 159h70m-12 8h72m359 10h55" />
    </g>
    <g fill="none" stroke="#62765a" strokeWidth="1.5" strokeLinecap="round">
      <path d="M208 100q7-5 13 1 6-6 13-3m-49 19q5-3 10 1 4-5 9-3m49-41q5-3 9 1 4-4 9-3" />
    </g>
    <path fill="#b9c4a5" d="M0 194c82-38 120-67 186-55 78 14 119 68 177 55 90-20 119-63 180-63 24 0 44 7 57 17v172H0z" />
    <path fill="#a1ae8b" d="M0 199c56-23 123 11 181 20 68 11 112-32 162-59 44-24 84-22 129 9 46 33 77 40 128 31v120H0z" />
    <path fill="#829c78" d="M0 201c60-49 117-45 181 0 49 35 106 66 175 51 94-20 168-69 244-74v142H0z" />
    <path fill="none" stroke="#c3c9a6" strokeWidth="2" opacity=".64" d="M0 213c77-34 115-27 173 11s111 51 171 45c72-8 141-53 256-65" />
    <path fill="#638469" d="M0 222c64-12 125 21 186 45 66 26 122 30 194 8 90-28 148-66 220-63v108H0z" />
    <path fill="#4b735d" d="M0 243c56 0 111 23 160 45 70 32 149 35 229 21 79-14 138-56 211-53v64H0z" />
    <path fill="#34614f" d="M0 254c86-3 159 59 229 66H0zm600-15c-77 2-141 67-224 81h224z" />
    <g fill="#294f42">
      {trees.map(([x, y, scale]) => <path key={x} transform={`translate(${x} ${y}) scale(${scale})`}
        d="M0-60-8-43h4l-10 15h6l-9 14h15V1h4v-15h15L8-28h6L4-43h4Z" />)}
    </g>
  </svg>;
}
