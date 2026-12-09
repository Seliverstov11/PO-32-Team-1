import type { SaleSummary } from '../types'

interface Props {
  sale: Pick<SaleSummary, 'status' | 'sync' | 'cancelQueued' | 'offline'>
}

export function SaleStatusChip({ sale }: Props) {
  if (sale.status === 'cancelled') {
    return <span className="chip danger sm">{sale.cancelQueued ? 'Возврат · в очереди' : 'Возврат'}</span>
  }
  if (sale.sync === 'queued') return <span className="chip warn sm">В очереди (офлайн)</span>
  return (
    <span className="chip ok sm" title={sale.offline ? 'Пробит офлайн и отправлен позже' : undefined}>
      Синхронизирован
    </span>
  )
}
