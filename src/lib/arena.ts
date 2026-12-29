/** Original illustration: a concert seen from the crowd, drawn as layered SVG. */
function random(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}
const LIGHTS = ['#ff5aa5', '#ff5aa5', '#ffc4de', '#ffffff', '#b9c8ff'];

/** One tiny performer, seen from far away. */
const dancer = (x: number, y: number, k: number, arm: number) =>
  `<g transform="translate(${x} ${y}) scale(${k})" fill="#070b33" stroke="#070b33" stroke-linecap="round" stroke-linejoin="round"><circle cy="-52" r="5.6" stroke="none"/><path d="M-6-44Q0-47 6-44L4.5-28 8-18H-8L-4.5-28Z" stroke-width="2"/><path d="M-4-18-7 0M4-18 8 0" stroke-width="4.6" fill="none"/><path d="M-6-42-12-32-5-47M6-42 ${arm > 0 ? '14-50 12-64' : '16-36 24-42'}" stroke-width="3.4" fill="none"/></g>`;

const bigStick = (x: number, y: number, k: number, tilt: number, color: string, kind: 'globe' | 'heart') => {
  const head = kind === 'globe'
    ? `<circle cy="-150" r="46" fill="${color}"/><circle cy="-150" r="46" fill="#fff" fill-opacity=".18"/><circle cy="-150" r="30" fill="#fff" fill-opacity=".55"/><path d="M-32-166a36 36 0 0 1 22-20" stroke="#fff" stroke-width="7" stroke-linecap="round" fill="none"/>`
    : `<path d="M0-104C-70-146-48-206 0-176C48-206 70-146 0-104Z" fill="${color}"/><path d="M0-122C-42-150-30-184 0-164C30-184 42-150 0-122Z" fill="#fff" fill-opacity=".5"/>`;
  return `<g transform="translate(${x} ${y}) rotate(${tilt}) scale(${k})"><path d="M-9-104H9L12 40H-12Z" fill="#eef1ff"/><path d="M-9-104H-1L-1 40H-12Z" fill="#fff"/><rect x="-19" y="-112" width="38" height="15" rx="6" fill="#c5cefa"/><rect x="-5" y="-70" width="10" height="18" rx="5" fill="${color}"/>${head}<path d="M-30 44Q-34 10-12 6L16 4Q32 8 30 30L38 260H-46Z" fill="#050828"/></g>`;
};

