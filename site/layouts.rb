# frozen_string_literal: true
module Site
  def layout_guide
    shell = example('app_shell')
    tracks = example('data_table').merge('presentation'=>'adaptive')
    priorities = %w[primary secondary secondary detail detail]
    tracks['columns'] = tracks['columns'].zip(priorities).map { |column, priority| column.merge('priority'=>priority) }
    editor = {ui: 'sheet', title: 'Edit session', trigger: shell['header'].last,
              children: [{ui: 'input', label: 'Session title', value: 'Golden Hour'}, example('multi_select')],
              footer: [{ui: 'button', label: 'Done', close: true, variant: 'primary'}]}
    dashboard = shell.merge('header'=>[{ui: 'text', role: 'heading', text: 'Studio overview'}, editor],
                            'main'=>[shell['main'].first, tracks])
    page('layouts.html', 'Adaptive layouts', 'Docs', description: 'Resize one Rails workspace from a phone to a wide desktop. Learn how to compose container-aware layouts with Timbre UI.') do
      <<~HTML
      <div class="wrap page-head"><div class="eyebrow">Application layouts · v#{Timbre::VERSION}</div>
      <h1>One tree, any width.</h1><p>Try filtering the tracks, then narrow the workspace. The navigation moves into a drawer and records change shape. Your search and selection stay put.</p></div>
      <section id="preview" class="wrap layout-lab" aria-label="Resizable workspace">
        <div class="toolrow"><label for="available">Available space</label><input id="available" type="range" min="280" max="1184" value="1184">
        <output for="available" id="measured"></output>#{btn('Customize','sliders-horizontal','tune')}</div>
        <div class="layout-stage"><div class="mount">#{render(dashboard)}</div></div>
      </section>
      <article class="wrap guide prose">
      <details class="layout-source"><summary>Get the complete dashboard tree</summary>#{code(JSON.pretty_generate(dashboard), 'JSON')}</details>
      <h2>Start with the task</h2>
      <p>Use <a href="#{link('app_shell')}">app shell</a> for navigation plus a page. For a route inside an existing layout, use <a href="#{link('page')}">page</a> alone. Header, main, aside and footer keep their reading order. An aside moves below main when the two would be cramped. Set a width on the page rather than on every field.</p>
      #{code(%q{page = { ui: :page, width: :form, padding: :lg,
  header: [{ ui: :page_header, title: "Edit release" }],
  main: [{ ui: :input, attribute: :title, autofocus: true }],
  footer: [{ ui: :button, type: :submit, label: "Save", variant: :primary }]
}
timbre_form(page, model: @release, scope: [:editor, @release])})}
      <h2>Give space a purpose</h2>
      <p>Choose <code>prose</code> for reading, <code>form</code> for focused editing, <code>wide</code> for dashboards, or <code>full</code> for an unconstrained workspace. These are maximums. They also work on stack, grid, cluster and split. Padding and logical indent use the same six tokens as gap, from none to xl.</p>
      <p>Use <a href="#{link('grid')}">grid</a> for peers. Columns is a ceiling, not a promise. Choose a minimum cell size by content: compact for small numbers, card for ordinary panels, wide for more complex forms. For unequal regions, <a href="#{link('columns')}">columns</a> keeps first before second, even when stacked. A <a href="#{link('master_detail')}">master/detail</a> view uses this same primitive.</p>
      #{sample(example('columns'), 'columns')}
      <h2>Keep the important facts visible</h2>
      <p>Use the default scrolling table to compare values across rows. To read one record at a time, request <code>presentation: :adaptive</code> on <a href="#{link('data_table')}">data table</a> or <a href="#{link('table')}">table</a>. Give columns a priority: primary, secondary or detail. The same cells stay in the document. Use <a href="#{link('filter_bar')}">filter bar</a> and <a href="#{link('action_bar')}">action bar</a> to group related controls.</p>
      <h2>Test the transitions</h2>
      <p>Read the <code>adaptive</code> entry in the node contract where available. Check the same tree inside a narrow panel on a wide screen. Sweep past the navigation transition at each density, use long translated labels, and open the editor with a keyboard and by touch. Include invalid submissions. A passing width check alone won’t tell you if the right information is visible.</p>
      <div class="cta">#{anchor('Check a composition','verify.html')}#{anchor('Build a form','forms.html','outline')}</div></article>
      HTML
    end
  end
end
