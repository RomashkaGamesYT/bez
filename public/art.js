function icon(name, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>`;
}
const logo = `<img width="38" height="34" src="logo.svg" alt="">безподписи<span>.</span>`;
const avatar = `<svg viewBox="0 0 48 48" width="42" height="42" aria-hidden="true"><circle cx="24" cy="24" r="24" fill="#dfe6f0"/><path d="M9 42Q13 33 20 32L28 31Q38 34 40 42Q25 54 9 42" fill="#364361"/><g transform="rotate(-8 24 24)"><path d="M12 22Q12 7 25 9Q37 10 36 26Q35 36 26 36Q15 36 12 22" fill="#fff"/><path d="M13 27Q6 23 10 17Q6 9 15 10Q16 3 23 7Q29 2 33 8Q40 6 39 15Q44 21 36 22L33 16Q29 22 23 17Q19 22 16 20L15 26Z" fill="#252427"/><path d="M22 24v2M31 24v2M24 30q2 2 4 0" stroke-width="2.2" stroke-linecap="round" stroke="#252427" fill="none"/></g></svg>`;
const stamps = [
  [
    "Сердце",
    "#fcd9d4",
    "#ec4739",
    '<path d="M25 38C-5 18 17 7 25 19C34 6 54 20 25 38"/><path d="m13 12-2-3m14 4V8m11 5 3-4M12 33l-4 3m29-3 5 3" stroke="currentColor" stroke-width="1.6"/>',
  ],
  [
    "Горы",
    "#d9e8fa",
    "#3262aa",
    '<circle cx="34" cy="15" r="6"/><path d="M5 37 20 14l8 11 5-5 12 17v8H5Z"/><path d="m14 27 6-10 5 9-5-4zM7 39q15-5 36 0M10 42q12-3 30 0" fill="white" stroke="white"/>',
  ],
  [
    "Ромашка",
    "#faecc4",
    "#e69b21",
    '<path d="M27 24Q21 33 28 44M24 38Q10 38 11 30Q19 29 24 38M25 34Q28 24 39 26Q37 34 25 34" fill="#527758" stroke="#527758" stroke-width="2"/>' +
      Array.from(
        { length: 9 },
        (_, i) =>
          '<ellipse cx="24" cy="11" rx="3.8" ry="8" fill="#fff" transform="rotate(' +
          40 * i +
          ' 24 20)"/>',
      ).join("") +
      '<circle cx="24" cy="20" r="6"/>',
  ],
  [
    "Ночь",
    "#dcdaf8",
    "#5b58a2",
    '<path d="M30 9A15 15 0 1 0 40 31A15 15 0 0 1 30 9M35 12l1 5 5 1-5 1-1 5-1-5-5-1 5-1ZM10 8l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z"/><circle cx="17" cy="25" r="2" fill="white"/>',
  ],
  [
    "Лес",
    "#d5e9da",
    "#337761",
    '<circle cx="32" cy="16" r="8" fill="#fff"/><path d="M5 34Q13 27 26 32T45 29V45H5Z"/>' +
      [10, 20, 34, 40]
        .map(
          (x, i) =>
            `<path transform="translate(${x} ${[17, 7, 22, 15][i]})" d="M0 0-6 12H-3L-8 21H8L3 12H6Z"/>`,
        )
        .join(""),
  ],
  [
    "Закат",
    "#ffdfbd",
    "#e26a39",
    '<circle cx="25" cy="25" r="12"/><path d="M5 29H45V45H5Z" fill="#ffdfbd"/><path d="M6 31H44M10 35H40M15 39H35M20 43H30M12 14l-3-3M25 10V6M38 14l3-3M10 23H5M40 23H45" stroke="currentColor" stroke-width="2"/>',
  ],
];
function stamp(n = 0) {
  const [name, bg, fg, drawing] = stamps[n];
  return `<svg class="stamp" aria-label="${name}" viewBox="0 0 50 56" color="${fg}"><rect x="2" y="2" width="46" height="52" fill="${bg}" stroke="${bg}" stroke-width="4" stroke-dasharray="3 3.125"/><svg x="5" y="5" width="40" height="40" viewBox="5 5 40 40" fill="currentColor">${drawing}</svg><path d="M6 47h23m-23 3h15" stroke="currentColor" stroke-width="1"/><text x="44" y="51" font-size="7" font-weight="800" text-anchor="end" fill="currentColor">0${n + 1}</text></svg>`;
}
