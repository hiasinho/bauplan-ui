const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const path = require('node:path')
const Ajv2020 = require('ajv/dist/2020')

// Use the live registry in a separate process, including the shipped recipe.
const ruby = (source, input) => JSON.parse(execFileSync('bundle', [
  'exec', 'ruby', '-Ilib', '-rbauplan_ui', '-rbauplan_ui/schema', '-r./examples/extension', '-r./examples/project_icon', '-e', `
  BauplanUI.register(:plan_caption, kind: :content, required: {caption: :inline_label}) { |n| inline_text(n[:caption]) }
  class ProjectSurvey; end
  BauplanUI.register(:survey_label, kind: :survey, fits: :content,
    optional: {survey: {ruby: ProjectSurvey}}) { |n| span { plain "Survey" } }
  BauplanUI.register(:survey_map, kind: :survey, required: {survey: {ruby: ProjectSurvey}}) { |n| span { plain "Map" } }
  ${source}`
], {cwd: path.resolve(__dirname, '..'), input, encoding: 'utf8'}))
const {schema, scoped, examples} = ruby(`
  examples = BauplanUI.catalog.values.flat_map { |meta| [meta.fetch("example"), *meta.fetch("variants", {}).values] }
  %w[catalog settings extension].each { |name| examples << JSON.parse(File.read("examples/#{name}.json")) }
  puts JSON.generate(schema: BauplanUI.schema, scoped: BauplanUI.schema("release_card"), examples: examples)
`)
const ajv = new Ajv2020({strict: true, allErrors: true})
const validate = ajv.compile(schema)
const recipe = ajv.compile(scoped)
for (const node of examples) {
  assert.ok(validate(node), `${node.ui} ${ajv.errorsText(validate.errors)}`)
}

const button = {ui: 'button', label: 'Save'}
const text = {ui: 'text', text: 'Ready'}
const screen = {ui: 'settings', title: 'Settings', groups: []}
const table = {ui: 'table', label: 'Files', headers: [{label: 'Name'}]}
const card = {ui: 'release_card', title: 'Album', state: 'draft', actions: [button]}
const wrap = child => ['stack', 'grid', 'split', 'cluster'].reduce((node, ui) => ({ui, children: [node]}), child)
assert.ok(recipe({...card, details: [wrap(text)]}))
assert.ok(!recipe(button))
assert.ok(!recipe({...card, details: [wrap(button)]}))
assert.ok(!recipe({...card, actions: []}))

