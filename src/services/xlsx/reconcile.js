export function reconcile(block, edits={}) {
  const metrics={records:block.records.length,income:0,expenses:0,transfers:0,contributions:0,outflows:0,balance:0,
    sourceIncome:block.sourceIncome,sourceExpense:block.sourceExpense,sourceBalance:block.sourceBalance,ambiguous:0,duplicates:0,uninterpreted:0}
  for(const row of block.records){
    const edit=edits[row.id]
    const type=edit?.type||row.type, amount=row.amount
    if(amount!=null){
      if(type==='Receita')metrics.income+=amount
      else if(type==='Transferência'){
        metrics.transfers+=amount
        if(row.movementRole==='Possível aporte ou reserva')metrics.contributions+=amount
      }
      else metrics.expenses+=amount
    }
    metrics.ambiguous+=Number(!!row.flags.length||!row.category)
    metrics.duplicates+=Number(!!row.duplicate)
    metrics.uninterpreted+=row.flags.filter(flag=>flag.startsWith('Fórmula não interpretada')).length
  }
  metrics.uninterpreted+=block.flags.filter(flag=>flag.startsWith('Fórmula não interpretada')).length
  metrics.outflows=metrics.expenses+metrics.transfers
  metrics.balance=metrics.income-metrics.outflows
  for(const [key,value,source] of [['incomeDifference','income','sourceIncome'],['expenseDifference','outflows','sourceExpense'],['balanceDifference','balance','sourceBalance']]){
    metrics[key]=metrics[source]==null?null:metrics[value]-metrics[source]
  }
  return metrics
}
