// Small, self-contained vector poses shared by the call and the entry button.
export type Pose = 'hello' | 'listen' | 'think' | 'talk' | 'ready' | 'quiet' | 'retry';
export function pip(pose: Pose, frame: number) {
  const ink = '#202a35',
    shoe = '#ff7445',
    face = '#fffef5';
  const wave = Math.sin((frame * Math.PI) / 8);
  const talking = pose === 'talk',
    listen = pose === 'listen',
    thinking = pose === 'think';
  const blink = frame % 48 === 31;
  const tilt = listen ? -12 + 2 * wave : thinking ? 9 : talking ? 3 * wave : 8;
  const eyes = [-1, 1]
    .map((side) => {
      const x = 110 + side * 16 + (thinking ? 6 : listen ? -4 : 0),
        y = 96 + (thinking ? -9 : 0);
      return blink || pose === 'ready'
        ? `<path d="M${x - 6} ${y}q6 -9 12 0"/>`
        : `<ellipse cx="${x}" cy="${y}" rx="5" ry="${listen ? 11 : 9}" fill="${ink}" stroke="none"/><circle cx="${x + 1}" cy="${y - 4}" r="1.7" fill="white" stroke="none"/>`;
    })
    .join('');
  const lift = 3 * wave;
  const open = [3, 7, 10, 6, 2, 4, 7, 2][frame % 8];
  const arm = pose === 'hello' || pose === 'ready' || listen;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="210" viewBox="0 0 220 210">
  <ellipse cx="111" cy="188" rx="${60 + lift}" ry="6" fill="#dfe7eb"/>
  <g fill="none" stroke="${ink}" stroke-linecap="round" stroke-linejoin="round" stroke-width="4.5">
  <path d="M93 ${140 + lift}Q96 163 83 174M127 ${140 + lift}Q123 163 137 174" stroke-width="7"/>
  <path fill="${shoe}" d="M91 181H58Q52 166 74 166L80 163Q94 164 91 181ZM129 181H162Q168 166 146 166L140 163Q126 164 129 181Z"/>
  <path d="M59 178H90M130 178H161M70 167l4 4M150 167l-4 4" stroke="${face}" stroke-width="3"/>
  <g transform="translate(0 ${lift})">
  <path d="M82 103Q31 111 39 138M138 103Q184 105 184 ${arm ? 80 : 134}" stroke-width="6"/>
  <circle cx="40" cy="139" r="9" fill="${face}"/>
  <g transform="rotate(${arm ? wave * 19 : 0} 184 89)">
  <path fill="${face}" d="${arm ? 'M174 82Q164 62 175 69L179 72V59Q182 52 186 59L187 67Q195 54 197 64L194 79Q187 93 174 82Z' : 'M175 132a10 10 0 1 1 19 0q-8 17-19 0Z'}"/>
  </g>
  <g transform="rotate(${tilt} 110 96)">
  <path fill="#afd7ef" d="M69 149V61Q69 52 78 47L96 36L91 31V19Q91 12 98 12H122Q129 12 129 19V31L124 36L142 47Q151 52 151 61V149Q151 157 143 157L137 155L131 157L125 155L119 157L113 155L107 157L101 155L95 157L89 155L83 157L77 155Q69 157 69 149Z"/>
  <path d="M98 20v8M104 20v8M110 20v8M116 20v8M122 20v8M77 145v6M84 145v6M91 145v6M98 145v6M105 145v6M112 145v6M119 145v6M126 145v6M133 145v6M140 145v6" stroke-width="2.5"/>
  <path fill="${face}" stroke="none" d="M71 60H149V116L71 143Z"/>
  <path fill="#ff6b2c" stroke="none" d="M71 141L149 106V133L71 144Z"/>
  <path d="M70 60l5-2 5 2 5-2 5 2 5-2 5 2 5-2 5 2 5-2 5 2 5-2 5 2 5-2 5 2 5-2 5 2" stroke-width="3.5"/>
  <path d="M78 69v45" stroke="white" stroke-width="5"/>
  <g transform="translate(0 -12)">
  ${eyes}
  ${listen ? '<path d="M82 79q6-7 15-4"/>' : ''}
  ${
    talking
      ? `<ellipse cx="110" cy="116" rx="${6 + open / 2}" ry="${open}" fill="${ink}"/>`
      : `<path d="${thinking ? 'M108 114q5-4 10-1' : pose === 'quiet' ? 'M102 115h16' : pose === 'retry' ? 'M103 119q7-7 14 0' : 'M100 113q10 12 20 0'}"/>`
  }
  </g>
  </g>
  ${thinking ? [0, 1, 2].map((i) => `<circle cx="${165 + 14 * i}" cy="${29 - 4 * Math.sin(frame * 0.5 - i)}" r="4" fill="${ink}" stroke="none"/>`).join('') : ''}
  ${listen ? '<path d="M26 60l10 6M38 45l6 10M22 78h11" stroke="#e86437"/>' : ''}
  ${pose === 'ready' ? '<path d="M27 59l8 9 16-23" stroke="#318563" stroke-width="6"/>' : ''}
  </g></g></svg>`;
}