const menu = props => ({ui:'dropdown_menu', trigger:button, items:[{label:'Details', ...props}]})
const survey = {ui:'survey_label'}
const item = {ui:'item', title:'Review', href:'/review'}
const step = {title:'Project',children:[text]}
const workflow = {ui:'form_steps', steps:[step,{...step,title:'Review'}], actions:[{...button,type:'submit'}]}
const valid = [
  workflow, {...workflow,current:2,next_label:'Review',back_label:'Edit'},
  {...item, primary_data:{'turbo-frame':'viewer'}},
  {ui:'item', title:'Inspect', action:'issue#inspect', primary_data:{controller:'details'}},
  {ui:'calendar', label:'Days', disabled_dates:[], disabled_weekdays:[], events:[], presets:[]},
  {ui:'date_picker', label:'Date', disabled_dates:[], disabled_weekdays:[], presets:[]},
  ...['dialog','sheet','drawer'].map(ui => ({ui, title:'Review', open:true, children:[text], dialog_data:{action:'close->editor#cancel'}})),
  {ui:'input',label:'Name',form:'contact'}, {ui:'textarea',label:'Note',form:'contact'},
  {ui:'native_select',label:'Level',options:[],form:'contact'},
  {...text, hidden:true, text:''}, {ui:'stack', hidden:true, children:[text]},
  {...button, icon:'section-mark'}, {ui:'card', children:[wrap(survey)]},
  {...button, href:'/view', data:{action:'draft#flush inspector#open'}, badge:{label:'3'}},
  {...button, popover_target:'details', popover_action:'show'},
  menu({form:'archive'}), menu({href:'/home',current:true}),
  menu({checked:false, action:'map#show', data:{'map-id':'A'}}), menu({dialog:'review'}),
  {ui:'native_select', label:'Floor', options:[{value:'',label:'Any'}], value:''},
  {ui:'dialog',title:'Save',open:true,children:[text]}, {ui:'sheet',title:'Edit',open:false,children:[text]},
  {ui:'form',method:'patch',url:'/review',children:[{...button,type:'submit',formnovalidate:true}]},
  {ui:'conditional',source:'review',checked:false,children:[text]},
  {...button,type:'submit',formaction:'/save'}, {ui:'page',main:[text],aside:[card]},
  wrap(screen), {ui: 'card', children: [wrap(text)]}, {...table, rows: []},
  {...table, rows: [[text], {cells: [text], label: 'Open', href: '/file'}]},
  {ui: 'grid', columns: 2, children: [card]},
  {...button, href: '/save', method: 'post', confirm: 'Save now?'},
  {...button, action: 'editor#save', params: {'item-id': '7'}}
]
const invalid = [
  {...workflow,steps:[step]}, {...workflow,steps:[step,{title:'Check',children:[]}]},
  {...workflow,actions:[text]}, {...workflow,actions:[]}, {...workflow,current:'1'}, {...workflow,current:0},
  {ui:'native_select',label:'Owner',options:[],unavailable_label:'Choose again'},
  {ui:'item', title:'Missing action', primary_data:{}},
  ...['bpu-id', 'state', 'turbo-method', 'turbo-confirm', 'action'].map(key => ({...item, primary_data:{[key]:'bad'}})),
  {...item, frame:'other', primary_data:{'turbo-frame':'viewer'}},
  {...item, method:'post', primary_data:{'turbo-frame':'viewer'}},
  {ui:'calendar', label:'Days', disabled_weekdays:[7]},
  {...text, text:''}, {...text, hidden:true, role:'title', text:''}, {...text, hidden:true, text:' '},
  {...survey, survey:{}}, {ui:'card', children:[], actions:[survey]}, {ui:'survey_map', survey:'id'},
  menu({checked:true, href:'/edit'}), menu({checked:false, dialog:'review'}),
  ...['dialog','sheet','drawer'].map(ui => ({ui, title:'Review', open:true, children:[text], dialog_data:{'bpu-close':'yes'}})),
  {ui:'sheet',title:'Review',open:true,children:[text],dialog_data:{state:'open'}},
  {ui:'input',label:'Name',form:'not an id'},
  {...button, popover_action:'hide'}, {...button, popover_target:'details', type:'submit'},
  {...button, href:'/view', method:'post', data:{action:'inspector#open'}},
  {...button, badge:{label:'3',data:{action:'x#y'}}}, {...button, badge:{label:'3',data:{tone:'bad'}}},
  menu({current:true}), menu({form:'archive', href:'/home'}),
  menu({dialog:'review', data:{action:'map#show'}}), menu({data:{'bpu-dialog':'edit'}}),
  menu({dialog:'review', href:'/edit'}), menu({dialog:'review', action:'map#show'}),
  {ui:'dialog',title:'Save',children:[text]}, {ui:'drawer',title:'Save',children:[text]},
  {...button,formnovalidate:true}, {...button,type:'reset',formnovalidate:false},
  {ui:'form',method:'patch',url:'https://example.com',children:[text]},
  {ui:'conditional',source:'review',children:[text]},
  {...button,formaction:'/save'}, {...button,type:'submit',formaction:'https://example.com'},
  {}, {ui: 'unknown'}, {...text, class: 'big'}, {...text, text: ' \t\n'},
  {ui: 'card', children: [wrap(screen)]}, {ui: 'card', children: [], media: text},
  {ui: 'card', children: ['string child']}, {ui: 'card', children: [], footer: [text]},
  {...card, state: 'pending'}, {...card, actions: [text]}, {...card, details: [wrap(button)]},
  {...table, headers: []}, {...table, headers: [{label: 'File', typo: true}]},
  {...table, rows: [{cells: [text], label: 'Open'}]}, {...table, rows: [[wrap(screen)]]},
  {...button, icon_only: true}, {...button, icon: 'missing-icon'}, {...button, disabled: 1},
  {...button, close: true, type: 'submit'}, {...button, data: {variant: 'solid'}},
  {...button, aria: {'bpu-extra': '1'}}, {...button, id: 'two words'}, {...button, data: {n: 1}},
  {...button, action: 'save'}, {...button, href: '/save', action: 'editor#save'},
  {...button, href: 'https://example.com', method: 'post'}, {...button, params: {id: '7'}},
  {ui: 'tooltip', text: 'Save', trigger: {...button, type: 'submit'}},
  {ui: 'textarea', label: 'Notes', rows: 25}, {ui: 'textarea', label: 'Notes', rows: 2.5},
  {ui: 'select', label: 'Mood', options: {}}, {ui: 'calendar', label: 'Date', value: '01/02/2026'},
  {ui: 'input', label: 'Files', type: 'file', value: 'foo'}, {ui: 'progress', label: 'Load', value: -1}
]
// Inline text is one closed type, shared by every field that takes it.
const inlineFields = {
  'text.text': v => ({ui:'text', text:v}),
  'empty.description': v => ({ui:'empty', title:'No plans', description:v}),
  'item.description': v => ({ui:'item', title:'Plan', description:v}),
  'alert.description': v => ({ui:'alert', title:'Notice', description:v}),
  'card.description': v => ({ui:'card', title:'Review', description:v, children:[]}),
  'description_list.value': v => ({ui:'description_list', items:[{term:'Room', value:v}]}),
  'description_list.detail': v => ({ui:'description_list', items:[{term:'Room', value:'B2', detail:v}]}),
  'message.text': v => ({ui:'message', author:'Maya', text:v}),
  'bubble.text': v => ({ui:'bubble', text:v})
}
const link = {label:'the plan', href:'/plans/1'}
const labelValid = ['Read', ['Read'], [' Read ', {strong:'now'}], [{em:'today'}, ' ', {strong:'only'}],
  ['', {strong:'A'}, '\n\t', {em:'B'}], [' ', {em:'B'}, ' ']]
