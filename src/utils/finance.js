const types = ["Despesa", "Receita", "Transferência"];
const statuses = ["Pendente", "Pago", "Recebido", "Sem registro"];
const uncategorized = "Sem categoria";
const categories = ["Moradia", "Serviços da casa", "Transporte", "Saúde", "Esporte", "Cartão", "Alimentação", "Mercado", "Lazer", "Educação", "Renda", "Reservas e transferências", "Outros", uncategorized];
const money = new Intl.NumberFormat("pt-BR", { style:"currency", currency:"BRL" });
const percent = new Intl.NumberFormat("pt-BR", { style:"percent", maximumFractionDigits:1 });
const shortMonth = new Intl.DateTimeFormat("pt-BR", { month:"short", timeZone:"UTC" });
const longMonth = new Intl.DateTimeFormat("pt-BR", { month:"long", year:"numeric", timeZone:"UTC" });
const brl = cents => money.format(cents / 100);
const monthDate = month => new Date(month + "-01T00:00:00Z");
const monthLabel = month => longMonth.format(monthDate(month));
const dateLabel = date => date ? date.split("-").reverse().join("/") : "—";
const normalize = value => String(value).trim().normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const monthValid = value => typeof value === "string" && /^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/.test(value);
const dayValid = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
const newId = () => globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);
const today = () => new Intl.DateTimeFormat("sv-SE", {timeZone:"America/Sao_Paulo",dateStyle:"short"}).format();
const dateFor = (month, day) => {
  if (!day) return "";
  const next = monthDate(shiftMonth(month,1));
  next.setUTCDate(0);
  return month + "-" + String(Math.min(day,next.getUTCDate())).padStart(2,"0");
};
function shiftMonth(month, step) {
  const date = monthDate(month);
  date.setUTCMonth(date.getUTCMonth()+step);
  return date.toISOString().slice(0,7);
}
const splitModes = {none:"Sem divisão", half:"Meio a meio", fixed:"Valor fixo da outra pessoa", full:"Outra pessoa paga tudo", custom:"Definir a cada fatura"};
function spouseShare(row) {
  if (row.type!=="Despesa" || row.amount<=0) return 0;
  switch(row.split?.mode) {
    case "half": return Math.floor(row.amount/2);
    case "fixed": return Math.min(row.amount,row.split.cents);
    case "full": return row.amount;
    default: return 0;
  }
}
const personalAmount = row => row.amount-spouseShare(row);
function accountedAmount(row,userId,context) {
  if(row.scope!=='shared'||!userId)return personalAmount(row);
  if(context==='shared')return row.amount;
  if(row.responsibleId===userId)return personalAmount(row);
  if(row.splitParticipantId===userId)return spouseShare(row);
  return 0;
}
const canPost = rule => rule.amount>0 && rule.split?.mode!=="custom";
const validSplit = (row,rule) => row.split==null || (row.type==="Despesa" && row.amount>=0
  && ["half","fixed","full",...(rule?["custom"]:[])].includes(row.split.mode)
  && (row.split.mode!=="fixed" || (Number.isSafeInteger(row.split.cents) && row.split.cents>=0 && row.split.cents<=row.amount)));
function summarize(entries, amount=personalAmount) {
  const sums = {Receita:0,Despesa:0,Transferência:0};
  for (const entry of entries) if (!entry.review) sums[entry.type] += amount(entry);
  return {income:sums.Receita, expense:sums.Despesa, transfer:sums.Transferência, result:sums.Receita-sums.Despesa-sums.Transferência};
}
const horizons = [21,63,126,252];
const reserveDetails = [
  {key:"emergency",name:"Reserva de emergência",icon:"🛟"},
  {key:"house",name:"Reserva da casa",icon:"🏡"}
];
const investmentValid = item => item && Number.isFinite(item.cdi) && item.cdi>=0 && item.cdi<=100
  && ["emergency","house"].every(key=>Number.isSafeInteger(item[key]) && item[key]>=0);
function validBackup(data) {
  const identifiers = records => new Set(records.map(row=>row.id)).size === records.length;
  const common = row => row && typeof row.id === "string" && typeof row.name === "string" && row.name.trim() && types.includes(row.type) && categories.includes(row.category) && Number.isSafeInteger(row.amount);
  return data?.version === 1 && (data.investments==null || investmentValid(data.investments)) && Array.isArray(data.entries) && Array.isArray(data.rules)
    && data.entries.every(row=>common(row) && validSplit(row,false) && monthValid(row.month) && (!row.due || dayValid(row.due)) && (!row.paidOn || dayValid(row.paidOn)) && statuses.includes(row.status) && typeof row.review === "boolean")
    && data.rules.every(row=>common(row) && validSplit(row,true) && row.amount >= 0 && monthValid(row.start) && (!row.end || (monthValid(row.end) && row.end >= row.start)) && (row.day == null || (Number.isInteger(row.day) && row.day >= 1 && row.day <= 31)) && typeof row.active === "boolean")
    && identifiers(data.entries) && identifiers(data.rules);
}
function scheduled(target, entries, rules) {
  const current = entries.filter(row=>!row.review && row.month===target);
  return rules.filter(rule=>rule.active && rule.start<=target && (!rule.end || rule.end>=target)
    && !current.some(row=>row.ruleId===rule.id || (row.type===rule.type && normalize(row.name)===normalize(rule.name))));
}
function projectInvestments(settings, days) {
  const {cdi,emergency,house}=settings;
  const rate=Math.expm1(Math.log1p(cdi/100)/252);
  const cap=1000000;
  let total=emergency+house;
  const startingTotal=total;
  for(let day=0;day<days;day++) {
    const eligible=Math.min(total,cap);
    total+=rate*(eligible*1.2+total-eligible);
  }
  const growth=total-startingTotal;
  const totalGain=Math.round(growth);
  const emergencyGain=startingTotal?Math.round(growth*emergency/startingTotal):0;
  return {total:totalGain,emergency:emergencyGain,house:totalGain-emergencyGain};
}
function parseAmount(value) {
  const text=String(value).trim().replace(/\s/g,"");
  if (!/^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(text) && !/^-?\d+\.\d{1,2}$/.test(text)) return NaN;
  const decimal=text.includes(",")||/\.\d{3}$/.test(text) ? text.replace(/\./g,"").replace(",",".") : text;
  return Math.round(Number(decimal)*100);
}

function projectWallet(reserves,days){
  const balances=reserves.map(row=>row.amount);
  const rates=reserves.map(row=>Math.expm1(Math.log1p(row.cdi/100)/252));
  for(let day=0;day<days;day++){
    const balance=balances.reduce((sum,value)=>sum+value,0);
    const factor=1+(balance?0.2*Math.min(1,1000000/balance):0);
    for(let i=0;i<balances.length;i++)balances[i]+=balances[i]*rates[i]*factor;
  }
  const gains=Object.fromEntries(reserves.map((row,i)=>[row.code,Math.round(balances[i]-row.amount)]));
  return {gains,total:Object.values(gains).reduce((sum,value)=>sum+value,0)};
}
export { types, statuses, categories, uncategorized, brl, percent, shortMonth, monthDate, monthLabel, dateLabel, normalize, monthValid, dayValid, newId, today, dateFor, shiftMonth, splitModes, spouseShare, personalAmount, accountedAmount, canPost, validSplit, summarize, horizons, reserveDetails, investmentValid, validBackup, scheduled, projectInvestments, projectWallet, parseAmount };