/** width x height = 1600 x 1000, with the stage centred on `cx`. */
export function arena(cx = 1080): string {
  const r = random(77), horizon = 560;
  let s = `<defs><linearGradient id="a-sky" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#0b1267"/><stop offset=".55" stop-color="#2438e0"/><stop offset="1" stop-color="#0c1468"/></linearGradient><linearGradient id="a-beam" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#dfe6ff" stop-opacity=".62"/><stop offset="1" stop-color="#8ea2ff" stop-opacity="0"/></linearGradient><linearGradient id="a-screen" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ffffff"/><stop offset="1" stop-color="#a9baff"/></linearGradient><linearGradient id="a-floor" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#1726a8"/><stop offset="1" stop-color="#060a38"/></linearGradient></defs><rect width="1600" height="1000" fill="url(#a-sky)"/>`;
  // Seats: far rows of tiny lights curving around the stage
  for (let row = 0; row < 7; row++) for (let i = 0; i < 74; i++) {
    const x = i * 22 + r() * 14, bend = Math.pow(Math.abs(x - cx) / 900, 2) * 130, y = 440 + row * 15 - bend + r() * 6;
    if (Math.abs(x - cx) > 330) s += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(1.5 + r() * 1.3).toFixed(1)}" fill="${LIGHTS[Math.floor(r() * 5)]}" opacity="${(0.35 + r() * 0.5).toFixed(2)}"/>`;
  }
  // Stage: truss, main screen with side screens, deck
  s += `<path d="M${cx - 330} 560V170H${cx + 330}V560" fill="none" stroke="#070b3f" stroke-width="16"/><path d="M${cx - 330} 196H${cx + 330}" stroke="#070b3f" stroke-width="6"/>`;
  for (let x = cx - 318; x < cx + 320; x += 26) s += `<path d="M${x} 178l13 18 13-18" fill="none" stroke="#070b3f" stroke-width="3"/>`;
  s += `<rect x="${cx - 190}" y="226" width="380" height="288" rx="6" fill="url(#a-screen)"/>`;
  s += `<g clip-path="inset(0)"><circle cx="${cx}" cy="376" r="112" fill="#ff5aa5"/><circle cx="${cx}" cy="376" r="78" fill="#ff8cc0"/><circle cx="${cx}" cy="376" r="44" fill="#fff"/></g>`;
  s += `<g transform="translate(${cx - 172} 250) rotate(-3)"><rect width="196" height="44" rx="4" fill="#0b1140"/><text x="98" y="30" text-anchor="middle" font-family="Figtree Variable, sans-serif" font-weight="700" font-size="25" fill="#fff">@youraccount</text></g>`;
  for (const side of [-1, 1]) {
    s += `<rect x="${cx + side * 262 - 50}" y="258" width="100" height="250" rx="6" fill="#4b60ff"/>`;
    for (let i = 0; i < 6; i++) { const h = 40 + r() * 150; s += `<rect x="${cx + side * 262 - 42 + i * 15}" y="${(500 - h).toFixed(0)}" width="9" height="${h.toFixed(0)}" rx="4" fill="#c9d4ff"/>`; }
  }
  for (const [from, to, w] of [[-300, -620, 90], [-210, -330, 70], [-90, -130, 60], [90, 150, 60], [210, 350, 70], [300, 640, 90]] as const)
    s += `<path d="M${cx + from - 5} 200h10L${cx + to + w} 760H${cx + to - w}Z" fill="url(#a-beam)"/><rect x="${cx + from - 13}" y="184" width="26" height="22" rx="5" fill="#070b3f"/><circle cx="${cx + from}" cy="206" r="8" fill="#fff"/>`;
  s += `<path d="M${cx - 380} ${horizon - 22}H${cx + 380}L${cx + 420} ${horizon + 26}H${cx - 420}Z" fill="#0a1052"/><path d="M${cx - 380} ${horizon - 22}H${cx + 380}" stroke="#dfe6ff" stroke-width="4"/><path d="M${cx - 420} ${horizon + 26}H${cx + 420}" stroke="#ff5aa5" stroke-width="5"/>`;
  [-128, -64, 0, 64, 128].forEach((dx, i) => { s += dancer(cx + dx, horizon - 14 + (2 - Math.abs(i - 2)) * 6, 1.42 + (2 - Math.abs(i - 2)) * 0.12, i % 2 ? 1 : -1); });
  // The lightstick sea, larger towards us
  s += `<rect y="${horizon + 26}" width="1600" height="420" fill="url(#a-floor)"/>`;
  for (let row = 0; row < 13; row++) {
    const t = row / 12, y = horizon + 40 + Math.pow(t, 1.5) * 330, k = 0.24 + t * t * 0.95, gap = 17 + t * 62;
    for (let x = -r() * gap; x < 1620; x += gap * (0.7 + r() * 0.6)) {
      const color = LIGHTS[Math.floor(r() * 5)]!, dy = (r() - 0.5) * 26 * k, tilt = ((r() - 0.5) * 34).toFixed(0);
      s += `<g transform="translate(${x.toFixed(0)} ${(y + dy).toFixed(0)}) rotate(${tilt}) scale(${k.toFixed(2)})"><path d="M0-6V34" stroke="#cdd6ff" stroke-width="6" stroke-linecap="round" opacity="${(0.3 + t * 0.5).toFixed(2)}"/><circle cy="-18" r="14" fill="${color}"/><circle cy="-18" r="7" fill="#fff" opacity=".65"/></g>`;
      if (t > 0.3 && r() > 0.45) s += `<path d="M${(x + gap * 0.3 - 26 * k).toFixed(0)} ${(y + 92 * k).toFixed(0)}q${(26 * k).toFixed(0)}-${(62 * k).toFixed(0)} ${(52 * k).toFixed(0)} 0v120h-${(52 * k).toFixed(0)}z" fill="#070b3a" opacity="${(0.55 + t * 0.4).toFixed(2)}"/>`;
    }
  }
  for (let x = -40; x < 1660; x += 118) { const y = 938 + r() * 34; s += `<circle cx="${(x + 40).toFixed(0)}" cy="${y.toFixed(0)}" r="42" fill="#040720"/><rect x="${x - 26}" y="${(y + 32).toFixed(0)}" width="132" height="140" rx="48" fill="#040720"/>`; }
  s += bigStick(700, 890, 0.95, -10, '#ff5aa5', 'globe') + bigStick(1430, 900, 1.08, 12, '#ff5aa5', 'heart') + bigStick(120, 930, 0.9, 8, '#b9c8ff', 'globe');
  return s;
}
