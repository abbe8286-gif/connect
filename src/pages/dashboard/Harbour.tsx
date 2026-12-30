const buildings = [
  [95, 146, 27, '#689888'], [122, 135, 35, '#db9570'], [157, 149, 28, '#87ab91'],
  [185, 129, 38, '#e7b470'], [223, 139, 34, '#bd755a'], [257, 119, 35, '#eeb889'],
  [292, 132, 30, '#7ca794'], [322, 109, 42, '#de906a'],
] as const

const skyline = buildings.map(([x, y, width, fill], index) => {
  const windows = []
  for (let col = 5; col < width - 3; col += 8) {
    for (let row = y + 6; row < 178; row += 10) {
      windows.push(
        <rect key={`${col}-${row}`} x={x + col} y={row} width="3.2" height="5" fill={(col + row + index) % 3 ? '#214f4d' : '#ffdf9e'} />,
      )
    }
  }
  return (
    <g key={x}>
      <rect x={x} y={y} width={width} height={184 - y} fill={fill} />
      <path d={`M${x - 2} ${y}h${width + 4}l-7 -12h-${width - 10}z`} fill="#193e3d" />
      {windows}
    </g>
  )
})

/** The waterfront sits behind the plan without downloading any external artwork. */
export function Harbour() {
  return (
    <svg viewBox="0 0 360 250" preserveAspectRatio="xMaxYMax meet" aria-hidden
      className="pointer-events-none absolute right-0 bottom-0 -z-10 h-full w-[59%] max-w-[390px] lg:w-[64%]">
      <circle cx="244" cy="98" r="63" fill="#f6c887" />
      <g stroke="#f6d79f" fill="none" strokeLinecap="round" strokeWidth="1.5">
        <path d="M138 48h8m-4-4v8m178-25h7m-3-4v8M94 87h6m-3-3v6M283 17h5m-2-3v6" />
        <path d="M156 83q8-3 13 3 5-8 12-8M284 60q5-2 10 2 3-6 10-6" />
      </g>
      <path d="M80 129Q142 116 178 124L208 106l30 7 74-26 48 9v78H80z" fill="#448578" />
      <path d="M151 157v-42h10v-10h11v8h12V91h10v30h25v-19h20v15h25V97h20v17h28v-8h48v68H151" fill="#2c675f" />
      <path d="M196 163V96l9-10 8 10v67zm9-80V42" fill="#b96651" stroke="#183f3c" strokeWidth="2" />
      <path d="M194 97l11-55 10 55zm61 23 8-48 9 48z" fill="#183f3c" />
      <circle cx="205" cy="105" r="3" fill="#f6d69c" />
      {skyline}
      <path d="M55 184h305v66H27l42-20z" fill="#2c736a" />
      <path d="M76 177h284v8H68z" fill="#163e3e" />
      <g fill="none" strokeLinecap="round" strokeWidth="2">
        <path stroke="#92ba9d" d="M146 191h30m-49 13h14m11 23h41m-89 8h35m134-38h43m8 17h23m-99 21h30m-205 9h20m146-41h20" />
        <path stroke="#f5c986" d="M201 190h47m-37 6h43m-54 6h24m-14 7h33m-17 6h27m-46 5h28m-18 7h21m-12 8h5m-22 7h25" />
      </g>
      <path d="M95 218h77l-13 9h-53z" fill="#103f3e" />
      <path d="M136 151v63h-30zm5 14v49h22z" fill="#f3e6c7" />
      <path d="M0 250q77-28 99-16l19 16M360 250v-99l-15 18-4-32-11 34-12-21-4 32-13-7-3 15-17 7 27 6-7 14-53 33" fill="#0d3937" />
      <path d="M297 250q4-44 32-60m-18 31 23-4m-16-14-3-17m25 57q0-29 17-36m-21 22-7-9" stroke="#659588" strokeWidth="2.5" fill="none" />
    </svg>
  )
}