const formatted = {...link, label:['Plan ', {strong:'A'}, ' ', {em:'revised'}]}
const inlineValid = [...labelValid, ['', link, '  '], [link], ['See ', formatted, '.'], [{...link, label:[{strong:'A'}]}]]
const inlineInvalid = ['', '  ', [], ['  '], ['', ' \t\n'], 5, null, true, {strong:'bare'}, link, [['nested']], ['a', 5],
  ['a', null], [{}], [{html:'<b>x</b>'}], [{strong:''}], [{em:' '}], [{strong:'a', em:'b'}], [{strong:'a', class:'x'}],
  [{label:'x'}], [{href:'/x'}], [{label:' ', href:'/x'}], [{...link, target:'_blank'}], [{...link, action:'plan#open'}],
  [{...link, href:'/a\u00a0b'}], [{...link, href:'javascript:alert(1)'}], [{...link, href:'//evil.example'}], [{...link, href:'http://example.com'}],
  [{ui:'button', label:'Run'}], [{...formatted, href:'javascript:x'}]]
// A link label and a project :inline_label prop share the same nonrecursive type.
const caption = value => ({ui:'plan_caption', caption:value})
const linked = label => ({ui:'text', text:['See ', {...link, label}]})
for (const build of [caption, linked]) {
  valid.push(...labelValid.map(build))
  invalid.push(...[...inlineInvalid, [link], ['See ', formatted], [{strong:['A']}]].map(build))
}
assert.ok(recipe({...card, details:[{...text, text:[formatted]}]}))
assert.ok(!recipe({...card, details:[linked([link])]}))
for (const build of Object.values(inlineFields)) {
  valid.push(...inlineValid.map(build))
  invalid.push(...inlineInvalid.map(build))
}
// Top-level hints accept inline runs; option hints and control metadata stay plain.
for (const ui of ['field', 'select', 'switch', 'checkbox', 'date_picker', 'progress', 'input', 'textarea',
  'native_select', 'input_group', 'input_otp', 'radio_group', 'slider', 'combobox', 'fieldset', 'multi_select', 'file_upload']) {
  const node = examples.find(example => example.ui === ui)
  assert.equal(schema.$defs[ui].properties.hint.$ref, '#/$defs/Inline', ui)
  valid.push({...node, hint:['See ', formatted]})
  invalid.push({...node, hint:[{...link, label:[link]}]})
}
for (const ui of ['radio_group', 'toggle_group', 'combobox', 'multi_select']) {
  const option = {label:'Hall', value:'hall', hint:'Ground floor'}
  const node = {ui, label:'Room', options:[option], name:ui === 'multi_select' ? 'rooms[]' : 'room'}
  valid.push(node)
  invalid.push({...node, options:[{...option, hint:[formatted]}]})
}
for (const key of ['name', 'label', 'error']) invalid.push({ui:'input', label:'Room', [key]:[formatted]})
// Only text takes "", and only as a hidden placeholder. Names and attributes stay plain.
const hidden = {ui:'text', hidden:true}
valid.push({...hidden, text:''}, {...hidden, text:['Ready']})
invalid.push({...hidden, text:[]}, {...hidden, text:['']}, {...hidden, text:' '}, {ui:'bubble', text:''},
  {ui:'item', title:['Plan']}, {ui:'card', title:[{strong:'x'}], children:[]}, {ui:'button', label:['Save']},
  {ui:'alert', title:[link]}, {ui:'message', author:['Maya'], text:'x'})

