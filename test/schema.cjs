const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const path = require('node:path')
const Ajv2020 = require('ajv/dist/2020')

// Use the live registry in a separate process, including the shipped recipe.
const ruby = (source, input) => JSON.parse(execFileSync('bundle', [
  'exec', 'ruby', '-Ilib', '-rbauplan_ui', '-rbauplan_ui/schema', '-r./examples/extension', '-r./examples/project_icon', '-e', `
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
const valid = [
  {...text, hidden:true, text:''}, {ui:'stack', hidden:true, children:[text]},
  {...button, icon:'section-mark'}, {ui:'card', children:[wrap(survey)]},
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
  {...text, text:''}, {...text, hidden:true, role:'title', text:''}, {...text, hidden:true, text:' '},
  {...survey, survey:{}}, {ui:'card', children:[], actions:[survey]}, {ui:'survey_map', survey:'id'},
  menu({checked:true, href:'/edit'}), menu({checked:false, dialog:'review'}),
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
const fixtures = [...valid, ...invalid]
const expected = fixtures.map((_, i) => i < valid.length)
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
  assert.equal(rubyResults[i], expected[i], JSON.stringify(node))
  assert.equal(validate(node), expected[i], JSON.stringify(node))
})
console.log(`Schema verified against ${examples.length} examples and ${fixtures.length} Ruby validation cases`)
