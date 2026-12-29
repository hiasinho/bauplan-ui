# frozen_string_literal: true
module Site
  def layout_guide
    shell = example('app_shell')
    projects = example('data_table').merge('presentation'=>'adaptive')
    priorities = %w[primary secondary secondary detail detail]
    projects['columns'] = projects['columns'].zip(priorities).map { |column, priority| column.merge('priority'=>priority) }
    editor = {ui: 'sheet', title: 'Edit session', trigger: shell['header'].last,
              children: [{ui: 'input', label: 'Session title', value: 'Design review'}, example('multi_select')],
              footer: [{ui: 'button', label: 'Done', close: true, variant: 'primary'}]}
    dashboard = shell.merge('header'=>[{ui: 'text', role: 'heading', text: 'Studio overview'}, editor],
                            'main'=>[shell['main'].first, projects])
    page('layouts.html', 'Adaptive layouts', 'Docs', description: 'Resize a Rails dashboard to see when the sidebar becomes a drawer and table rows switch to labeled fields.') do
      <<~HTML
      <div class="wrap page-head"><div class="eyebrow">Application layouts · v#{BauplanUI::VERSION}</div>
      <h1>Adaptive layouts</h1><p>Search for a row and select it. Drag the slider to narrow the dashboard. The sidebar becomes a drawer and each row shows its own labels. The dashboard keeps your search and selection.</p></div>
      <section id="preview" class="wrap layout-lab" aria-label="Resizable workspace">
        <div class="toolrow"><label for="available">Dashboard width</label><input id="available" type="range" min="280" max="1184" value="1184">
        <output for="available" id="measured"></output>#{btn('Customize','sliders-horizontal','tune')}</div>
        <div class="layout-stage"><div class="mount">#{render(dashboard)}</div></div>
      </section>
      <article class="wrap guide prose">
      <details class="layout-source"><summary>Show the dashboard JSON</summary>#{code(JSON.pretty_generate(dashboard), 'JSON')}</details>
      <h2>Choose a page layout</h2>
      <p>Use <a href="#{link('app_shell')}">app_shell</a> if the page needs navigation. If your Rails layout already includes navigation, use <a href="#{link('page')}">page</a>. Set the width once on the page. On narrow screens the aside moves below the main content. The header, main content, aside and footer keep the same reading order.</p>
      #{code(%q{page = { ui: :page, width: :form, padding: :lg,
  header: [{ ui: :page_header, title: "Edit project" }],
  main: [{ ui: :input, attribute: :title, autofocus: true }],
  footer: [{ ui: :button, type: :submit, label: "Save", variant: :primary }]
}
bauplan_ui_form(page, model: @project, scope: [:editor, @project])})}
      <h2>Keep tools near the work</h2>
      <p>Use a <a href="#{link('dock')}">dock</a> for notes or an inspector. Its panel stacks above the main content on narrow screens. A sheet is modal: use one when people must finish or dismiss a task before returning to the page.</p>
      <p>Put a project picker in the sidebar’s <code>switcher</code>. A top-level destination can have a separate <code>trailing</code> menu. Use <a href="#{link('segment_nav')}">segment_nav</a> for views with their own URLs, tabs for panels on this page and segments for a form value.</p>
      <h2>Set the width and column count</h2>
      <p>Choose a maximum width: <code>prose</code> for articles, <code>form</code> for editors or <code>wide</code> for dashboards. Use <code>full</code> to fill the container. You can also set these widths on a stack, grid, cluster or split. The <code>padding</code>, <code>indent</code> and <code>gap</code> properties share six sizes, from <code>none</code> to <code>xl</code>.</p>
      <p>For equal widths, use a <a href="#{link('grid')}">grid</a>. Set <code>columns</code> to the maximum number of columns. Choose a minimum cell width with <code>min_cell</code>: <code>compact</code> for numbers, <code>card</code> for panels or <code>wide</code> for forms.</p><p>For unequal widths, use <a href="#{link('columns')}">columns</a>. When the panels stack, the first stays above the second. The <a href="#{link('master_detail')}">master_detail</a> recipe uses this layout for a list and its selected record.</p>
      #{sample(example('columns'), 'columns')}
      <h2>Compare rows or read one record</h2>
      <p>Use the default scrolling table to compare values across rows. To read one record at a time, request <code>presentation: :adaptive</code> on <a href="#{link('data_table')}">data table</a> or <a href="#{link('table')}">table</a>. Set each column's <code>priority</code> to <code>primary</code>, <code>secondary</code> or <code>detail</code>. Priority changes the emphasis without hiding cells. Group related controls in a <a href="#{link('filter_bar')}">filter bar</a> or an <a href="#{link('action_bar')}">action bar</a>.</p>
      <h2>Test the transitions</h2>
      <p>Check the <code>adaptive</code> section of the component contract. Try a narrow panel on a wide screen. At each density, resize the panel until the sidebar switches to a drawer. Check that long labels leave room for field values. Open the editor by keyboard and by touch. Submit an invalid value and check that you can read the error and correct the field.</p>
      <div class="cta">#{anchor('Check a composition','verify.html')}#{anchor('Build a form','forms.html','outline')}</div></article>
      HTML
    end
  end
end