// A modal takes a trigger, an explicit open state or both.
const confirmation = {ui:'alert_dialog', title:'Archive?', description:'It leaves the set.', confirm:'Archive'}
valid.push({...confirmation, id:'archive', open:false, tone:'danger', accept:{action:'drawings#archive'}},
  {...confirmation, open:true}, {...confirmation, trigger:button}, {...confirmation, open:true, trigger:button},
  {ui:'stack', children:[menu({dialog:'archive'}), {...confirmation, id:'archive', open:false}]})
invalid.push(confirmation, {...confirmation, open:'true'}, {...confirmation, open:null},
  {...confirmation, open:true, trigger:{...button, type:'submit'}}, {...confirmation, open:false, trigger:{...button, close:true}},
  {...confirmation, open:false, accept:{action:'a#b', confirm:'Sure?'}})

// Seeded mixtures: no hand-picked expectation, Ruby and Ajv only have to agree.
let seed = 246
const random = n => {
  seed = (seed + 0x6D2B79F5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) % n
}
const pick = list => list[random(list.length)]
const words = ['', ' ', '\n\t', '\u000b\f\r', '\u0000', '\u00a0', '\u2003', 'Save', ' padded ', '界', '<b>x</b>']
const keys = ['strong', 'em', 'label', 'href', 'html']
const hrefs = ['/a', '?q=1', '#top', 'https://example.com', 'mailto:a@example.com', 'tel:+15550100', '//x', 'javascript:x', 'a', '/a b', '']
const labelRun = () => pick([pick(words), {strong: pick(words)}, {em: pick(words)}, link])
const run = () => {
  switch (random(9)) {
    case 0: return pick(words)
    case 1: return {strong: pick(words)}
    case 2: return {em: pick(words)}
    case 3: return {label: pick(words), href: pick(hrefs)}
    case 4: return {label: Array.from({length: random(4)}, labelRun), href: pick(hrefs)}
    case 5: return pick([5, null, false, [pick(words)]])
    case 6: return Object.fromEntries(Array.from({length: random(3)}, () => { const k = pick(keys); return [k, k === 'href' ? pick(hrefs) : pick(words)] }))
    default: return pick(['Read', 'the plan', ' '])
  }
}
const seeded = Array.from({length: 1500}, () => {
  const value = random(5) === 0 ? pick(words) : Array.from({length: random(4)}, run)
  return pick(Object.values(inlineFields))(value)
})

const fixtures = [...valid, ...invalid, ...seeded]
const rubyResults = ruby(`
  results = JSON.parse(STDIN.read).map do |node|
    BauplanUI.validate(node)
    true
  rescue BauplanUI::Invalid
    false
  end
  puts JSON.generate(results)
`, JSON.stringify(fixtures))
fixtures.forEach((node, i) => {
  const expected = i < valid.length ? true : i < valid.length + invalid.length ? false : rubyResults[i]
  assert.equal(rubyResults[i], expected, `Ruby: ${JSON.stringify(node)}`)
  assert.equal(validate(node), expected, `Ajv: ${JSON.stringify(node)}`)
})
const accepted = rubyResults.slice(-seeded.length).filter(Boolean).length
assert.ok(accepted > seeded.length / 5 && accepted < seeded.length * 4 / 5, `seeded mixtures are one-sided: ${accepted}`)
console.log(`Schema verified against ${examples.length} examples and ${fixtures.length} Ruby validation cases`)
