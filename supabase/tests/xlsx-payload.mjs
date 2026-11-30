import { syntheticWorkbook } from '../../tests/xlsx-fixture.js'
import { analyzeWorkbook } from '../../src/services/xlsx/analyze.js'
import { prepareReviewedWorkbook } from '../../src/services/xlsx/review.js'
import { prepareImport } from '../../src/services/financeBackup.js'

const a='c0000000-0000-4000-8000-000000000001', b='c0000000-0000-4000-8000-000000000002'
const analysis=analyzeWorkbook(syntheticWorkbook())
const review=prepareReviewedWorkbook(analysis,{'controle-contas:contas-2015:A4':{rateio:'confirm',participantId:b}},
  {scope:'personal',responsibleId:a,includeIssues:false},[a,b])
const plan=prepareImport(review.data,{rules:[],entries:[],issueRows:[],investmentRows:[]},review.mapping,[a,b])
process.stdout.write(JSON.stringify(plan.batch))
