import { utils, write } from 'xlsx'

const header=['Empresa ou Pessoa','Valor Unit.','Total Parcelas','Parcelas Pagas','Valor Total','Vencimento','Status','OBS']

export function syntheticWorkbook(duplicate=false) {
  const workbook=utils.book_new()
  const annual=utils.aoa_to_sheet([
    ['Salário',3000,null,'Outras Receitas',600,null,'Total',3600],
    ['Agosto de 2015'],
    header,
    ['Energia',50,null,null,100,'10/08/2015','Pago','Observação sintética'],
    ['Financiamento de teste',80,3,1,210,null,'Não pago'],
    ['Aporte',20,null,null,null,null,''],
    ['Total',150,null,null,null,null,'Saldo',3450],
    ...(duplicate?[
      ['Salário',3000,null,'Outras Receitas',600,null,'Total',3600],
      ['08/2015'],
      header,
      ['Energia',50,null,null,100,'10/08/2015','Pago'],
      ['Total',50,null,null,null,null,'Saldo',3550]
    ]:[])
  ])
  annual.B1.f='SUM(1000,2000)'
  annual.E1.f='100+500'
  annual.H1.f='SUM(B1,E1)'
  annual.B4.f='100/2'
  annual.B7.f='SUM(B4:B6)'
  annual.H7.f='H1-B7'
  utils.book_append_sheet(workbook,annual,'Contas 2015')
  utils.book_append_sheet(workbook,utils.aoa_to_sheet([['Viagem',400],['Total',400]]),'Planejamento Viagem')
  return write(workbook,{type:'buffer',bookType:'xlsx'})
}
