// All artwork is inline, static markup. No user text or image enters the SVG.
export function studioBuddy(id) {
  return `<svg class="mcArt" viewBox="0 0 150 146" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="${id}Shell" x2=".32" y2="1">
        <stop stop-color="#edff9c"/><stop offset=".55" stop-color="#a8eb63"/><stop offset="1" stop-color="#5cc677"/>
      </linearGradient>
      <linearGradient id="${id}Glass" x2=".2" y2="1">
        <stop stop-color="#254b3e"/><stop offset="1" stop-color="#101d22"/>
      </linearGradient>
    </defs>
    <ellipse cx="75" cy="136" rx="43" ry="6" opacity=".24"/>
    <g stroke="#101f24" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round" class="mcBody">
      <path d="M44 111l-3 12m63-12 4 12" stroke-width="8"/>
      <path d="M54 133H32c-5-14 18-19 22-8Zm42 0h22c5-14-18-19-22-8Z" fill="#8ac977"/>
      <g class="mcArm">
        <path d="M37 100Q13 111 13 88" fill="none" stroke-width="7"/>
        <rect x="5" y="82" width="17" height="18" rx="8" fill="#cbff80"/>
      </g>
      <path d="M112 102q18-1 17 10" fill="none" stroke-width="7"/>
      <circle cx="130" cy="113" r="8" fill="#cbff80"/>
      <path d="M24 65C24-3 126-3 126 65" stroke-width="13" fill="none"/>
      <path d="M24 65C24-3 126-3 126 65" stroke="#647577" stroke-width="5" fill="none"/>
      <path d="M29 64Q30 32 59 32h33q29 0 30 32l-1 34q-1 19-20 20H49q-20 0-21-20Z" fill="url(#${id}Shell)"/>
      <path d="M41 45q7-9 19-9h27" fill="none" stroke="#f5ffd2" stroke-width="3"/>
      <rect x="36" y="45" width="78" height="44" rx="17" fill="url(#${id}Glass)"/>
      <path d="M43 58q3-8 14-8h19" stroke="#456c5d" stroke-width="2" fill="none"/>
      <g class="mcEyes" fill="#d9ffa3" stroke="none">
        <rect x="53" y="57" width="9" height="16" rx="4.5"/>
        <rect x="88" y="57" width="9" height="16" rx="4.5"/>
      </g>
      <g fill="none" stroke="#d9ffa3" stroke-width="3">
        <path class="mcSmile" d="M68 74q7 9 14 0"/>
        <path class="mcUnsure" d="M69 78q5-7 12-2"/>
      </g>
      <path d="M48 76h5m44 0h5" stroke="#ffa884"/>
      <g fill="#435758">
        <rect x="16" y="54" width="17" height="33" rx="8"/>
        <rect x="117" y="54" width="17" height="33" rx="8"/>
      </g>
      <path d="M22 65v10m106-10v10" stroke="#e5ff99"/>
      <rect x="39" y="96" width="56" height="15" rx="3" fill="#fbffe6" stroke-width="2.6"/>
      <path d="M47 97v13m8-13v13m8-13v13m8-13v13m8-13v13m8-13v13" stroke-width="1.3"/>
      <path d="M47 97v7m8-7v7m16-7v7m8-7v7m8-7v7"/>
      <circle cx="106" cy="103" r="6" fill="#38494c"/>
      <path d="M106 103l2-3" stroke="#ffe689" stroke-width="2"/>
      <g class="mcNote">
        <path d="M128 22v-9l12-3v10" fill="none" stroke-width="6"/>
        <path d="M128 22v-9l12-3v10" fill="none" stroke="#e5ff99" stroke-width="3"/>
        <g fill="#e5ff99" stroke-width="2"><ellipse cx="125" cy="24" rx="5" ry="4"/><ellipse cx="137" cy="22" rx="5" ry="4"/></g>
      </g>
    </g>
  </svg>`
}
