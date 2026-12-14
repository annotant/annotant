import { createRoot } from 'react-dom/client'

function Row({ n }: { n: number }) {
  return (
    <tr className={`row-${n}`}>
      <td>{n}</td>
      <td>
        <b>Item {n}</b>
      </td>
    </tr>
  )
}

function Table() {
  const rows = Array.from({ length: 4000 }, (_, n) => n)
  return (
    <table>
      <tbody>
        {rows.map((n) => (
          <Row key={n} n={n} />
        ))}
      </tbody>
    </table>
  )
}

createRoot(document.getElementById('root')!).render(<Table />)
