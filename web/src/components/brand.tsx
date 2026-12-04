/** Marca de Juntay: su nombre en seis bloques de colores, cada uno a su altura (el mismo logo de logo/). */
export function Brand({ subtitle }: { subtitle?: string }) {
  return (
    <div className="brand">
      <svg className="brand-word" viewBox="0 0 1770 296" role="img" aria-label="Juntay">
        <svg x="0" y="65.1" width="290" height="230.9" viewBox="0 65.1 290 230.9">
          <rect x="0" y="65.1" width="290" height="230.9" fill="#1d3fbf" />
          <path fill="#12205a" d="M142.2 284.3Q125 284.3 112.2 278.5Q99.5 272.6 91.2 263.5Q83 254.3 79 244.5Q75 234.7 75 226.7L118.3 213.4Q121.2 226.4 127.3 232.8Q133.5 239.2 142.7 239.2Q149.6 239.2 154.8 236.3Q160 233.3 162.9 227.4Q165.8 221.4 165.8 212.4V94.2H215V224.6Q215 237.6 210 248.6Q205.1 259.6 195.7 267.6Q186.3 275.6 172.7 279.9Q159.2 284.3 142.2 284.3Z" />
        </svg>
        <svg x="296" y="0" width="290" height="296" viewBox="296 0 290 296">
          <rect x="296" y="0" width="290" height="296" fill="#ffffff" />
          <path fill="#12205a" d="M445.8 283.3Q421.1 283.3 403.3 274.2Q385.5 265.2 376.1 248.3Q366.7 231.5 366.7 208.1V94.2H415.8V208.1Q415.8 217.4 419.5 224Q423.2 230.7 430 234.1Q436.8 237.6 446.3 237.6Q455.9 237.6 462.8 234.1Q469.7 230.7 473.3 224Q476.8 217.4 476.8 208.1V94.2H526V208.1Q526 231.5 516.4 248.3Q506.8 265.2 488.9 274.2Q471 283.3 445.8 283.3Z" />
        </svg>
        <svg x="592" y="106.6" width="290" height="189.4" viewBox="592 106.6 290 189.4">
          <rect x="592" y="106.6" width="290" height="189.4" fill="#f2b21b" />
          <path fill="#12205a" d="M655.6 280.1V94.2H707.4L779.9 196.4V94.2H829V280.1H779.9L704.7 174.1V280.1Z" />
        </svg>
        <svg x="888" y="29.6" width="290" height="266.4" viewBox="888 29.6 290 266.4">
          <rect x="888" y="29.6" width="290" height="266.4" fill="#d33a2c" />
          <path fill="#12205a" d="M1013.9 280.1V139.4H961.3V94.2H1115.3V139.4H1063V280.1Z" />
        </svg>
        <svg x="1184" y="88.8" width="290" height="207.2" viewBox="1184 88.8 290 207.2">
          <rect x="1184" y="88.8" width="290" height="207.2" fill="#b9c7f2" />
          <path fill="#12205a" d="M1236.7 280.1 1307.9 94.2H1360.7L1431.9 280.1H1379.8L1369 250.3H1299.7L1288.8 280.1ZM1315.6 207.1H1353L1334.4 155.6Z" />
        </svg>
        <svg x="1480" y="47.4" width="290" height="248.6" viewBox="1480 47.4 290 248.6">
          <rect x="1480" y="47.4" width="290" height="248.6" fill="#15803d" />
          <path fill="#12205a" d="M1605.9 280.1V201.2L1540.6 94.2H1596.3L1630.3 152.4L1664.3 94.2H1720L1655 201V280.1Z" />
        </svg>
      </svg>
      {subtitle ? <span className="brand-sub">{subtitle}</span> : null}
    </div>
  )
}
